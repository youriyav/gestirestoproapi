import { Column, Entity, JoinColumn, ManyToOne } from 'typeorm';
import { BaseEntity } from '../../../shared/entities/base.entity';
import { MenuCategory } from './menu-category.entity';
import { Restaurant } from '../../restaurants/entities/restaurant.entity';
import { StockItem } from '../../stock/entities/stock-item.entity';
import { Department } from '../../departments/entities/department.entity';
import { decimalTransformer } from '../../../shared/utils/decimal.transformer';

@Entity({ name: 'menu_items' })
export class MenuItem extends BaseEntity {
  @Column()
  name: string;

  @Column({ name: 'category_id' })
  categoryId: string;

  @ManyToOne(() => MenuCategory, (category) => category.items, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'category_id' })
  category: MenuCategory;

  // Stored directly (not only derivable via category_id) so tenant scoping
  // never depends on a join being present or correct.
  @Column({ name: 'restaurant_id', type: 'uuid' })
  restaurantId: string;

  @ManyToOne(() => Restaurant, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'restaurant_id' })
  restaurant: Restaurant;

  // No price/availability here: a dish's price and availability depend on
  // the menu it's sold in — see MenuEntry.

  @Column({ nullable: true })
  unit?: string;

  @Column({ type: 'text', nullable: true })
  description?: string;

  @Column({ name: 'image_url', nullable: true })
  imageUrl?: string;

  @Column({ name: 'image_object_key', nullable: true })
  imageObjectKey?: string;

  @Column({ type: 'int', default: 0 })
  order: number;

  // Exception to its category's department; null = same as the category.
  @Column({ name: 'department_id', type: 'uuid', nullable: true })
  departmentId?: string | null;

  @ManyToOne(() => Department, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'department_id' })
  department?: Department | null;

  // Simple stock tracking: at most one stock item per dish, no
  // multi-ingredient recipes. Null stockItemId = not tracked, a normal case.
  @Column({ name: 'stock_item_id', type: 'uuid', nullable: true })
  stockItemId?: string | null;

  @ManyToOne(() => StockItem, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'stock_item_id' })
  stockItem?: StockItem | null;

  @Column({
    name: 'stock_quantity_per_sale',
    type: 'decimal',
    precision: 14,
    scale: 6,
    default: 1,
    transformer: decimalTransformer,
  })
  stockQuantityPerSale: number;

  // Dose vendue (baby, verre) d'un produit à contenance. Quand elle est posée,
  // stockQuantityPerSale en est déduit : dose / contenance.
  @Column({
    name: 'stock_serving_cl',
    type: 'decimal',
    precision: 8,
    scale: 2,
    nullable: true,
    transformer: decimalTransformer,
  })
  stockServingCl?: number | null;
}
