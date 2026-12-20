import { ConflictException, Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, FindOptionsWhere, Repository } from 'typeorm';
import { StockItem } from './entities/stock-item.entity';
import { StockMovement } from './entities/stock-movement.entity';
import { CashierStock } from './entities/cashier-stock.entity';
import { CreateStockItemDto } from './dto/create-stock-item.dto';
import { UpdateStockItemDto } from './dto/update-stock-item.dto';
import { CreateStockMovementDto } from './dto/create-stock-movement.dto';
import { StockMovementType } from '@shared/enums/stock-movement-type';
import { TenantScopedBaseService } from '@shared/services/tenant-scoped-base.service';
import { TenantContextService } from '@shared/tenant-context/tenant-context.service';
import { UsersService } from '@modules/users/users.service';
import { MailService } from '@modules/mail/mail.service';
import { USER_ROLES } from '@shared/enums/user-roles';

export interface AlertCandidate {
  stockItem: StockItem;
  crossedBelowThreshold: boolean;
}

export interface StockDeduction {
  stockItemId: string;
  quantity: number;
}

@Injectable()
export class StockService extends TenantScopedBaseService<StockItem> {
  constructor(
    @InjectRepository(StockItem)
    private readonly stockItemRepository: Repository<StockItem>,
    @InjectRepository(StockMovement)
    private readonly stockMovementRepository: Repository<StockMovement>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly usersService: UsersService,
    private readonly mailService: MailService,
    tenantContext: TenantContextService,
  ) {
    super(stockItemRepository, tenantContext);
  }

  async findAll(): Promise<(StockItem & { belowThreshold: boolean })[]> {
    const items = await this.findAllScoped(undefined, { order: { name: 'ASC' } });
    return items.map((item) => ({ ...item, belowThreshold: item.quantityOnHand < item.alertThreshold }));
  }

  /** Column-to-column comparison — findAllScoped's plain `where` object can't express this. */
  async findLowStock(): Promise<StockItem[]> {
    return this.stockItemRepository
      .createQueryBuilder('item')
      .where('item.restaurantId = :restaurantId', {
        restaurantId: this.tenantContext.getRestaurantIdOrThrow(),
      })
      .andWhere('item.quantityOnHand < item.alertThreshold')
      .orderBy('item.name', 'ASC')
      .getMany();
  }

  /** Movement history for one stock item, most recent first — 404s if it's not this tenant's. */
  async findMovements(stockItemId: string): Promise<StockMovement[]> {
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();
    await this.findOneScopedOrFail(stockItemId);

    const movements = await this.stockMovementRepository.find({
      where: { restaurantId, stockItemId },
      relations: ['createdByUser'],
      order: { createdAt: 'DESC' },
    });

    // Never return the raw User relation — only the fields safe to display.
    return movements.map((movement) => {
      if (movement.createdByUser) {
        movement.createdByUser = {
          id: movement.createdByUser.id,
          first_name: movement.createdByUser.first_name,
          last_name: movement.createdByUser.last_name,
        } as never;
      }
      return movement;
    });
  }

  async create(dto: CreateStockItemDto): Promise<StockItem> {
    return this.saveScoped({
      name: dto.name,
      unit: dto.unit,
      alertThreshold: dto.alertThreshold ?? 0,
      costPerUnit: dto.costPerUnit ?? null,
    });
  }

  async update(id: string, dto: UpdateStockItemDto): Promise<StockItem> {
    return this.updateScoped(id, dto);
  }

  /** Le produit de ce nom s'il existe déjà (l'index unique l'impose), sinon il est créé. */
  async findOrCreateByName(name: string): Promise<StockItem> {
    const existing = await this.stockItemRepository.findOne({
      where: { name, ...this.scope() } as FindOptionsWhere<StockItem>,
    });
    if (existing) return existing;
    return this.saveScoped({ name, unit: 'unité', alertThreshold: 0, costPerUnit: null });
  }

  /**
   * Suppression douce d'un produit de stock. Refusée tant qu'un caissier en détient
   * encore ; les plats liés sont détachés (ils restent vendables, sans décompte).
   */
  async remove(id: string): Promise<void> {
    await this.findOneScopedOrFail(id);
    await this.dataSource.transaction(async (manager) => {
      const held = await manager
        .getRepository(CashierStock)
        .createQueryBuilder('cs')
        .where('cs.stockItemId = :id AND cs.quantity <> 0', { id })
        .getCount();
      if (held > 0) {
        throw new ConflictException(
          'Des caissiers détiennent encore ce produit : récupérez-le d\'abord avec "Retour".',
        );
      }
      await manager.getRepository(CashierStock).delete({ stockItemId: id });
      await manager.query('UPDATE "menu_items" SET "stock_item_id" = NULL WHERE "stock_item_id" = $1', [id]);
      await manager.getRepository(StockItem).softDelete({ id });
    });
  }

  /** Manual endpoint entry point — owns its own transaction. */
  async recordMovement(stockItemId: string, dto: CreateStockMovementDto): Promise<StockMovement> {
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();
    await this.findOneScopedOrFail(stockItemId); // 404s if wrong tenant, before opening a transaction

    const { movement, alert } = await this.dataSource.transaction(async (manager) => {
      return this.applyMovement(manager, {
        restaurantId,
        stockItemId,
        type: dto.type,
        quantity: dto.quantity,
        reason: dto.reason ?? null,
        createdByUserId: this.tenantContext.getUserId() ?? null,
      });
    });

    await this.sendLowStockAlertsIfNeeded([alert]); // after commit — see applyMovement's doc comment
    return movement;
  }

  /**
   * Sale-deduction entry point — reuses the CALLER's already-open transaction
   * (SalesService.create()), so sale + items + table cleanup + stock
   * movements + quantityOnHand updates commit or roll back as one unit.
   * Never throws/blocks on a negative result — a dish selling faster than
   * expected must never block the sale itself.
   */
  async deductForSale(
    manager: EntityManager,
    params: { restaurantId: string; deductions: StockDeduction[] },
  ): Promise<AlertCandidate[]> {
    const alerts: AlertCandidate[] = [];
    for (const deduction of params.deductions) {
      const { alert } = await this.applyMovement(manager, {
        restaurantId: params.restaurantId,
        stockItemId: deduction.stockItemId,
        type: StockMovementType.VENTE,
        quantity: deduction.quantity,
        reason: null,
        createdByUserId: null,
      });
      alerts.push(alert);
    }
    return alerts;
  }

  /**
   * The one place both entry points funnel through — keeps the
   * threshold-crossing/alert logic from being duplicated between the manual
   * movements endpoint and the sale-deduction path.
   *
   * Uses Repository.increment() (a single atomic `UPDATE ... SET x = x +
   * delta`) rather than a read-modify-write — race-safe under concurrent
   * sales, and it never refuses to apply a delta regardless of sign or
   * result (quantityOnHand is allowed to go negative).
   */
  async applyMovement(
    manager: EntityManager,
    p: {
      restaurantId: string;
      stockItemId: string;
      type: StockMovementType;
      quantity: number;
      reason: string | null;
      createdByUserId: string | null;
    },
  ): Promise<{ movement: StockMovement; alert: AlertCandidate }> {
    const signedDelta =
      p.type === StockMovementType.VENTE ||
      p.type === StockMovementType.PERTE ||
      p.type === StockMovementType.ATTRIBUTION
        ? -Math.abs(p.quantity)
        : Math.abs(p.quantity);

    const stockItemRepo = manager.getRepository(StockItem);
    const before = await stockItemRepo.findOneOrFail({
      where: { id: p.stockItemId, restaurantId: p.restaurantId },
    });

    await stockItemRepo.increment(
      { id: p.stockItemId, restaurantId: p.restaurantId },
      'quantityOnHand',
      signedDelta,
    );

    const after = await stockItemRepo.findOneOrFail({
      where: { id: p.stockItemId, restaurantId: p.restaurantId },
    });

    const movement = await manager.getRepository(StockMovement).save(
      manager.getRepository(StockMovement).create({
        restaurantId: p.restaurantId,
        stockItemId: p.stockItemId,
        type: p.type,
        quantity: Math.abs(p.quantity),
        reason: p.reason,
        createdByUserId: p.createdByUserId,
      }),
    );

    const crossedBelowThreshold =
      before.quantityOnHand >= before.alertThreshold && after.quantityOnHand < after.alertThreshold;

    return { movement, alert: { stockItem: after, crossedBelowThreshold } };
  }

  /**
   * Runs AFTER the caller's transaction has resolved — never inside it.
   * Enqueueing an email for a movement that a later failure in the same
   * transaction then rolls back would send an alert for a change that never
   * actually happened.
   */
  async sendLowStockAlertsIfNeeded(alerts: AlertCandidate[]): Promise<void> {
    for (const alert of alerts) {
      if (!alert.crossedBelowThreshold) continue;

      const owners = await this.usersService.findAllScoped({ role: USER_ROLES.OWNER } as never);
      const owner = owners[0];
      if (!owner?.email) continue; // no owner user found for this restaurant — skip, never fail the caller

      await this.mailService.sendLowStockAlert(owner.email, {
        itemName: alert.stockItem.name,
        quantityOnHand: alert.stockItem.quantityOnHand,
        unit: alert.stockItem.unit,
        alertThreshold: alert.stockItem.alertThreshold,
      });
    }
  }
}
