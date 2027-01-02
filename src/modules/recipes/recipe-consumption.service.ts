import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, IsNull, MoreThanOrEqual, Not } from 'typeorm';
import { RecipeIngredient } from './entities/recipe-ingredient.entity';
import { RecipePortion } from './entities/recipe-portion.entity';
import { MenuItem } from '../menu/entities/menu-item.entity';
import { Table } from '../tables/entities/table.entity';
import { Sale } from '../sales/entities/sale.entity';
import { StockMovement } from '../stock/entities/stock-movement.entity';
import { StockItem } from '../stock/entities/stock-item.entity';
import { AlertCandidate, StockService } from '../stock/stock.service';
import { StockMovementType } from '@shared/enums/stock-movement-type';
import { roundQuantity, toStockQuantity } from '@shared/utils/units';
import { StockItemKind } from '@shared/enums/stock-item-kind';

/** Net encore « ouvert » d'un produit pour un plat sur une table. */
interface OpenConsumption {
  menuItemId: string;
  stockItemId: string;
  quantity: number;
  portions: number;
}

/**
 * L'heure à laquelle le mobile a créé l'ajout, lue dans sa clé d'idempotence
 * (`orderitem-<table>-<microsecondes>`), ou null si elle n'a pas ce format.
 */
export function orderedAtFromClientId(clientId: string): Date | null {
  const match = /^orderitem-.+-(\d{15,17})$/.exec(clientId);
  return match ? new Date(Number(match[1]) / 1000) : null;
}

/**
 * Sorties de stock central des recettes (ingrédients de cuisine). Les ingrédients sortent du stock central dès
 * que le plat est ajouté à la table, reviennent s'il est retiré ou la table
 * vidée, et le paiement ne décompte que ce qui ne l'a pas déjà été. Le stock
 * peut devenir négatif : rien n'est jamais bloqué.
 */
@Injectable()
export class RecipeConsumptionService {
  private readonly logger = new Logger(RecipeConsumptionService.name);

  constructor(
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly stockService: StockService,
  ) {}

  /** Un plat ajouté (delta > 0) ou retiré (delta < 0) d'une table. */
  async applyOrderDelta(params: {
    restaurantId: string;
    tableId: string;
    menuItemId: string;
    delta: number;
    orderedAt: Date | null;
  }): Promise<void> {
    const { restaurantId, tableId, menuItemId, delta, orderedAt } = params;
    if (!delta) return;

    const alerts = await this.dataSource.transaction(async (manager) => {
      await this.lockTable(manager, restaurantId, tableId);
      if (delta > 0) {
        // Ajout hors ligne arrivé après le paiement : la vente l'a déjà décompté.
        if (orderedAt && (await this.paidSince(manager, restaurantId, tableId, orderedAt))) return [];
        return this.consume(manager, restaurantId, tableId, menuItemId, delta);
      }
      const open = await this.openConsumption(manager, restaurantId, tableId);
      await this.putBack(
        manager,
        restaurantId,
        tableId,
        open.filter((line) => line.menuItemId === menuItemId),
        -delta,
      );
      return [];
    });

    await this.sendAlerts(alerts);
  }

  /**
   * Paiement : réutilise la transaction de la vente. Seules les portions non
   * consommées à la commande sortent (toutes pour une vente sans table).
   * Retourne les alertes, à envoyer par l'appelant après le commit.
   */
  async settleForSale(
    manager: EntityManager,
    params: {
      restaurantId: string;
      tableId: string | null;
      lines: { menuItemId?: string | null; quantity: number }[];
    },
  ): Promise<AlertCandidate[]> {
    const { restaurantId, tableId } = params;
    const sold = new Map<string, number>();
    for (const line of params.lines) {
      if (!line.menuItemId) continue;
      sold.set(line.menuItemId, (sold.get(line.menuItemId) ?? 0) + line.quantity);
    }

    let open: OpenConsumption[] = [];
    if (tableId) {
      await this.lockTable(manager, restaurantId, tableId);
      open = await this.openConsumption(manager, restaurantId, tableId);
    }

    const alerts: AlertCandidate[] = [];
    for (const [menuItemId, quantity] of sold) {
      const already = Math.max(
        0,
        ...open.filter((line) => line.menuItemId === menuItemId).map((line) => line.portions),
      );
      if (quantity > already) {
        alerts.push(
          ...(await this.consume(manager, restaurantId, tableId, menuItemId, quantity - already)),
        );
      }
    }

    if (tableId) await this.settleTable(manager, restaurantId, tableId);
    return alerts;
  }

  /** « Vider » une table : tout ce qui restait ouvert retourne au stock. */
  async releaseTable(restaurantId: string, tableId: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await this.lockTable(manager, restaurantId, tableId);
      const open = await this.openConsumption(manager, restaurantId, tableId);
      await this.putBack(manager, restaurantId, tableId, open, Infinity);
      await this.settleTable(manager, restaurantId, tableId);
    });
  }

  /** Après commit uniquement. Une alerte qui échoue ne fait pas échouer la commande. */
  async sendAlerts(alerts: AlertCandidate[]): Promise<void> {
    try {
      await this.stockService.sendLowStockAlertsIfNeeded(alerts);
    } catch (error) {
      this.logger.error('Alerte de stock bas non envoyée', error as Error);
    }
  }

  private async consume(
    manager: EntityManager,
    restaurantId: string,
    tableId: string | null,
    menuItemId: string,
    portions: number,
  ): Promise<AlertCandidate[]> {
    // Portion (1/2 poulet) : la recette de sa base, multipliée.
    const portion = await manager
      .getRepository(RecipePortion)
      .findOne({ where: { restaurantId, menuItemId } });
    const factor = portion?.factor ?? 1;
    const recipe = await manager.getRepository(RecipeIngredient).find({
      where: { restaurantId, menuItemId: portion?.baseMenuItemId ?? menuItemId },
      relations: ['stockItem', 'stockItem.servingMeasure'],
    });
    if (recipe.length === 0) return [];

    const dish = await manager
      .getRepository(MenuItem)
      .findOne({ where: { id: menuItemId, restaurantId }, withDeleted: true });
    const reason = `Recette : ${dish?.name ?? 'plat'} × ${portions}`;

    const alerts: AlertCandidate[] = [];
    for (const line of [...recipe].sort((a, b) => a.stockItemId.localeCompare(b.stockItemId))) {
      if (!line.stockItem) continue; // produit supprimé
      // Bouteille ou soda du bar : il sort de la dotation du caissier (BarConsumptionService).
      if (line.stockItem.kind === StockItemKind.FINISHED) continue;
      const perPortion = toStockQuantity(line.quantity, line.unit, line.stockItem);
      if (perPortion === null) {
        this.logger.warn(`Recette ${menuItemId} : unité « ${line.unit} » incompatible, ligne ignorée`);
        continue;
      }
      const { alert } = await this.stockService.applyMovement(manager, {
        restaurantId,
        stockItemId: line.stockItemId,
        type: StockMovementType.VENTE,
        quantity: roundQuantity(perPortion * factor * portions),
        reason,
        createdByUserId: null,
        menuItemId,
        tableId,
        portions,
      });
      alerts.push(alert);
    }
    return alerts;
  }

  /**
   * Remet au stock jusqu'à `portions` de ce qui est ouvert, au prorata de ce qui
   * a réellement été consommé (juste même si la recette a changé entre-temps).
   */
  private async putBack(
    manager: EntityManager,
    restaurantId: string,
    tableId: string,
    open: OpenConsumption[],
    portions: number,
  ): Promise<void> {
    for (const line of [...open].sort((a, b) => a.stockItemId.localeCompare(b.stockItemId))) {
      const count = Math.min(portions, line.portions);
      if (count <= 0 || line.quantity <= 0) continue;
      // Produit supprimé depuis : rien à remettre.
      const stockItem = await manager
        .getRepository(StockItem)
        .findOne({ where: { id: line.stockItemId, restaurantId } });
      if (!stockItem) continue;
      await this.stockService.applyMovement(manager, {
        restaurantId,
        stockItemId: line.stockItemId,
        type: StockMovementType.RETOUR,
        quantity: roundQuantity((line.quantity * count) / line.portions),
        reason: 'Retiré de la commande',
        createdByUserId: null,
        menuItemId: line.menuItemId,
        tableId,
        portions: count,
      });
    }
  }

  private async openConsumption(
    manager: EntityManager,
    restaurantId: string,
    tableId: string,
  ): Promise<OpenConsumption[]> {
    const movements = await manager.getRepository(StockMovement).find({
      where: { restaurantId, tableId, settledAt: IsNull(), menuItemId: Not(IsNull()) },
    });
    const byKey = new Map<string, OpenConsumption>();
    for (const movement of movements) {
      const key = `${movement.menuItemId}:${movement.stockItemId}`;
      const line = byKey.get(key) ?? {
        menuItemId: movement.menuItemId!,
        stockItemId: movement.stockItemId,
        quantity: 0,
        portions: 0,
      };
      const sign = movement.type === StockMovementType.VENTE ? 1 : -1;
      line.quantity = roundQuantity(line.quantity + sign * movement.quantity);
      line.portions += sign * (movement.portions ?? 0);
      byKey.set(key, line);
    }
    return [...byKey.values()];
  }

  private async settleTable(manager: EntityManager, restaurantId: string, tableId: string): Promise<void> {
    await manager
      .getRepository(StockMovement)
      .update({ restaurantId, tableId, settledAt: IsNull() }, { settledAt: new Date() });
  }

  private async paidSince(
    manager: EntityManager,
    restaurantId: string,
    tableId: string,
    since: Date,
  ): Promise<boolean> {
    const sale = await manager
      .getRepository(Sale)
      .findOne({ where: { restaurantId, tableId, printedAt: MoreThanOrEqual(since) } });
    return !!sale;
  }

  /** Sérialise les calculs d'une même table (ajouts rapides, paiement simultané). */
  private async lockTable(manager: EntityManager, restaurantId: string, tableId: string): Promise<void> {
    await manager.getRepository(Table).findOne({
      where: { id: tableId, restaurantId },
      withDeleted: true,
      lock: { mode: 'pessimistic_write' },
    });
  }
}
