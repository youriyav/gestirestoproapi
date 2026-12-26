import { Column, Entity, JoinColumn, ManyToOne } from 'typeorm';
import { BaseEntity } from '../../../shared/entities/base.entity';
import { Restaurant } from '../../restaurants/entities/restaurant.entity';
import { User } from '../../users/users.entity';
import { StockItem } from './stock-item.entity';
import { StockMovementType } from '../../../shared/enums/stock-movement-type';
import { decimalTransformer } from '../../../shared/utils/decimal.transformer';

@Entity({ name: 'stock_movements' })
export class StockMovement extends BaseEntity {
  @Column({ name: 'restaurant_id', type: 'uuid' })
  restaurantId: string;

  @ManyToOne(() => Restaurant, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'restaurant_id' })
  restaurant: Restaurant;

  @Column({ name: 'stock_item_id', type: 'uuid' })
  stockItemId: string;

  @ManyToOne(() => StockItem, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'stock_item_id' })
  stockItem: StockItem;

  @Column({ type: 'enum', enum: StockMovementType })
  type: StockMovementType;

  // Always positive — the sign is implied by `type` (see StockMovementType).
  @Column({ type: 'decimal', precision: 14, scale: 6, transformer: decimalTransformer })
  quantity: number;

  @Column({ type: 'varchar', nullable: true })
  reason?: string | null;

  // A real, FK-constrained "who did this" field — deliberately not reusing
  // BaseEntity's generic createdBy (uuid, no FK, unused elsewhere).
  @Column({ name: 'created_by_user_id', type: 'uuid', nullable: true })
  createdByUserId?: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'created_by_user_id' })
  createdByUser?: User | null;

  // Consommation d'une recette (null pour les autres mouvements) : le plat, la
  // table et le nombre de portions. `settledAt` : la table a été payée ou vidée.
  @Column({ name: 'menu_item_id', type: 'uuid', nullable: true })
  menuItemId?: string | null;

  @Column({ name: 'table_id', type: 'uuid', nullable: true })
  tableId?: string | null;

  @Column({ type: 'int', nullable: true })
  portions?: number | null;

  @Column({ name: 'settled_at', type: 'timestamp', nullable: true })
  settledAt?: Date | null;
}
