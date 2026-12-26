import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { BaseEntity } from '../../../shared/entities/base.entity';
import { Restaurant } from '../../restaurants/entities/restaurant.entity';
import { MenuItem } from '../../menu/entities/menu-item.entity';
import { decimalTransformer } from '../../../shared/utils/decimal.transformer';

/**
 * Un plat dont la recette est celle d'un autre × `factor` (1/2 poulet = 0,5 ×
 * poulet). Il suit les modifications de la base ; pas de chaîne de portions.
 */
@Entity({ name: 'recipe_portions' })
@Index('UQ_recipe_portions_menu_item', ['menuItemId'], { unique: true })
export class RecipePortion extends BaseEntity {
  @Column({ name: 'restaurant_id', type: 'uuid' })
  restaurantId: string;

  @ManyToOne(() => Restaurant, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'restaurant_id' })
  restaurant: Restaurant;

  @Column({ name: 'menu_item_id', type: 'uuid' })
  menuItemId: string;

  @ManyToOne(() => MenuItem, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'menu_item_id' })
  menuItem: MenuItem;

  @Column({ name: 'base_menu_item_id', type: 'uuid' })
  baseMenuItemId: string;

  @ManyToOne(() => MenuItem, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'base_menu_item_id' })
  baseMenuItem: MenuItem;

  @Column({ type: 'decimal', precision: 8, scale: 4, transformer: decimalTransformer })
  factor: number;
}
