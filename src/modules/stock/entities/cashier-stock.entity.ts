import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { BaseEntity } from '../../../shared/entities/base.entity';
import { Restaurant } from '../../restaurants/entities/restaurant.entity';
import { User } from '../../users/users.entity';
import { StockItem } from './stock-item.entity';
import { decimalTransformer } from '../../../shared/utils/decimal.transformer';

/**
 * Dotation d'un caissier : ce qu'il détient d'un produit de stock. Augmente à
 * l'attribution, baisse à chaque vente et au retour ; peut devenir négatif
 * (une vente n'est jamais bloquée). Ne change que par un CashierStockMovement.
 */
@Entity({ name: 'cashier_stock' })
@Index(['cashierId', 'stockItemId'], { unique: true })
export class CashierStock extends BaseEntity {
  @Column({ name: 'restaurant_id', type: 'uuid' })
  restaurantId: string;

  @ManyToOne(() => Restaurant, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'restaurant_id' })
  restaurant: Restaurant;

  @Column({ name: 'cashier_id', type: 'uuid' })
  cashierId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'cashier_id' })
  cashier: User;

  @Column({ name: 'stock_item_id', type: 'uuid' })
  stockItemId: string;

  @ManyToOne(() => StockItem, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'stock_item_id' })
  stockItem: StockItem;

  @Column({ type: 'decimal', precision: 12, scale: 3, default: 0, transformer: decimalTransformer })
  quantity: number;
}
