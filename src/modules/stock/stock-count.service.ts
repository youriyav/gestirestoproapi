import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { StockCount } from './entities/stock-count.entity';
import { StockCountLine } from './entities/stock-count-line.entity';
import { StockItem } from './entities/stock-item.entity';
import { CreateStockCountDto } from './dto/create-stock-count.dto';
import { AlertCandidate, StockService, withServingMeasure } from './stock.service';
import { StockMovementType } from '@shared/enums/stock-movement-type';
import { TenantContextService } from '@shared/tenant-context/tenant-context.service';
import { quantityTolerance, roundQuantity } from '@shared/utils/units';

/** Inventaire physique : compare le comptage au stock théorique et corrige l'écart. */
@Injectable()
export class StockCountService {
  constructor(
    @InjectRepository(StockCount)
    private readonly countRepository: Repository<StockCount>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly stockService: StockService,
    private readonly tenantContext: TenantContextService,
  ) {}

  async create(dto: CreateStockCountDto): Promise<StockCount> {
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();
    const userId = this.tenantContext.getUserId() ?? null;
    const reason = `Inventaire du ${new Date().toLocaleDateString('fr-FR')}`;
    // Même ordre de verrouillage que les consommations de recettes (pas d'interblocage).
    const requested = [...dto.lines].sort((a, b) => a.stockItemId.localeCompare(b.stockItemId));

    const { count, alerts } = await this.dataSource.transaction(async (manager) => {
      const lines: Partial<StockCountLine>[] = [];
      const alerts: AlertCandidate[] = [];

      for (const line of requested) {
        const item = await manager.getRepository(StockItem).findOne({
          where: { id: line.stockItemId, restaurantId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!item) throw new NotFoundException('Produit de stock introuvable.');

        const gap = roundQuantity(line.countedQuantity - item.quantityOnHand);
        const difference = Math.abs(gap) < quantityTolerance(item) ? 0 : gap;
        lines.push({
          stockItemId: item.id,
          theoreticalQuantity: item.quantityOnHand,
          countedQuantity: line.countedQuantity,
          difference,
        });
        if (difference === 0) continue;

        const { alert } = await this.stockService.applyMovement(manager, {
          restaurantId,
          stockItemId: item.id,
          type: difference > 0 ? StockMovementType.AJUSTEMENT : StockMovementType.PERTE,
          quantity: Math.abs(difference),
          reason,
          createdByUserId: userId,
        });
        alerts.push(alert);
      }

      const repo = manager.getRepository(StockCount);
      const count = await repo.save(
        repo.create({
          restaurantId,
          note: dto.note?.trim() || null,
          createdByUserId: userId,
          lines: lines as StockCountLine[],
        }),
      );
      return { count, alerts };
    });

    await this.stockService.sendLowStockAlertsIfNeeded(alerts); // après commit
    return count;
  }

  /** Les derniers inventaires, du plus récent au plus ancien. */
  async findAll(): Promise<StockCount[]> {
    const counts = await this.countRepository.find({
      where: { restaurantId: this.tenantContext.getRestaurantIdOrThrow() },
      relations: ['lines', 'lines.stockItem', 'lines.stockItem.servingMeasure', 'createdByUser'],
      // Un produit supprimé depuis reste nommé dans l'historique.
      withDeleted: true,
      order: { createdAt: 'DESC' },
      take: 30,
    });

    return counts.map((count) => {
      for (const line of count.lines ?? []) {
        if (line.stockItem) line.stockItem = withServingMeasure(line.stockItem);
      }
      if (count.createdByUser) {
        count.createdByUser = {
          id: count.createdByUser.id,
          first_name: count.createdByUser.first_name,
          last_name: count.createdByUser.last_name,
        } as never;
      }
      return count;
    });
  }
}
