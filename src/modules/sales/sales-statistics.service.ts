import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SaleItem } from './entities/sale-item.entity';
import {
  NO_DEPARTMENT_FILTER,
  QueryProductStatisticsDto,
} from './dto/query-product-statistics.dto';
import { parsePeriod } from './sales-period';
import { TenantContextService } from '@shared/tenant-context/tenant-context.service';

export interface ProductStatistics {
  // Null: off-menu line, grouped by name.
  menuItemId: string | null;
  name: string;
  quantity: number;
  amount: number;
}

/** Figures of the "Statistiques" page, one method per table or chart. */
@Injectable()
export class SalesStatisticsService {
  constructor(
    @InjectRepository(SaleItem)
    private readonly saleItemRepository: Repository<SaleItem>,
    private readonly tenantContext: TenantContextService,
  ) {}

  /** Every product sold over the period, highest amount first. */
  async getProducts(query: QueryProductStatisticsDto): Promise<ProductStatistics[]> {
    const [from, to] = parsePeriod(query.from, query.to);
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();

    const builder = this.saleItemRepository
      .createQueryBuilder('item')
      .innerJoin('item.sale', 'sale')
      .select('item.menuItemId', 'menuItemId')
      // A dish renamed during the period keeps a single entry.
      .addSelect('MAX(item.name)', 'name')
      .addSelect('SUM(item.quantity)', 'quantity')
      .addSelect('SUM(item.unitPrice * item.quantity)', 'amount')
      .where('sale.restaurantId = :restaurantId', { restaurantId })
      .andWhere('sale.printedAt BETWEEN :from AND :to', { from, to });

    if (query.cashierId) {
      builder.andWhere('sale.cashierId = :cashierId', { cashierId: query.cashierId });
    }
    if (query.departmentId === NO_DEPARTMENT_FILTER) {
      builder.andWhere('item.departmentId IS NULL');
    } else if (query.departmentId) {
      builder.andWhere('item.departmentId = :departmentId', { departmentId: query.departmentId });
    }

    const rows = await builder
      .groupBy('item.menuItemId')
      .addGroupBy('CASE WHEN item.menuItemId IS NULL THEN item.name END')
      .getRawMany<{
        menuItemId: string | null;
        name: string;
        quantity: string | number;
        amount: string | number;
      }>();

    return rows
      .map((row) => ({
        menuItemId: row.menuItemId ?? null,
        name: row.name,
        quantity: Number(row.quantity),
        amount: Number(row.amount),
      }))
      .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name, 'fr'));
  }
}
