import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { BaseEntity } from '../../../shared/entities/base.entity';
import { Restaurant } from '../../restaurants/entities/restaurant.entity';
import { MenuItem } from '../../menu/entities/menu-item.entity';
import { StockItem } from '../../stock/entities/stock-item.entity';
import { decimalTransformer } from '../../../shared/utils/decimal.transformer';

/**
 * Une ligne de fiche technique : ce qu'une portion du plat consomme d'un produit
 * de stock. Lignes de configuration, remplacées en bloc (suppression réelle).
 */
@Entity({ name: 'recipe_ingredients' })
@Index('UQ_recipe_ingredients_item_stock', ['menuItemId', 'stockItemId'], { unique: true })
export class RecipeIngredient extends BaseEntity {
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

  @Column({ name: 'stock_item_id', type: 'uuid' })
  stockItemId: string;

  @ManyToOne(() => StockItem, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'stock_item_id' })
  stockItem: StockItem;

  // Exprimée dans `unit` (celle saisie), convertie à l'unité du produit à la consommation.
  @Column({ type: 'decimal', precision: 14, scale: 6, transformer: decimalTransformer })
  quantity: number;

  @Column()
  unit: string;
}
