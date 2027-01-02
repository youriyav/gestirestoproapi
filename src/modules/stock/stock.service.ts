import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, FindOptionsWhere, MoreThanOrEqual, Repository } from 'typeorm';
import { StockItem } from './entities/stock-item.entity';
import { StockMovement } from './entities/stock-movement.entity';
import { CashierStock } from './entities/cashier-stock.entity';
import { ServingMeasure } from './entities/serving-measure.entity';
import { RecipeIngredient } from '../recipes/entities/recipe-ingredient.entity';
import {
  formatStockQuantity,
  MEASURE_UNIT,
  roundQuantity,
  StockUnitInfo,
  toStockQuantity,
  wholeMeasures,
} from '@shared/utils/units';
import { StockItemKind } from '@shared/enums/stock-item-kind';
import { CreateStockItemDto } from './dto/create-stock-item.dto';
import { UpdateStockItemDto } from './dto/update-stock-item.dto';
import { CreateStockMovementDto } from './dto/create-stock-movement.dto';
import { StockMovementType } from '@shared/enums/stock-movement-type';
import { TenantScopedBaseService } from '@shared/services/tenant-scoped-base.service';
import { TenantContextService } from '@shared/tenant-context/tenant-context.service';
import { UsersService } from '@modules/users/users.service';
import { MailService } from '@modules/mail/mail.service';
import { DepartmentsService } from '@modules/departments/departments.service';
import { USER_ROLES } from '@shared/enums/user-roles';

export interface AlertCandidate {
  stockItem: StockItem;
  crossedBelowThreshold: boolean;
}

/** La mesure d'une bouteille, avec le nombre de mesures qu'elle donne. */
export type ServingMeasureInfo = Pick<ServingMeasure, 'id' | 'name' | 'volumeCl'> & { perBottle: number };

export function servingMeasureInfo(
  item: Pick<StockItem, 'containerVolumeCl' | 'servingsPerBottle'>,
  measure?: ServingMeasure | null,
): ServingMeasureInfo | null {
  if (!measure || !item.containerVolumeCl) return null;
  const perBottle = item.servingsPerBottle ?? roundQuantity(item.containerVolumeCl / measure.volumeCl);
  return { id: measure.id, name: measure.name, volumeCl: measure.volumeCl, perBottle };
}

/** Remplace la relation chargée par la mesure telle que les écrans la lisent. */
export function withServingMeasure<T extends StockItem>(item: T): T {
  return { ...item, servingMeasure: servingMeasureInfo(item, item.servingMeasure) } as T;
}

/** Longest level history the chart may ask for. */
const MAX_LEVEL_RANGE_DAYS = 92;

/** What a movement type does to the central stock (see StockMovementType). */
const OUTGOING_MOVEMENTS = new Set([
  StockMovementType.VENTE,
  StockMovementType.PERTE,
  StockMovementType.ATTRIBUTION,
]);

export interface StockLevels {
  unit: string;
  containerVolumeCl: number | null;
  servingMeasure: ServingMeasureInfo | null;
  alertThreshold: number;
  quantityOnHand: number;
  // Signed quantities, oldest first: the past level is rebuilt from today's.
  movements: { at: Date; delta: number }[];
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
    private readonly departmentsService: DepartmentsService,
    tenantContext: TenantContextService,
  ) {
    super(stockItemRepository, tenantContext);
  }

  async findAll(): Promise<(StockItem & { belowThreshold: boolean })[]> {
    const items = await this.findAllScoped(undefined, {
      order: { name: 'ASC' },
      relations: ['servingMeasure'],
    });
    return items.map((item) => ({
      ...withServingMeasure(item),
      belowThreshold: item.quantityOnHand < item.alertThreshold,
    }));
  }

  /** Column-to-column comparison — findAllScoped's plain `where` object can't express this. */
  async findLowStock(): Promise<StockItem[]> {
    const items = await this.stockItemRepository
      .createQueryBuilder('item')
      .leftJoinAndSelect('item.servingMeasure', 'measure')
      .where('item.restaurantId = :restaurantId', {
        restaurantId: this.tenantContext.getRestaurantIdOrThrow(),
      })
      .andWhere('item.quantityOnHand < item.alertThreshold')
      .orderBy('item.name', 'ASC')
      .getMany();
    return items.map(withServingMeasure);
  }

  /** Movement history for one stock item, most recent first — 404s if it's not this tenant's. */
  async findMovements(stockItemId: string): Promise<StockMovement[]> {
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();
    await this.findOneScopedOrFail(stockItemId);

    const movements = await this.stockMovementRepository.find({
      where: { restaurantId, stockItemId },
      relations: ['createdByUser'],
      order: { createdAt: 'DESC' },
      take: 200,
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

  /** Every movement since `from` (not capped like the history), to chart the level. */
  async findLevels(stockItemId: string, from: string): Promise<StockLevels> {
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();
    const item = await this.findOneScopedOrFail(stockItemId);
    const since = new Date(from);
    if (Date.now() - since.getTime() > MAX_LEVEL_RANGE_DAYS * 24 * 60 * 60 * 1000) {
      throw new BadRequestException(`Période trop longue (${MAX_LEVEL_RANGE_DAYS} jours au plus).`);
    }

    const movements = await this.stockMovementRepository.find({
      where: { restaurantId, stockItemId, createdAt: MoreThanOrEqual(since) },
      select: { id: true, type: true, quantity: true, createdAt: true },
      order: { createdAt: 'ASC' },
    });

    return {
      unit: item.unit,
      containerVolumeCl: item.containerVolumeCl ?? null,
      servingMeasure: servingMeasureInfo(item, await this.measureOf(item)),
      alertThreshold: item.alertThreshold,
      quantityOnHand: item.quantityOnHand,
      movements: movements.map((m) => ({
        at: m.createdAt,
        delta: OUTGOING_MOVEMENTS.has(m.type) ? -m.quantity : m.quantity,
      })),
    };
  }

  async create(dto: CreateStockItemDto): Promise<StockItem> {
    if (dto.containerVolumeCl) this.assertCanHaveVolume(dto.kind ?? StockItemKind.FINISHED);
    if (dto.servingMeasureId) {
      await this.assertMeasureFits(
        dto.servingMeasureId,
        this.tenantContext.getRestaurantIdOrThrow(),
        dto.containerVolumeCl,
      );
    }
    this.assertMeasureForServings(dto.servingsPerBottle, dto.servingMeasureId);
    if (dto.departmentId) await this.departmentsService.assertBelongsToRestaurant(dto.departmentId);
    return this.saveScoped({
      departmentId: dto.departmentId ?? null,
      servingMeasureId: dto.servingMeasureId ?? null,
      servingsPerBottle: dto.servingsPerBottle ?? null,
      name: dto.name,
      unit: dto.unit,
      kind: dto.kind ?? StockItemKind.FINISHED,
      alertThreshold: dto.alertThreshold ?? 0,
      costPerUnit: dto.costPerUnit ?? null,
      containerVolumeCl: dto.containerVolumeCl ?? null,
    });
  }

  async update(id: string, dto: UpdateStockItemDto): Promise<StockItem> {
    if (dto.departmentId) await this.departmentsService.assertBelongsToRestaurant(dto.departmentId);
    const touchesRules =
      dto.unit !== undefined ||
      dto.kind !== undefined ||
      dto.containerVolumeCl !== undefined ||
      dto.servingMeasureId !== undefined ||
      dto.servingsPerBottle !== undefined;
    if (!touchesRules) return this.updateScoped(id, dto);

    const item = await this.findOneScopedOrFail(id);
    const kind = dto.kind ?? item.kind;
    const volume = dto.containerVolumeCl !== undefined ? dto.containerVolumeCl : item.containerVolumeCl;
    const volumeChanged = (volume ?? null) !== (item.containerVolumeCl ?? null);
    if (volume) this.assertCanHaveVolume(kind);
    if (dto.kind !== undefined && dto.kind !== item.kind) await this.assertKindCanChange(id, dto.kind);
    if (dto.unit !== undefined || volumeChanged) {
      await this.assertUnitFitsRecipes(item, { unit: dto.unit ?? item.unit, containerVolumeCl: volume });
    }
    if (volumeChanged && !volume) await this.assertNoServing(id);
    if (dto.servingMeasureId) await this.assertMeasureFits(dto.servingMeasureId, item.restaurantId, volume);

    // Sans contenance, plus de mesure ; une autre mesure n'hérite pas du nombre de l'ancienne.
    const measureId =
      volumeChanged && !volume
        ? null
        : dto.servingMeasureId !== undefined
          ? dto.servingMeasureId
          : (item.servingMeasureId ?? null);
    this.assertMeasureForServings(dto.servingsPerBottle, measureId);
    if (item.servingMeasureId && !measureId) await this.assertMeasureNotInRecipes(item);
    const measureChanged = measureId !== (item.servingMeasureId ?? null);
    const perBottle = !measureId
      ? null
      : dto.servingsPerBottle !== undefined
        ? dto.servingsPerBottle
        : measureChanged
          ? null
          : (item.servingsPerBottle ?? null);
    const perBottleChanged = perBottle !== (item.servingsPerBottle ?? null);

    const changes = {
      ...dto,
      ...(measureChanged ? { servingMeasureId: measureId } : {}),
      ...(perBottleChanged ? { servingsPerBottle: perBottle } : {}),
    };
    const updated = await this.updateScoped(id, changes);
    if (volume && (volumeChanged || measureChanged || perBottleChanged)) {
      await this.updateServings(item, { volume, measureId, perBottle });
    }
    return updated;
  }

  /**
   * Les articles vendus en dose suivent la bouteille : « 1 shot » reste 1 shot
   * avec la nouvelle fraction, une autre dose garde ses cl.
   */
  private async updateServings(
    before: StockItem,
    next: { volume: number; measureId: string | null; perBottle: number | null },
  ): Promise<void> {
    const dishes: { id: string; stock_serving_cl: string }[] = await this.dataSource.query(
      'SELECT "id", "stock_serving_cl" FROM "menu_items" WHERE "stock_item_id" = $1 AND "stock_serving_cl" IS NOT NULL',
      [before.id],
    );
    if (dishes.length === 0) return;
    // Volume de la mesure qu'on quitte, sinon de celle qu'on choisit (« Shot 4 cl » → 1 shot).
    const measure = await this.measureOf({
      ...before,
      servingMeasureId: before.servingMeasureId ?? next.measureId,
    });
    for (const dish of dishes) {
      let cl = Number(dish.stock_serving_cl);
      let count: number | null = null;
      if (next.perBottle) {
        if (before.servingsPerBottle && before.containerVolumeCl) {
          count = wholeMeasures(cl, before.containerVolumeCl, before.servingsPerBottle);
        }
        if (count === null && cl === measure?.volumeCl) count = 1;
      }
      let quantity = roundQuantity(cl / next.volume);
      if (count !== null && next.perBottle) {
        cl = Math.round(((count * next.volume) / next.perBottle) * 100) / 100;
        quantity = roundQuantity(count / next.perBottle);
      }
      await this.dataSource.query(
        'UPDATE "menu_items" SET "stock_serving_cl" = $2, "stock_quantity_per_sale" = $3 WHERE "id" = $1',
        [dish.id, cl, quantity],
      );
    }
  }

  private assertMeasureForServings(
    perBottle: number | null | undefined,
    measureId: string | null | undefined,
  ): void {
    if (perBottle && !measureId) {
      throw new BadRequestException('Choisissez la mesure de détail avant son nombre par bouteille.');
    }
  }

  private async assertMeasureFits(
    measureId: string,
    restaurantId: string,
    volume: number | null | undefined,
  ): Promise<void> {
    if (!volume) {
      throw new BadRequestException("Une mesure de détail demande la contenance de la bouteille.");
    }
    const measure = await this.dataSource
      .getRepository(ServingMeasure)
      .findOne({ where: { id: measureId, restaurantId } });
    if (!measure) throw new BadRequestException('Mesure de détail introuvable.');
  }

  private async measureOf(item: StockItem): Promise<ServingMeasure | null> {
    if (!item.servingMeasureId) return null;
    return this.dataSource
      .getRepository(ServingMeasure)
      .findOne({ where: { id: item.servingMeasureId, restaurantId: item.restaurantId } });
  }

  private assertCanHaveVolume(kind: StockItemKind): void {
    if (kind === StockItemKind.INGREDIENT) {
      throw new BadRequestException('La contenance concerne les bouteilles vendues au bar, pas les ingrédients.');
    }
  }

  private async assertNoServing(id: string): Promise<void> {
    const used: unknown[] = await this.dataSource.query(
      'SELECT 1 FROM "menu_items" WHERE "stock_item_id" = $1 AND "stock_serving_cl" IS NOT NULL AND "deletedAt" IS NULL LIMIT 1',
      [id],
    );
    if (used.length > 0) {
      throw new ConflictException(
        "Des articles du menu vendent ce produit en dose (baby, verre) : changez-les d'abord.",
      );
    }
  }

  /** Un produit ne change de type que s'il n'est plus utilisé comme l'ancien. */
  private async assertKindCanChange(id: string, kind: StockItemKind): Promise<void> {
    // Le type décide d'où sort le produit d'une recette (stock central ou dotation).
    const inRecipe: unknown[] = await this.dataSource.query(
      'SELECT 1 FROM "recipe_ingredients" ri JOIN "menu_items" mi ON mi."id" = ri."menu_item_id" WHERE ri."stock_item_id" = $1 AND mi."deletedAt" IS NULL LIMIT 1',
      [id],
    );
    if (inRecipe.length > 0) {
      throw new ConflictException("Ce produit entre dans une recette : retirez-l'en d'abord.");
    }
    if (kind === StockItemKind.FINISHED) return;
    const used: unknown[] = await this.dataSource.query(
      'SELECT 1 FROM "menu_items" WHERE "stock_item_id" = $1 AND "deletedAt" IS NULL UNION ALL SELECT 1 FROM "cashier_stock" WHERE "stock_item_id" = $1 AND ABS("quantity") > 0.001 LIMIT 1',
      [id],
    );
    if (used.length > 0) {
      throw new ConflictException(
        'Ce produit est lié à un article du menu ou détenu par un caissier : il reste un produit fini.',
      );
    }
  }

  private async assertUnitFitsRecipes(item: StockItem, next: StockUnitInfo): Promise<void> {
    if (next.unit === item.unit && (next.containerVolumeCl ?? null) === (item.containerVolumeCl ?? null)) return;
    const lines = await this.dataSource
      .getRepository(RecipeIngredient)
      .find({ where: { restaurantId: item.restaurantId, stockItemId: item.id } });
    // Une ligne en « mesure » reste valable tant que le produit est une bouteille
    // (le retrait de la mesure est contrôlé par assertMeasureNotInRecipes).
    const fits = (line: RecipeIngredient) =>
      line.unit === MEASURE_UNIT
        ? !!next.containerVolumeCl
        : toStockQuantity(line.quantity, line.unit, next) !== null;
    if (!lines.every(fits)) {
      throw new BadRequestException(
        `Des recettes utilisent ce produit avec une unité incompatible avec « ${next.unit} ».`,
      );
    }
  }

  private async assertMeasureNotInRecipes(item: StockItem): Promise<void> {
    const lines = await this.dataSource
      .getRepository(RecipeIngredient)
      .find({ where: { restaurantId: item.restaurantId, stockItemId: item.id, unit: MEASURE_UNIT } });
    if (lines.length > 0) {
      throw new BadRequestException(
        'Des recettes dosent ce produit dans sa mesure de détail : changez leur unité avant de la retirer.',
      );
    }
  }

  /** Le produit de ce nom s'il existe déjà (l'index unique l'impose), sinon il est créé. */
  async findOrCreateByName(name: string): Promise<StockItem> {
    const existing = await this.stockItemRepository.findOne({
      where: { name, ...this.scope() } as FindOptionsWhere<StockItem>,
    });
    if (existing?.kind === StockItemKind.INGREDIENT) {
      throw new ConflictException(`« ${name} » est un ingrédient de cuisine : utilisez une recette.`);
    }
    if (existing) return existing;
    return this.saveScoped({ name, unit: 'unité', alertThreshold: 0, costPerUnit: null });
  }

  /**
   * Suppression douce d'un produit de stock. Refusée tant qu'un caissier en détient
   * encore ou qu'une recette l'utilise ; les plats liés sont détachés (ils restent vendables, sans décompte).
   */
  async remove(id: string): Promise<void> {
    await this.findOneScopedOrFail(id);
    await this.dataSource.transaction(async (manager) => {
      const held = await manager
        .getRepository(CashierStock)
        .createQueryBuilder('cs')
        .where('cs.stockItemId = :id AND ABS(cs.quantity) > 0.001', { id })
        .getCount();
      if (held > 0) {
        throw new ConflictException(
          'Des caissiers détiennent encore ce produit : récupérez-le d\'abord avec "Retour".',
        );
      }
      const dishes: { name: string }[] = await manager.query(
        'SELECT mi."name" FROM "recipe_ingredients" ri JOIN "menu_items" mi ON mi."id" = ri."menu_item_id" WHERE ri."stock_item_id" = $1 AND mi."deletedAt" IS NULL ORDER BY mi."name"',
        [id],
      );
      if (dishes.length > 0) {
        throw new ConflictException(
          `Ce produit entre dans la recette de : ${dishes.map((dish) => dish.name).join(', ')}. Retirez-le d'abord de ces recettes.`,
        );
      }
      // Restent au plus les recettes de plats supprimés.
      await manager.query('DELETE FROM "recipe_ingredients" WHERE "stock_item_id" = $1', [id]);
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
      // Consommation de recette uniquement.
      menuItemId?: string;
      tableId?: string | null;
      portions?: number;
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
        menuItemId: p.menuItemId ?? null,
        tableId: p.tableId ?? null,
        portions: p.portions ?? null,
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

      const unitInfo = {
        ...alert.stockItem,
        servingMeasure: servingMeasureInfo(alert.stockItem, await this.measureOf(alert.stockItem)),
      };
      await this.mailService.sendLowStockAlert(owner.email, {
        itemName: alert.stockItem.name,
        quantityLabel: formatStockQuantity(alert.stockItem.quantityOnHand, unitInfo),
        thresholdLabel: formatStockQuantity(alert.stockItem.alertThreshold, unitInfo),
      });
    }
  }
}
