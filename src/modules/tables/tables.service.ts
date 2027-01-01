import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { Table } from './entities/table.entity';
import { TableOrderItem } from './entities/table-order-item.entity';
import { User } from '../users/users.entity';
import { Emplacement } from '../emplacements/entities/emplacement.entity';
import { CreateTableDto } from './dto/create-table.dto';
import { UpdateTableDto } from './dto/update-table.dto';
import { AddTableOrderItemDto } from './dto/add-table-order-item.dto';
import { CreateVirtualTableDto } from './dto/create-virtual-table.dto';
import { TransferTableDto } from './dto/transfer-table.dto';
import { CashierStockMovement } from '../stock/entities/cashier-stock-movement.entity';
import { StockMovement } from '../stock/entities/stock-movement.entity';
import { TenantScopedBaseService } from '@shared/services/tenant-scoped-base.service';
import { TenantContextService } from '@shared/tenant-context/tenant-context.service';
import { TABLE_ETAT } from '@shared/enums/table-etat';
import { USER_ROLES } from '@shared/enums/user-roles';
import { MenusService } from '../menu/menus.service';
import { DepartmentsService } from '@modules/departments/departments.service';
import { MenuItem } from '../menu/entities/menu-item.entity';
import { CashierStockService } from '../stock/cashier-stock.service';
import { BarConsumptionService } from '../stock/bar-consumption.service';
import { orderedAtFromClientId, RecipeConsumptionService } from '../recipes/recipe-consumption.service';

export interface AggregatedOrderLine {
  menuItemId: string | null;
  name: string;
  unitPrice: number;
  quantity: number;
  // Off-menu lines only (a menu dish's department comes from the menu).
  departmentId: string | null;
}

@Injectable()
export class TablesService extends TenantScopedBaseService<Table> {
  private readonly logger = new Logger(TablesService.name);

  constructor(
    @InjectRepository(Table)
    private readonly tableRepository: Repository<Table>,
    @InjectRepository(TableOrderItem)
    private readonly orderItemRepository: Repository<TableOrderItem>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Emplacement)
    private readonly emplacementRepository: Repository<Emplacement>,
    @InjectRepository(MenuItem)
    private readonly menuItemRepository: Repository<MenuItem>,
    private readonly cashierStockService: CashierStockService,
    private readonly menusService: MenusService,
    private readonly departmentsService: DepartmentsService,
    private readonly recipeConsumptionService: RecipeConsumptionService,
    private readonly barConsumptionService: BarConsumptionService,
    tenantContext: TenantContextService,
  ) {
    super(tableRepository, tenantContext);
  }

  async findAll(): Promise<(Table & { orderItems: AggregatedOrderLine[]; menuId: string })[]> {
    const tables = await this.findAllScoped(undefined, {
      order: { createdAt: 'ASC' },
      relations: ['assignedStaff', 'emplacement'],
    });

    const orderItemsByTable = await this.aggregateOrderItemsByTable();
    const menuIdByTable = await this.menusService.resolveMenuIdsForTables(tables);

    return tables.map((table) => ({
      ...this.withSafeStaff(table),
      orderItems: orderItemsByTable.get(table.id) ?? [],
      // The menu this table sells from (its room's, or the default menu).
      menuId: menuIdByTable.get(table.id)!,
    }));
  }

  /**
   * Records one "add this dish to this table" event and derives the table's
   * live order/status from it. Idempotent by clientId so the mobile offline
   * queue can safely retry a submission whose response never made it back.
   */
  async addOrderItem(
    tableId: string,
    dto: AddTableOrderItemDto,
    callerRole: USER_ROLES,
  ): Promise<TableOrderItem> {
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();

    const existing = await this.orderItemRepository.findOne({
      where: { restaurantId, clientId: dto.clientId },
    });
    if (existing) {
      return existing;
    }

    this.assertCustomLineAllowed(dto, callerRole);

    const table = await this.findOneScopedOrFail(tableId);
    const unitPrice = await this.resolveUnitPrice(table, dto);
    // Off-menu lines only; an unknown/foreign id is dropped, never an error
    // (the offline queue would otherwise discard the whole line).
    const department = dto.menuItemId
      ? null
      : await this.departmentsService.findScopedOrNull(dto.departmentId);

    const item = await this.orderItemRepository.save(
      this.orderItemRepository.create({
        restaurantId,
        tableId,
        clientId: dto.clientId,
        menuItemId: dto.menuItemId ?? null,
        name: dto.name,
        unitPrice,
        quantity: dto.quantity,
        departmentId: department?.id ?? null,
      }),
    );

    if (table.etat === TABLE_ETAT.LIBRE || table.etat === TABLE_ETAT.RESERVEE) {
      await this.tableRepository.update(
        { id: tableId, restaurantId },
        { etat: TABLE_ETAT.OCCUPEE },
      );
    }

    await this.reserveStock(tableId, dto, callerRole);
    await this.consumeRecipe(tableId, dto);

    return item;
  }

  /**
   * Un caissier qui ajoute (ou retire) une boisson (produit lié ou cocktail) fait
   * baisser (ou remonter) sa dotation tout de suite. Ne fait jamais échouer
   * l'enregistrement de la commande : la file mobile abandonne les événements
   * rejetés.
   */
  private async reserveStock(
    tableId: string,
    dto: AddTableOrderItemDto,
    callerRole: USER_ROLES,
  ): Promise<void> {
    if (callerRole !== USER_ROLES.CASHIER || !dto.menuItemId) return;
    try {
      const restaurantId = this.tenantContext.getRestaurantIdOrThrow();
      const cashierId = this.tenantContext.getUserId();
      if (!cashierId) return;
      const menuItem = await this.menuItemRepository.findOne({
        where: { id: dto.menuItemId, restaurantId },
      });
      if (!menuItem) return;
      const components = await this.barConsumptionService.componentsFor(restaurantId, [menuItem]);
      for (const component of components.get(menuItem.id) ?? []) {
        await this.cashierStockService.reserveForOrderItem({
          restaurantId,
          cashierId,
          tableId,
          stockItemId: component.stockItemId,
          quantity: dto.quantity * component.quantity,
        });
      }
    } catch (error) {
      this.logger.error(`Dotation non mise à jour pour la table ${tableId}`, error as Error);
    }
  }

  /**
   * Sort (ou remet) les ingrédients de la recette du plat, quel que soit le rôle.
   * Ne fait jamais échouer la commande : le paiement rattrape ce qui manque.
   */
  private async consumeRecipe(tableId: string, dto: AddTableOrderItemDto): Promise<void> {
    if (!dto.menuItemId) return;
    try {
      await this.recipeConsumptionService.applyOrderDelta({
        restaurantId: this.tenantContext.getRestaurantIdOrThrow(),
        tableId,
        menuItemId: dto.menuItemId,
        delta: dto.quantity,
        orderedAt: orderedAtFromClientId(dto.clientId),
      });
    } catch (error) {
      this.logger.error(`Recette non décomptée pour la table ${tableId}`, error as Error);
    }
  }

  /**
   * Off-menu lines (no menuItemId: name and price typed in at the till) are
   * the cashier's call only — a server taking orders sells from the menu.
   * Removals (negative deltas) are never blocked, whoever sends them, so a
   * custom line can always be taken back off the order.
   */
  private assertCustomLineAllowed(dto: AddTableOrderItemDto, callerRole: USER_ROLES): void {
    if (dto.menuItemId || dto.quantity <= 0) return;

    if (callerRole === USER_ROLES.SERVER) {
      throw new ForbiddenException('Seul le caissier peut ajouter un article hors menu.');
    }
    if (dto.unitPrice < 1) {
      throw new BadRequestException("Indiquez le prix de l'article hors menu.");
    }
  }

  /**
   * The server is the source of truth for a dish's price; the client's
   * unitPrice is only kept for custom lines (no menuItemId).
   * - Dish already on the table's open order (any add/remove event since the
   *   last payment/clear): reuse that line's price, so one order line keeps a
   *   single price until checkout even if the menu price changes meanwhile.
   *   This also covers removals (negative deltas), never rejected.
   *   After two tables are merged, a dish may be on the order at two prices:
   *   the line with the price sent wins, else the oldest one.
   * - New dish: price from the table's menu (its room's, or the default).
   *   Rejected only if the dish isn't in that menu at all; a dish marked
   *   unavailable is still accepted, so an order taken offline and replayed
   *   later is never silently dropped.
   */
  private async resolveUnitPrice(table: Table, dto: AddTableOrderItemDto): Promise<number> {
    if (!dto.menuItemId) {
      return dto.unitPrice;
    }

    const openLine = await this.orderItemRepository.findOne({
      where: { restaurantId: table.restaurantId, tableId: table.id, menuItemId: dto.menuItemId },
      order: { createdAt: 'ASC' },
    });
    if (openLine) {
      if (openLine.unitPrice === dto.unitPrice) return openLine.unitPrice;
      const samePrice = await this.orderItemRepository.findOne({
        where: {
          restaurantId: table.restaurantId,
          tableId: table.id,
          menuItemId: dto.menuItemId,
          unitPrice: dto.unitPrice,
        },
      });
      return samePrice ? dto.unitPrice : openLine.unitPrice;
    }
    if (dto.quantity <= 0) {
      // Removing a dish that isn't on the order: a no-op line either way.
      return dto.unitPrice;
    }

    const menuId = await this.menusService.resolveMenuIdForTable(table);
    const entry = await this.menusService.findEntry(menuId, dto.menuItemId);
    if (!entry) {
      throw new BadRequestException("Cet article n'est pas proposé dans le menu de cette salle.");
    }
    return entry.price;
  }

  /** Groups all of the tenant's order-add events by table, then by menu item (or name for custom items) and unitPrice, summing quantity. */
  private async aggregateOrderItemsByTable(): Promise<Map<string, AggregatedOrderLine[]>> {
    const items = await this.orderItemRepository.find({
      where: { restaurantId: this.tenantContext.getRestaurantIdOrThrow() },
      // Oldest first: lines keep the order in which they were taken.
      order: { createdAt: 'ASC' },
    });

    const byTable = new Map<string, Map<string, AggregatedOrderLine>>();
    for (const item of items) {
      const lines = byTable.get(item.tableId) ?? new Map<string, AggregatedOrderLine>();
      byTable.set(item.tableId, lines);

      // The price is part of the key: merged tables may carry the same dish at
      // two prices (rooms with different menus), each billed as ordered.
      const key = `${item.menuItemId ?? `custom:${item.name}`}:${item.unitPrice}`;
      const existingLine = lines.get(key);
      if (existingLine) {
        existingLine.quantity += item.quantity;
        existingLine.departmentId ??= item.departmentId ?? null;
      } else {
        lines.set(key, {
          menuItemId: item.menuItemId ?? null,
          name: item.name,
          unitPrice: item.unitPrice,
          quantity: item.quantity,
          departmentId: item.menuItemId ? null : (item.departmentId ?? null),
        });
      }
    }

    const result = new Map<string, AggregatedOrderLine[]>();
    for (const [tableId, lines] of byTable) {
      // A line brought down to 0 (or below) by a decrease/remove delta no
      // longer belongs to the order.
      result.set(
        tableId,
        Array.from(lines.values()).filter((line) => line.quantity > 0),
      );
    }
    return result;
  }

  /**
   * Wipes a table's in-progress order and frees the table — a full reset,
   * not a delta, so it gets its own endpoint rather than going through
   * addOrderItem's event log. Hard delete: these are disposable working
   * rows, not a financial record like Sale/Addition.
   */
  async clearOrder(tableId: string): Promise<void> {
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();
    const table = await this.findOneScopedOrFail(tableId);

    try {
      await this.cashierStockService.releaseTable(restaurantId, tableId);
    } catch (error) {
      this.logger.error(`Dotation non remise pour la table ${tableId}`, error as Error);
    }
    try {
      await this.recipeConsumptionService.releaseTable(restaurantId, tableId);
    } catch (error) {
      this.logger.error(`Ingrédients non remis en stock pour la table ${tableId}`, error as Error);
    }
    await this.orderItemRepository.delete({ restaurantId, tableId });
    if (table.isVirtual) {
      // A virtual table only exists for its order: no order, no table.
      await this.tableRepository.softDelete({ id: tableId, restaurantId });
      return;
    }
    await this.tableRepository.update({ id: tableId, restaurantId }, { etat: TABLE_ETAT.LIBRE });
  }

  /**
   * Moves a table's whole order to another one (the customer changed seats).
   * Lines keep the price they were ordered at. Onto a table that already has
   * an order, only with `merge` (409 TABLE_OCCUPIED otherwise, nothing moved).
   * The open stock movements follow, so that paying or clearing the target
   * table settles them.
   */
  async transferOrder(sourceId: string, dto: TransferTableDto): Promise<void> {
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();
    const targetId = dto.targetTableId;
    if (sourceId === targetId) {
      throw new BadRequestException('Choisissez une autre table.');
    }

    await this.tableRepository.manager.transaction(async (manager) => {
      const tables = manager.getRepository(Table);
      const locked = new Map<string, Table>();
      // Always locked in the same order: two opposite transfers can't deadlock.
      for (const id of [sourceId, targetId].sort()) {
        const table = await tables.findOne({
          where: { id, restaurantId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!table) throw new NotFoundException('Table introuvable.');
        locked.set(id, table);
      }
      const source = locked.get(sourceId)!;
      const target = locked.get(targetId)!;

      const orderItems = manager.getRepository(TableOrderItem);
      const items = await orderItems.find({
        where: { restaurantId, tableId: In([sourceId, targetId]) },
      });
      if (!this.hasOpenLines(items, sourceId)) {
        throw new BadRequestException('Cette table n’a aucun article à déplacer.');
      }
      const targetOccupied = this.hasOpenLines(items, targetId);
      if (targetOccupied && !dto.merge) {
        throw new ConflictException({
          code: 'TABLE_OCCUPIED',
          message: `La table « ${target.nom} » est déjà occupée.`,
        });
      }
      if (!targetOccupied) {
        // Leftovers of fully removed lines: their old price must not come back.
        await orderItems.delete({ restaurantId, tableId: targetId });
      }

      await orderItems.update({ restaurantId, tableId: sourceId }, { tableId: targetId });
      const openOnSource = { restaurantId, tableId: sourceId, settledAt: IsNull() };
      await manager
        .getRepository(CashierStockMovement)
        .update(openOnSource, { tableId: targetId });
      await manager.getRepository(StockMovement).update(openOnSource, { tableId: targetId });

      await tables.update(
        { id: targetId, restaurantId },
        { etat: targetOccupied ? TABLE_ETAT.OCCUPEE : source.etat },
      );
      if (source.isVirtual) {
        await tables.softDelete({ id: sourceId, restaurantId });
      } else {
        await tables.update({ id: sourceId, restaurantId }, { etat: TABLE_ETAT.LIBRE });
      }
    });
  }

  /** At least one line left once additions and removals are summed. */
  private hasOpenLines(items: TableOrderItem[], tableId: string): boolean {
    const quantities = new Map<string, number>();
    for (const item of items) {
      if (item.tableId !== tableId) continue;
      const key = `${item.menuItemId ?? `custom:${item.name}`}:${item.unitPrice}`;
      quantities.set(key, (quantities.get(key) ?? 0) + item.quantity);
    }
    return [...quantities.values()].some((quantity) => quantity > 0);
  }

  /**
   * Opens a virtual table from the till, either to serve a second customer
   * on a real table ("T3-B", same room so same menu) or as a standalone
   * counter/take-away ticket. Created occupied: it exists for an order, and
   * goes away (soft delete) once that order is paid or cleared.
   */
  async createVirtual(
    dto: CreateVirtualTableDto,
  ): Promise<Table & { orderItems: AggregatedOrderLine[]; menuId: string }> {
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();

    let data: Partial<Table>;
    if (dto.parentTableId) {
      let parent = await this.findOneScopedOrFail(dto.parentTableId);
      // Splitting "T3-B" again splits T3: never a virtual table of a virtual table.
      if (parent.isVirtual && parent.parentTableId) {
        parent = await this.findOneScopedOrFail(parent.parentTableId);
      }
      data = {
        nom: await this.nextChildName(parent),
        emplacementId: parent.emplacementId ?? null,
        parentTableId: parent.id,
      };
    } else {
      await this.assertEmplacementBelongsToRestaurant(dto.emplacementId);
      data = {
        nom: dto.nom?.trim() || (await this.nextStandaloneName()),
        emplacementId: dto.emplacementId ?? null,
        parentTableId: null,
      };
    }

    const saved = await this.saveScoped({
      ...data,
      capacite: 0,
      etat: TABLE_ETAT.OCCUPEE,
      isVirtual: true,
    });
    const table = await this.tableRepository.findOneOrFail({
      where: { id: saved.id, restaurantId },
      relations: ['assignedStaff', 'emplacement'],
    });

    return {
      ...this.withSafeStaff(table),
      orderItems: [],
      menuId: await this.menusService.resolveMenuIdForTable(table),
    };
  }

  /** "T3" → "T3-B", then "T3-C"…: the first letter not taken by an open virtual table of T3. */
  private async nextChildName(parent: Table): Promise<string> {
    const children = await this.tableRepository.find({
      where: { restaurantId: parent.restaurantId, parentTableId: parent.id },
    });
    const taken = new Set(children.map((child) => child.nom));
    for (let code = 'B'.charCodeAt(0); code <= 'Z'.charCodeAt(0); code++) {
      const name = `${parent.nom}-${String.fromCharCode(code)}`;
      if (!taken.has(name)) return name;
    }
    return `${parent.nom}-${children.length + 2}`;
  }

  /** "Virtuelle 1", "Virtuelle 2"…: the first number not taken by an open standalone virtual table. */
  private async nextStandaloneName(): Promise<string> {
    const open = await this.tableRepository.find({
      where: {
        restaurantId: this.tenantContext.getRestaurantIdOrThrow(),
        isVirtual: true,
        parentTableId: IsNull(),
      },
    });
    const taken = new Set(open.map((table) => table.nom));
    let n = 1;
    while (taken.has(`Virtuelle ${n}`)) n++;
    return `Virtuelle ${n}`;
  }

  async findOne(id: string): Promise<Table> {
    return this.findOneScopedOrFail(id);
  }

  async create(createTableDto: CreateTableDto): Promise<Table> {
    await this.assertStaffBelongsToRestaurant(createTableDto.assignedStaffId);
    await this.assertEmplacementBelongsToRestaurant(createTableDto.emplacementId);
    return this.saveScoped(createTableDto);
  }

  async update(id: string, updateTableDto: UpdateTableDto): Promise<Table> {
    await this.assertStaffBelongsToRestaurant(updateTableDto.assignedStaffId);
    await this.assertEmplacementBelongsToRestaurant(updateTableDto.emplacementId);
    return this.updateScoped(id, updateTableDto);
  }

  async remove(id: string): Promise<void> {
    await this.softDeleteScoped(id);
  }

  /** Never return the raw User relation — only the fields safe to display. */
  private withSafeStaff(table: Table): Table {
    if (table.assignedStaff) {
      table.assignedStaff = {
        id: table.assignedStaff.id,
        first_name: table.assignedStaff.first_name,
        last_name: table.assignedStaff.last_name,
      } as User;
    }
    return table;
  }

  private async assertStaffBelongsToRestaurant(staffId?: string | null): Promise<void> {
    if (!staffId) return;

    const staff = await this.userRepository.findOne({
      where: { id: staffId, restaurantId: this.tenantContext.getRestaurantIdOrThrow() },
    });

    if (!staff) {
      throw new BadRequestException('Assigned staff member not found in this restaurant');
    }
  }

  private async assertEmplacementBelongsToRestaurant(emplacementId?: string | null): Promise<void> {
    if (!emplacementId) return;

    const emplacement = await this.emplacementRepository.findOne({
      where: { id: emplacementId, restaurantId: this.tenantContext.getRestaurantIdOrThrow() },
    });

    if (!emplacement) {
      throw new BadRequestException('Emplacement not found in this restaurant');
    }
  }
}
