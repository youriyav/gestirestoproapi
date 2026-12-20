import { Column, Entity, JoinColumn, ManyToOne } from 'typeorm';
import { BaseEntity } from '../../../shared/entities/base.entity';
import { Restaurant } from '../../restaurants/entities/restaurant.entity';
import { User } from '../../users/users.entity';
import { StockItem } from './stock-item.entity';
import { CashierStockMovementType } from '../../../shared/enums/cashier-stock-movement-type';
import { decimalTransformer } from '../../../shared/utils/decimal.transformer';

@Entity({ name: 'cashier_stock_movements' })
export class CashierStockMovement extends BaseEntity {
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

  @Column({ type: 'enum', enum: CashierStockMovementType })
  type: CashierStockMovementType;

  // Toujours positive : le signe vient du type.
  @Column({ type: 'decimal', precision: 12, scale: 3, transformer: decimalTransformer })
  quantity: number;

  // Pour une VENTE : la vente qui a fait sortir la quantité.
  @Column({ name: 'sale_id', type: 'uuid', nullable: true })
  saleId?: string | null;

  @Column({ type: 'varchar', nullable: true })
  reason?: string | null;

  // COMMANDE / ANNULATION : la table concernée, jusqu'à ce que le paiement ou
  // « Vider » solde la réservation (settledAt).
  @Column({ name: 'table_id', type: 'uuid', nullable: true })
  tableId?: string | null;

  @Column({ name: 'settled_at', type: 'timestamp', nullable: true })
  settledAt?: Date | null;

  // Qui a attribué / repris (null pour une vente).
  @Column({ name: 'created_by_user_id', type: 'uuid', nullable: true })
  createdByUserId?: string | null;
}
