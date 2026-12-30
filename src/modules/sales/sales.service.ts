import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { Between, DataSource, FindOptionsWhere, In, Repository } from 'typeorm';
import { Sale } from './entities/sale.entity';
import { SaleItem } from './entities/sale-item.entity';
import { Table } from '../tables/entities/table.entity';
import { TableOrderItem } from '../tables/entities/table-order-item.entity';
import { MenuItem } from '../menu/entities/menu-item.entity';
import { CreateSaleDto } from './dto/create-sale.dto';
import { QuerySalesDto } from './dto/query-sales.dto';
import { QuerySalesStatsDto } from './dto/query-sales-stats.dto';
import { QuerySalesAnalyticsDto } from './dto/query-sales-analytics.dto';
import { TenantScopedBaseService } from '@shared/services/tenant-scoped-base.service';
import { TenantContextService } from '@shared/tenant-context/tenant-context.service';
import { TABLE_ETAT } from '@shared/enums/table-etat';
import { PAYMENT_METHOD } from '@shared/enums/payment-method';
import { clampClientTimestamp } from '@shared/utils/client-timestamp';
import { AlertCandidate, StockDeduction } from '@modules/stock/stock.service';
import { RecipeConsumptionService } from '@modules/recipes/recipe-consumption.service';
import { CashierStockService } from '@modules/stock/cashier-stock.service';
import { ExpensesService } from '@modules/expenses/expenses.service';
import { DepartmentsService } from '@modules/departments/departments.service';

/** Longest period the owner dashboard may ask for (a month, with margin). */
const MAX_STATS_RANGE_DAYS = 92;
const DAY_MS = 24 * 60 * 60 * 1000;
const NO_SERVER_LABEL = 'Sans serveur';
const NO_DEPARTMENT_LABEL = 'Sans département';
/** A dish is "not selling" when it has no sale over this many days. */
const UNSOLD_WINDOW_DAYS = 30;

export interface SalesAnalytics {
  // One point per sale: the client groups them by hour or day, in its own timezone.
  sales: { at: Date; total: number }[];
  previousSales: { at: Date; total: number }[];
  // Every dish sold over the period (off-menu lines grouped by name).
  products: { menuItemId: string | null; name: string; quantity: number; amount: number }[];
  // Dishes of the catalogue without a single sale over the last 30 days.
  unsold: { menuItemId: string; name: string; categoryName: string | null }[];
}

export interface SalesStats {
  revenue: number;
  orderCount: number;
  averageBasket: number;
  // Sales tied to a table: one per table service paid.
  tablesServed: number;
  // Every payment method (0 when unused), plus `null` — sales recorded
  // without a method — only when there are some.
  paymentBreakdown: { method: PAYMENT_METHOD | null; amount: number }[];
  // By server name snapshotted on the sale, highest total first.
  serverRanking: { name: string; orderCount: number; totalAmount: number }[];
  // Money taken out of the till by cashiers over the same period.
  totalExpenses: number;
  expenseCount: number;
  // revenue − totalExpenses (may be negative).
  netRevenue: number;
  // Σ unitPrice × quantity of the sale lines, by department snapshotted at
  // sale time, highest first; departmentId null = "Sans département".
  departmentBreakdown: { departmentId: string | null; name: string; amount: number }[];
}

@Injectable()
export class SalesService extends TenantScopedBaseService<Sale> {
  constructor(
    @InjectRepository(Sale)
    private readonly saleRepository: Repository<Sale>,
    @InjectRepository(SaleItem)
    private readonly saleItemRepository: Repository<SaleItem>,
    @InjectRepository(Table)
    private readonly tableRepository: Repository<Table>,
    @InjectRepository(TableOrderItem)
    private readonly orderItemRepository: Repository<TableOrderItem>,
    @InjectRepository(MenuItem)
    private readonly menuItemRepository: Repository<MenuItem>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly cashierStockService: CashierStockService,
    private readonly expensesService: ExpensesService,
    private readonly departmentsService: DepartmentsService,
    private readonly recipeConsumptionService: RecipeConsumptionService,
    tenantContext: TenantContextService,
  ) {
    super(saleRepository, tenantContext);
  }

  /**
   * Idempotent by clientId: the mobile offline queue may retry the same
   * sale after a send whose response never made it back (timeout, dropped
   * connection right after the server persisted it) — returning the
   * existing row instead of erroring or duplicating makes that safe. This
   * early return also guarantees a retried sale never double-deducts stock.
   */
  async create(dto: CreateSaleDto, cashierId: string): Promise<Sale> {
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();

    const existing = await this.saleRepository.findOne({
      where: { restaurantId, clientId: dto.clientId },
      relations: ['items'],
    });
    if (existing) {
      return existing;
    }

    if (dto.tableId) {
      await this.assertTableBelongsToRestaurant(dto.tableId);
    }

    // Pure reads, resolved before opening the transaction. A sale item with
    // no menuItemId (custom/off-menu line), or whose MenuItem has no
    // stockItemId, is simply absent from `deductions` — the whole stock
    // system is then a no-op for a sale with nothing stock-linked in it.
    const menuItemIds = [
      ...new Set(dto.items.map((item) => item.menuItemId).filter((id): id is string => !!id)),
    ];
    const menuItems = menuItemIds.length
      ? await this.menuItemRepository.find({
          where: { id: In(menuItemIds), restaurantId },
          relations: ['category'],
        })
      : [];
    const menuItemById = new Map(menuItems.map((menuItem) => [menuItem.id, menuItem]));
    const departmentById = await this.departmentsService.findMapScoped();

    // Department snapshotted on each line: the dish's own, else its
    // category's; for an off-menu line (or a dish deleted since), the one
    // the cashier picked. A department not (or no longer) in this
    // restaurant counts as none.
    const departmentOf = (item: CreateSaleDto['items'][number]) => {
      const menuItem = item.menuItemId ? menuItemById.get(item.menuItemId) : undefined;
      const departmentId = menuItem
        ? (menuItem.departmentId ?? menuItem.category?.departmentId)
        : item.departmentId;
      const department = departmentId ? departmentById.get(departmentId) : undefined;
      return { departmentId: department?.id ?? null, departmentName: department?.name ?? null };
    };

    const deductions: StockDeduction[] = dto.items.flatMap((item) => {
      const menuItem = item.menuItemId ? menuItemById.get(item.menuItemId) : undefined;
      if (!menuItem?.stockItemId) return [];
      return [
        {
          stockItemId: menuItem.stockItemId,
          quantity: item.quantity * menuItem.stockQuantityPerSale,
        },
      ];
    });

    let recipeAlerts: AlertCandidate[] = [];
    const sale = await this.dataSource.transaction(async (manager) => {
      // Everything that must commit-or-rollback together as one unit goes
      // through manager.getRepository(X) here, not the saveScoped()/*Scoped
      // helpers (those write through the constructor-injected,
      // non-transactional repository).
      const saleRepo = manager.getRepository(Sale);
      const savedSale = await saleRepo.save(
        saleRepo.create({
          restaurantId,
          clientId: dto.clientId,
          tableId: dto.tableId ?? null,
          tableLabel: dto.tableLabel,
          serverName: dto.serverName ?? null,
          cashierId,
          total: dto.total,
          paymentMethod: dto.paymentMethod ?? null,
          printedAt: clampClientTimestamp(dto.printedAt),
          items: dto.items.map((item) => ({
            menuItemId: item.menuItemId ?? null,
            name: item.name,
            unitPrice: item.unitPrice,
            quantity: item.quantity,
            ...departmentOf(item),
          })),
        }),
      );

      // Payment confirmed: the table's in-progress order is now this sale, so
      // clear the live order-item log and free the table — mirrors what the
      // mobile app already does to its own local state in payTable().
      // A virtual table only exists for its order, so it is closed (soft
      // delete) instead of freed. Other tables on the same real table (e.g.
      // T3 when "T3-B" pays) keep their own order untouched.
      if (dto.tableId) {
        await manager.getRepository(TableOrderItem).delete({ restaurantId, tableId: dto.tableId });
        const tableRepo = manager.getRepository(Table);
        const table = await tableRepo.findOne({ where: { id: dto.tableId, restaurantId } });
        // null: a virtual table already closed (sale replayed from the
        // offline queue) — nothing left to free.
        if (table?.isVirtual) {
          await tableRepo.softDelete({ id: dto.tableId, restaurantId });
        } else if (table) {
          await tableRepo.update({ id: dto.tableId, restaurantId }, { etat: TABLE_ETAT.LIBRE });
        }
      }

      // Plats à recette : ingrédients pas encore sortis à la commande (vente comptoir, ajout manqué).
      recipeAlerts = await this.recipeConsumptionService.settleForSale(manager, {
        restaurantId,
        tableId: dto.tableId ?? null,
        lines: dto.items,
      });

      // La vente se déduit de la dotation de celui qui encaisse, pas du stock
      // central (qui ne bouge qu'à l'attribution / au retour).
      await this.cashierStockService.deductForSale(manager, {
        restaurantId,
        cashierId,
        saleId: savedSale.id,
        // Table : ce que les ajouts ont déjà retiré de la dotation n'est pas décompté une seconde fois.
        deductions: dto.tableId
          ? await this.cashierStockService.settleForSale(manager, {
              restaurantId,
              tableId: dto.tableId,
              deductions,
            })
          : deductions,
      });

      return savedSale;
    });

    await this.recipeConsumptionService.sendAlerts(recipeAlerts); // après commit
    return sale;
  }

  async findAll(query: QuerySalesDto): Promise<{
    data: Sale[];
    meta: { total: number; page: number; limit: number; totalPages: number };
  }> {
    const { date, cashierId, page = 1, limit = 50 } = query;

    const where: FindOptionsWhere<Sale> = {
      restaurantId: this.tenantContext.getRestaurantIdOrThrow(),
    };
    if (cashierId) where.cashierId = cashierId;
    if (date) {
      where.printedAt = Between(new Date(`${date}T00:00:00.000`), new Date(`${date}T23:59:59.999`));
    }

    const [data, total] = await this.saleRepository.findAndCount({
      where,
      relations: ['items', 'cashier'],
      order: { printedAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return {
      data,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  /** Dashboard charts: sales over two periods, dishes sold and not sold. */
  async getAnalytics(query: QuerySalesAnalyticsDto): Promise<SalesAnalytics> {
    const [from, to] = this.parsePeriod(query.from, query.to);
    const [previousFrom, previousTo] = this.parsePeriod(query.previousFrom, query.previousTo);
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();
    const unsoldSince = new Date(Date.now() - UNSOLD_WINDOW_DAYS * DAY_MS);

    const points = async (start: Date, end: Date) => {
      const sales = await this.saleRepository.find({
        where: { restaurantId, printedAt: Between(start, end) },
        select: { id: true, total: true, printedAt: true },
        order: { printedAt: 'ASC' },
      });
      return sales.map((sale) => ({ at: sale.printedAt, total: sale.total }));
    };

    const [sales, previousSales, productRows, soldRows, menuItems] = await Promise.all([
      points(from, to),
      points(previousFrom, previousTo),
      this.saleItemRepository
        .createQueryBuilder('item')
        .innerJoin('item.sale', 'sale')
        .select('item.menuItemId', 'menuItemId')
        // A dish renamed during the period keeps a single entry.
        .addSelect('MAX(item.name)', 'name')
        .addSelect('SUM(item.quantity)', 'quantity')
        .addSelect('SUM(item.unitPrice * item.quantity)', 'amount')
        .where('sale.restaurantId = :restaurantId', { restaurantId })
        .andWhere('sale.printedAt BETWEEN :from AND :to', { from, to })
        .groupBy('item.menuItemId')
        .addGroupBy('CASE WHEN item.menuItemId IS NULL THEN item.name END')
        .getRawMany<{
          menuItemId: string | null;
          name: string;
          quantity: string | number;
          amount: string | number;
        }>(),
      this.saleItemRepository
        .createQueryBuilder('item')
        .innerJoin('item.sale', 'sale')
        .select('DISTINCT item.menuItemId', 'menuItemId')
        .where('sale.restaurantId = :restaurantId', { restaurantId })
        .andWhere('sale.printedAt >= :unsoldSince', { unsoldSince })
        .getRawMany<{ menuItemId: string | null }>(),
      this.menuItemRepository.find({
        where: { restaurantId },
        relations: ['category'],
        order: { name: 'ASC' },
      }),
    ]);

    const sold = new Set(soldRows.map((row) => row.menuItemId));
    return {
      sales,
      previousSales,
      products: productRows.map((row) => ({
        menuItemId: row.menuItemId ?? null,
        name: row.name,
        quantity: Number(row.quantity),
        amount: Number(row.amount),
      })),
      unsold: menuItems
        .filter((item) => !sold.has(item.id))
        .map((item) => ({
          menuItemId: item.id,
          name: item.name,
          categoryName: item.category?.name ?? null,
        })),
    };
  }

  private parsePeriod(start: string, end: string): [Date, Date] {
    const from = new Date(start);
    const to = new Date(end);
    if (from.getTime() >= to.getTime()) {
      throw new BadRequestException('La date de début doit précéder la date de fin.');
    }
    if (to.getTime() - from.getTime() > MAX_STATS_RANGE_DAYS * DAY_MS) {
      throw new BadRequestException(`Période trop longue (${MAX_STATS_RANGE_DAYS} jours au plus).`);
    }
    return [from, to];
  }

  /** Owner dashboard figures over [from, to], from the restaurant's sales. */
  async getStats(query: QuerySalesStatsDto): Promise<SalesStats> {
    const [from, to] = this.parsePeriod(query.from, query.to);

    // Only the columns the figures need; aggregated below rather than in
    // SQL — a month is a few thousand rows at most, and this stays simple
    // to read and to test.
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();
    const [sales, expenses, departmentRows] = await Promise.all([
      this.saleRepository.find({
        where: {
          restaurantId,
          printedAt: Between(from, to),
        },
        select: { id: true, total: true, tableId: true, serverName: true, paymentMethod: true },
      }),
      this.expensesService.sumForPeriod(from, to),
      this.saleItemRepository
        .createQueryBuilder('item')
        .innerJoin('item.sale', 'sale')
        .select('item.departmentId', 'departmentId')
        .addSelect('item.departmentName', 'name')
        .addSelect('SUM(item.unitPrice * item.quantity)', 'amount')
        .where('sale.restaurantId = :restaurantId', { restaurantId })
        .andWhere('sale.printedAt BETWEEN :from AND :to', { from, to })
        .groupBy('item.departmentId')
        .addGroupBy('item.departmentName')
        .getRawMany<{
          departmentId: string | null;
          name: string | null;
          amount: string | number;
        }>(),
    ]);

    let revenue = 0;
    let tablesServed = 0;
    const amountByMethod = new Map<PAYMENT_METHOD | null, number>();
    const byServer = new Map<string, { name: string; orderCount: number; totalAmount: number }>();

    for (const sale of sales) {
      revenue += sale.total;
      if (sale.tableId) tablesServed += 1;

      const method = sale.paymentMethod ?? null;
      amountByMethod.set(method, (amountByMethod.get(method) ?? 0) + sale.total);

      const name = sale.serverName?.trim() || NO_SERVER_LABEL;
      const server = byServer.get(name) ?? { name, orderCount: 0, totalAmount: 0 };
      server.orderCount += 1;
      server.totalAmount += sale.total;
      byServer.set(name, server);
    }

    const unknownAmount = amountByMethod.get(null) ?? 0;
    return {
      revenue,
      orderCount: sales.length,
      averageBasket: sales.length ? Math.round(revenue / sales.length) : 0,
      tablesServed,
      paymentBreakdown: [
        ...Object.values(PAYMENT_METHOD).map((method) => ({
          method,
          amount: amountByMethod.get(method) ?? 0,
        })),
        ...(unknownAmount > 0 ? [{ method: null, amount: unknownAmount }] : []),
      ],
      serverRanking: [...byServer.values()].sort(
        (a, b) => b.totalAmount - a.totalAmount || b.orderCount - a.orderCount,
      ),
      totalExpenses: expenses.total,
      expenseCount: expenses.count,
      netRevenue: revenue - expenses.total,
      departmentBreakdown: this.mergeDepartmentRows(departmentRows),
    };
  }

  /**
   * One entry per department: a department renamed during the period has
   * rows under both names — merged under the first name seen.
   */
  private mergeDepartmentRows(
    rows: { departmentId: string | null; name: string | null; amount: string | number }[],
  ): SalesStats['departmentBreakdown'] {
    const byId = new Map<string | null, SalesStats['departmentBreakdown'][number]>();
    for (const row of rows) {
      const departmentId = row.departmentId ?? null;
      const entry = byId.get(departmentId) ?? {
        departmentId,
        name: departmentId ? (row.name ?? NO_DEPARTMENT_LABEL) : NO_DEPARTMENT_LABEL,
        amount: 0,
      };
      entry.amount += Number(row.amount);
      byId.set(departmentId, entry);
    }
    return [...byId.values()].sort((a, b) => b.amount - a.amount);
  }

  /**
   * withDeleted: a sale replayed from the offline queue after its virtual
   * table was closed (paid/cleared on another device) is still a real
   * payment — rejecting it would lose the revenue record.
   */
  private async assertTableBelongsToRestaurant(tableId: string): Promise<void> {
    const table = await this.tableRepository.findOne({
      where: { id: tableId, restaurantId: this.tenantContext.getRestaurantIdOrThrow() },
      withDeleted: true,
    });

    if (!table) {
      throw new BadRequestException('Table not found in this restaurant');
    }
  }
}
