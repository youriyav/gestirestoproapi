import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, IsNull, Repository } from 'typeorm';
import { CashierStock } from './entities/cashier-stock.entity';
import { CashierStockMovement } from './entities/cashier-stock-movement.entity';
import { StockItem } from './entities/stock-item.entity';
import {
  AlertCandidate,
  ServingMeasureInfo,
  servingMeasureInfo,
  StockDeduction,
  StockService,
  withServingMeasure,
} from './stock.service';
import {
  CashierAllocationDto,
  CashierResetAllDto,
  CashierResetDto,
  CashierSetQuantityDto,
} from './dto/cashier-allocation.dto';
import { StockItemKind } from '@shared/enums/stock-item-kind';
import { StockMovementType } from '@shared/enums/stock-movement-type';
import { CashierStockMovementType } from '@shared/enums/cashier-stock-movement-type';
import { USER_ROLES } from '@shared/enums/user-roles';
import { quantityTolerance } from '@shared/utils/units';
import { TenantContextService } from '@shared/tenant-context/tenant-context.service';
import { User } from '@modules/users/users.entity';

export interface CashierBalance {
  cashierId: string;
  cashierName: string;
  stockItemId: string;
  name: string;
  unit: string;
  containerVolumeCl: number | null;
  servingMeasure: ServingMeasureInfo | null;
  /** Restante : solde actuel. */
  quantity: number;
  /** Coût d'achat unitaire du produit (null si non renseigné). */
  costPerUnit: number | null;
  /** Vendue aujourd'hui : ventes + ajouts sur table − retraits. */
  soldQuantity: number;
  /** Initiale = restante + vendue (début de journée + attributions − retours). */
  initialQuantity: number;
  /** Coût total des quantités vendues (null sans coût unitaire). */
  soldCost: number | null;
}

/** Minuit (heure du serveur) : début de la « journée courante » quand l'appli n'envoie pas `from`. */
function startOfToday(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

/**
 * Dotation de stock des caissiers. Attribuer sort du stock central et
 * augmente la dotation ; une vente baisse la dotation du vendeur (jamais le
 * stock central) ; un retour fait l'inverse de l'attribution.
 */
@Injectable()
export class CashierStockService {
  constructor(
    @InjectRepository(CashierStock)
    private readonly balanceRepository: Repository<CashierStock>,
    @InjectRepository(CashierStockMovement)
    private readonly movementRepository: Repository<CashierStockMovement>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly stockService: StockService,
    private readonly tenantContext: TenantContextService,
  ) {}

  /** Attribue [quantity] du produit au caissier : stock central − q, dotation + q (une transaction). */
  async allocate(dto: CashierAllocationDto): Promise<CashierBalance> {
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();
    const userId = this.tenantContext.getUserId() ?? null;

    const { alert } = await this.dataSource.transaction(async (manager) => {
      const item = await this.assertCashierAndItem(manager, restaurantId, dto.cashierId, dto.stockItemId);
      this.assertFinishedProduct(item);
      const result = await this.stockService.applyMovement(manager, {
        restaurantId,
        stockItemId: dto.stockItemId,
        type: StockMovementType.ATTRIBUTION,
        quantity: dto.quantity,
        reason: dto.reason ?? null,
        createdByUserId: userId,
      });
      await this.changeBalance(manager, restaurantId, dto.cashierId, dto.stockItemId, dto.quantity);
      await this.logMovement(manager, {
        restaurantId,
        cashierId: dto.cashierId,
        stockItemId: dto.stockItemId,
        type: CashierStockMovementType.ATTRIBUTION,
        quantity: dto.quantity,
        reason: dto.reason ?? null,
        createdByUserId: userId,
      });
      return result;
    });

    await this.stockService.sendLowStockAlertsIfNeeded([alert]); // après commit
    return this.balanceOf(dto.cashierId, dto.stockItemId);
  }

  /** Le caissier rend [quantity] : dotation − q, stock central + q. Refusé au-delà de son solde. */
  async returnToCentral(dto: CashierAllocationDto): Promise<CashierBalance> {
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();
    const userId = this.tenantContext.getUserId() ?? null;

    await this.dataSource.transaction(async (manager) => {
      const item = await this.assertCashierAndItem(manager, restaurantId, dto.cashierId, dto.stockItemId);
      const current = await manager.getRepository(CashierStock).findOne({
        where: { cashierId: dto.cashierId, stockItemId: dto.stockItemId, restaurantId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!current || current.quantity + quantityTolerance(item) < dto.quantity) {
        throw new BadRequestException(
          `Le caissier ne détient que ${current?.quantity ?? 0} de ce produit.`,
        );
      }
      await this.stockService.applyMovement(manager, {
        restaurantId,
        stockItemId: dto.stockItemId,
        type: StockMovementType.RETOUR,
        quantity: dto.quantity,
        reason: dto.reason ?? null,
        createdByUserId: userId,
      });
      await this.changeBalance(
        manager,
        restaurantId,
        dto.cashierId,
        dto.stockItemId,
        -dto.quantity,
      );
      await this.logMovement(manager, {
        restaurantId,
        cashierId: dto.cashierId,
        stockItemId: dto.stockItemId,
        type: CashierStockMovementType.RETOUR,
        quantity: dto.quantity,
        reason: dto.reason ?? null,
        createdByUserId: userId,
      });
    });

    return this.balanceOf(dto.cashierId, dto.stockItemId);
  }

  /** Remet la ligne à 0 : ce que le caissier détenait retourne au stock central. */
  async resetBalance(dto: CashierResetDto): Promise<CashierBalance> {
    return this.setBalance({
      cashierId: dto.cashierId,
      stockItemId: dto.stockItemId,
      quantity: 0,
      reason: dto.reason ?? 'Réinitialisation',
    });
  }

  /** Réinitialise toutes les lignes non nulles du caissier, dans une seule transaction. */
  async resetAll(dto: CashierResetAllDto): Promise<CashierBalance[]> {
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();
    const userId = this.tenantContext.getUserId() ?? null;

    const alerts = await this.dataSource.transaction(async (manager) => {
      const cashier = await manager
        .getRepository(User)
        .findOne({ where: { id: dto.cashierId, restaurantId } });
      if (!cashier || cashier.role !== USER_ROLES.CASHIER) {
        throw new NotFoundException('Caissier introuvable dans ce restaurant.');
      }
      const rows = await manager.getRepository(CashierStock).find({
        where: { cashierId: dto.cashierId, restaurantId },
      });
      const collected: (AlertCandidate | null)[] = [];
      for (const row of rows) {
        if (row.quantity === 0) continue;
        collected.push(
          await this.applyTarget(manager, {
            restaurantId,
            userId,
            cashierId: dto.cashierId,
            stockItemId: row.stockItemId,
            target: 0,
            reason: dto.reason ?? 'Réinitialisation',
          }),
        );
      }
      return collected;
    });

    await this.stockService.sendLowStockAlertsIfNeeded(alerts.flatMap((a) => (a ? [a] : [])));
    return this.findBalances(dto.cashierId);
  }

  /**
   * Fixe la quantité restante : l'écart avec le solde actuel est pris sur le stock
   * central (hausse) ou lui est rendu (baisse). Un solde négatif (dépassement) n'avait
   * rien sorti du stock central : il est simplement ramené à la nouvelle valeur.
   */
  async setBalance(dto: CashierSetQuantityDto): Promise<CashierBalance> {
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();
    const userId = this.tenantContext.getUserId() ?? null;

    const alert = await this.dataSource.transaction(async (manager) => {
      const item = await this.assertCashierAndItem(manager, restaurantId, dto.cashierId, dto.stockItemId);
      // Ramener à 0 reste possible, quel que soit le type.
      if (dto.quantity > 0) this.assertFinishedProduct(item);
      return this.applyTarget(manager, {
        restaurantId,
        userId,
        cashierId: dto.cashierId,
        stockItemId: dto.stockItemId,
        target: dto.quantity,
        tolerance: quantityTolerance(item),
        reason: dto.reason ?? 'Modification',
      });
    });

    await this.stockService.sendLowStockAlertsIfNeeded(alert ? [alert] : []);
    return this.balanceOf(dto.cashierId, dto.stockItemId);
  }

  /** Amène le solde à [target] (transaction ouverte par l'appelant). Retourne l'alerte de stock bas éventuelle. */
  private async applyTarget(
    manager: EntityManager,
    p: {
      restaurantId: string;
      userId: string | null;
      cashierId: string;
      stockItemId: string;
      target: number;
      /** Saisie en bouteilles + cl : un écart d'arrondi n'est pas une modification. */
      tolerance?: number;
      reason: string | null;
    },
  ): Promise<AlertCandidate | null> {
    const current = await manager.getRepository(CashierStock).findOne({
      where: { cashierId: p.cashierId, stockItemId: p.stockItemId, restaurantId: p.restaurantId },
      lock: { mode: 'pessimistic_write' },
    });
    const before = current?.quantity ?? 0;
    const balanceDelta = p.target - before;
    if (balanceDelta === 0 || (p.target !== 0 && Math.abs(balanceDelta) < (p.tolerance ?? 0))) return null;

    const centralDelta = Math.max(p.target, 0) - Math.max(before, 0);
    let alert: AlertCandidate | null = null;
    if (centralDelta !== 0) {
      const result = await this.stockService.applyMovement(manager, {
        restaurantId: p.restaurantId,
        stockItemId: p.stockItemId,
        type: centralDelta > 0 ? StockMovementType.ATTRIBUTION : StockMovementType.RETOUR,
        quantity: Math.abs(centralDelta),
        reason: p.reason,
        createdByUserId: p.userId,
      });
      alert = result.alert;
    }
    await this.changeBalance(manager, p.restaurantId, p.cashierId, p.stockItemId, balanceDelta);
    await this.logMovement(manager, {
      restaurantId: p.restaurantId,
      cashierId: p.cashierId,
      stockItemId: p.stockItemId,
      type: balanceDelta > 0 ? CashierStockMovementType.ATTRIBUTION : CashierStockMovementType.RETOUR,
      quantity: Math.abs(balanceDelta),
      reason: p.reason,
      createdByUserId: p.userId,
    });
    return alert;
  }

  /**
   * Point d'entrée des ventes : réutilise la transaction de SalesService.create,
   * donc la vente et la baisse de dotation sont validées ou annulées ensemble.
   * Ne bloque ni n'échoue jamais sur un solde négatif.
   */
  async deductForSale(
    manager: EntityManager,
    params: {
      restaurantId: string;
      cashierId: string;
      saleId: string;
      deductions: StockDeduction[];
    },
  ): Promise<void> {
    for (const deduction of params.deductions) {
      await this.changeBalance(
        manager,
        params.restaurantId,
        params.cashierId,
        deduction.stockItemId,
        -Math.abs(deduction.quantity),
      );
      await this.logMovement(manager, {
        restaurantId: params.restaurantId,
        cashierId: params.cashierId,
        stockItemId: deduction.stockItemId,
        type: CashierStockMovementType.VENTE,
        quantity: Math.abs(deduction.quantity),
        saleId: params.saleId,
        reason: null,
        createdByUserId: null,
      });
    }
  }

  // ----- Réservations liées à une table -----

  /** Réservé net (commande − annulation, non soldé) par caissier et produit sur une table. */
  private async openReservations(
    manager: EntityManager,
    restaurantId: string,
    tableId: string,
  ): Promise<{ cashierId: string; stockItemId: string; net: number }[]> {
    const rows = await manager
      .getRepository(CashierStockMovement)
      .createQueryBuilder('m')
      .select('m.cashierId', 'cashierId')
      .addSelect('m.stockItemId', 'stockItemId')
      .addSelect(
        `SUM(CASE WHEN m.type = :commande THEN m.quantity ELSE -m.quantity END)`,
        'net',
      )
      .where('m.restaurantId = :restaurantId AND m.tableId = :tableId AND m.settledAt IS NULL', {
        restaurantId,
        tableId,
      })
      .andWhere('m.type IN (:...types)', {
        types: [CashierStockMovementType.COMMANDE, CashierStockMovementType.ANNULATION],
      })
      .setParameter('commande', CashierStockMovementType.COMMANDE)
      .groupBy('m.cashierId')
      .addGroupBy('m.stockItemId')
      .getRawMany<{ cashierId: string; stockItemId: string; net: string }>();
    return rows.map((r) => ({ cashierId: r.cashierId, stockItemId: r.stockItemId, net: Number(r.net) }));
  }

  /**
   * Un caissier ajoute (quantity > 0) ou retire (quantity < 0) un produit
   * stocké sur une table : sa dotation baisse ou remonte. Un retrait ne remet
   * jamais plus que ce qu'il a lui-même réservé sur cette table. Ne bloque rien.
   */
  async reserveForOrderItem(params: {
    restaurantId: string;
    cashierId: string;
    tableId: string;
    stockItemId: string;
    quantity: number;
  }): Promise<void> {
    if (!params.quantity) return;
    await this.dataSource.transaction(async (manager) => {
      let amount = Math.abs(params.quantity);
      let type = CashierStockMovementType.COMMANDE;
      if (params.quantity < 0) {
        const mine = (await this.openReservations(manager, params.restaurantId, params.tableId)).find(
          (r) => r.cashierId === params.cashierId && r.stockItemId === params.stockItemId,
        );
        amount = Math.min(amount, Math.max(0, mine?.net ?? 0));
        type = CashierStockMovementType.ANNULATION;
        if (amount <= 0) return;
      }
      const sign = type === CashierStockMovementType.COMMANDE ? -1 : 1;
      await this.changeBalance(manager, params.restaurantId, params.cashierId, params.stockItemId, sign * amount);
      await this.logMovement(manager, {
        restaurantId: params.restaurantId,
        cashierId: params.cashierId,
        stockItemId: params.stockItemId,
        type,
        quantity: amount,
        tableId: params.tableId,
        reason: null,
        createdByUserId: null,
      });
    });
  }

  /**
   * Paiement d'une table : ne reste à décompter que ce qui n'a pas déjà été
   * réservé à l'ajout. Solde ensuite les réservations de la table.
   */
  async settleForSale(
    manager: EntityManager,
    params: { restaurantId: string; tableId: string; deductions: StockDeduction[] },
  ): Promise<StockDeduction[]> {
    const reserved = await this.openReservations(manager, params.restaurantId, params.tableId);
    const reservedByItem = new Map<string, number>();
    for (const r of reserved) {
      reservedByItem.set(r.stockItemId, (reservedByItem.get(r.stockItemId) ?? 0) + r.net);
    }

    const neededByItem = new Map<string, number>();
    for (const d of params.deductions) {
      neededByItem.set(d.stockItemId, (neededByItem.get(d.stockItemId) ?? 0) + d.quantity);
    }
    const remaining: StockDeduction[] = [];
    for (const [stockItemId, needed] of neededByItem) {
      const quantity = needed - Math.max(0, reservedByItem.get(stockItemId) ?? 0);
      if (quantity > 1e-5) remaining.push({ stockItemId, quantity });
    }

    await manager
      .getRepository(CashierStockMovement)
      .update(
        { restaurantId: params.restaurantId, tableId: params.tableId, settledAt: IsNull() },
        { settledAt: new Date() },
      );
    return remaining;
  }

  /** « Vider » une table : tout ce qui restait réservé retourne dans la dotation de ceux qui l'avaient pris. */
  async releaseTable(restaurantId: string, tableId: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      for (const r of await this.openReservations(manager, restaurantId, tableId)) {
        if (r.net <= 0) continue;
        await this.changeBalance(manager, restaurantId, r.cashierId, r.stockItemId, r.net);
        await this.logMovement(manager, {
          restaurantId,
          cashierId: r.cashierId,
          stockItemId: r.stockItemId,
          type: CashierStockMovementType.ANNULATION,
          quantity: r.net,
          tableId,
          reason: null,
          createdByUserId: null,
        });
      }
      await manager
        .getRepository(CashierStockMovement)
        .update({ restaurantId, tableId, settledAt: IsNull() }, { settledAt: new Date() });
    });
  }

  /** Soldes de tous les caissiers, ou d'un seul. */
  async findBalances(cashierId?: string, from?: Date): Promise<CashierBalance[]> {
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();
    const rows = await this.balanceRepository.find({
      where: { restaurantId, ...(cashierId ? { cashierId } : {}) },
      relations: ['stockItem', 'stockItem.servingMeasure', 'cashier'],
    });
    const sold = await this.soldSince(restaurantId, from ?? startOfToday(), cashierId);
    return rows
      .map((row) => this.toBalance(row, sold.get(`${row.cashierId}:${row.stockItemId}`) ?? 0))
      .sort((a, b) => a.cashierName.localeCompare(b.cashierName) || a.name.localeCompare(b.name));
  }

  /** Caissiers du restaurant (pour choisir à qui attribuer) — le propriétaire et le gestionnaire de stock y ont accès. */
  async findCashiers(): Promise<{ id: string; firstName: string; lastName: string }[]> {
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();
    const users = await this.dataSource
      .getRepository(User)
      .find({ where: { restaurantId, role: USER_ROLES.CASHIER }, order: { first_name: 'ASC' } });
    return users.map((u) => ({ id: u.id, firstName: u.first_name, lastName: u.last_name }));
  }

  /** La dotation de l'utilisateur connecté. */
  async findMine(from?: Date): Promise<CashierBalance[]> {
    const userId = this.tenantContext.getUserId();
    if (!userId) return [];
    return (await this.findBalances(userId, from)).sort((a, b) => a.name.localeCompare(b.name));
  }

  async findMovements(cashierId: string, stockItemId?: string): Promise<CashierStockMovement[]> {
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();
    const movements = await this.movementRepository.find({
      where: { restaurantId, cashierId, ...(stockItemId ? { stockItemId } : {}) },
      relations: ['stockItem', 'stockItem.servingMeasure'],
      order: { createdAt: 'DESC' },
      take: 200,
    });
    for (const movement of movements) {
      if (movement.stockItem) movement.stockItem = withServingMeasure(movement.stockItem);
    }
    return movements;
  }

  // ----- internes -----

  private async balanceOf(cashierId: string, stockItemId: string): Promise<CashierBalance> {
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();
    const row = await this.balanceRepository.findOneOrFail({
      where: { restaurantId, cashierId, stockItemId },
      relations: ['stockItem', 'stockItem.servingMeasure', 'cashier'],
    });
    return this.toBalance(row);
  }

  private toBalance(row: CashierStock, soldQuantity = 0): CashierBalance {
    const costPerUnit = row.stockItem.costPerUnit ?? null;
    return {
      cashierId: row.cashierId,
      cashierName: [row.cashier?.first_name, row.cashier?.last_name].filter(Boolean).join(' '),
      stockItemId: row.stockItemId,
      name: row.stockItem.name,
      unit: row.stockItem.unit,
      containerVolumeCl: row.stockItem.containerVolumeCl ?? null,
      servingMeasure: servingMeasureInfo(row.stockItem, row.stockItem.servingMeasure),
      quantity: row.quantity,
      costPerUnit,
      soldQuantity,
      initialQuantity: row.quantity + soldQuantity,
      soldCost: costPerUnit == null ? null : soldQuantity * costPerUnit,
    };
  }

  /** Vendu depuis [from], par « caissier:produit » : ventes + commandes − annulations. */
  private async soldSince(restaurantId: string, from: Date, cashierId?: string): Promise<Map<string, number>> {
    const qb = this.movementRepository
      .createQueryBuilder('m')
      .select('m.cashierId', 'cashierId')
      .addSelect('m.stockItemId', 'stockItemId')
      .addSelect('SUM(CASE WHEN m.type = :annulation THEN -m.quantity ELSE m.quantity END)', 'sold')
      .where('m.restaurantId = :restaurantId AND m.createdAt >= :from', { restaurantId, from })
      .andWhere('m.type IN (:...types)', {
        types: [
          CashierStockMovementType.VENTE,
          CashierStockMovementType.COMMANDE,
          CashierStockMovementType.ANNULATION,
        ],
      })
      .setParameter('annulation', CashierStockMovementType.ANNULATION)
      .groupBy('m.cashierId')
      .addGroupBy('m.stockItemId');
    if (cashierId) qb.andWhere('m.cashierId = :cashierId', { cashierId });
    const rows = await qb.getRawMany<{ cashierId: string; stockItemId: string; sold: string }>();
    return new Map(rows.map((r) => [`${r.cashierId}:${r.stockItemId}`, Number(r.sold)]));
  }

  private async assertCashierAndItem(
    manager: EntityManager,
    restaurantId: string,
    cashierId: string,
    stockItemId: string,
  ): Promise<StockItem> {
    const cashier = await manager
      .getRepository(User)
      .findOne({ where: { id: cashierId, restaurantId } });
    if (!cashier || cashier.role !== USER_ROLES.CASHIER) {
      throw new NotFoundException('Caissier introuvable dans ce restaurant.');
    }
    const item = await manager
      .getRepository(StockItem)
      .findOne({ where: { id: stockItemId, restaurantId } });
    if (!item) throw new NotFoundException('Produit de stock introuvable.');
    return item;
  }

  private assertFinishedProduct(item: StockItem): void {
    if (item.kind === StockItemKind.INGREDIENT) {
      throw new BadRequestException('Un ingrédient de cuisine ne se donne pas en dotation à un caissier.');
    }
  }

  /** Ajoute [delta] (signé) au solde, en créant la ligne si besoin — atomique, sans lecture préalable. */
  private async changeBalance(
    manager: EntityManager,
    restaurantId: string,
    cashierId: string,
    stockItemId: string,
    delta: number,
  ): Promise<void> {
    await manager.query(
      `INSERT INTO "cashier_stock" ("restaurant_id", "cashier_id", "stock_item_id", "quantity")
       VALUES ($1, $2, $3, $4)
       ON CONFLICT ("cashier_id", "stock_item_id")
       DO UPDATE SET "quantity" = "cashier_stock"."quantity" + EXCLUDED."quantity", "updatedAt" = now()`,
      [restaurantId, cashierId, stockItemId, delta],
    );
  }

  private async logMovement(
    manager: EntityManager,
    data: Partial<CashierStockMovement> &
      Pick<
        CashierStockMovement,
        'restaurantId' | 'cashierId' | 'stockItemId' | 'type' | 'quantity'
      >,
  ): Promise<void> {
    const repo = manager.getRepository(CashierStockMovement);
    await repo.save(repo.create(data));
  }
}
