import { Column, Entity, JoinColumn, ManyToOne } from 'typeorm';
import { BaseEntity } from '../../../shared/entities/base.entity';
import { StockCount } from './stock-count.entity';
import { StockItem } from './stock-item.entity';
import { decimalTransformer } from '../../../shared/utils/decimal.transformer';

const quantityColumn = {
  type: 'decimal' as const,
  precision: 14,
  scale: 6,
  transformer: decimalTransformer,
};

@Entity({ name: 'stock_count_lines' })
export class StockCountLine extends BaseEntity {
  @Column({ name: 'stock_count_id', type: 'uuid' })
  stockCountId: string;

  @ManyToOne(() => StockCount, (count) => count.lines, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'stock_count_id' })
  stockCount: StockCount;

  @Column({ name: 'stock_item_id', type: 'uuid' })
  stockItemId: string;

  @ManyToOne(() => StockItem, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'stock_item_id' })
  stockItem: StockItem;

  @Column({ name: 'theoretical_quantity', ...quantityColumn })
  theoreticalQuantity: number;

  @Column({ name: 'counted_quantity', ...quantityColumn })
  countedQuantity: number;

  // compté − théorique : négatif = manque.
  @Column(quantityColumn)
  difference: number;
}
