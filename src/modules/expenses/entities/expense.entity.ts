import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { BaseEntity } from '../../../shared/entities/base.entity';
import { Restaurant } from '../../restaurants/entities/restaurant.entity';
import { User } from '../../users/users.entity';

/**
 * Money taken out of the till by a cashier (amount + reason), so the owner
 * can reconcile the cash drawer: net = revenue − expenses. clientId is
 * generated on the mobile app and is the idempotency key, same as sales —
 * the offline queue may resend the same expense, and the soft-delete-aware
 * unique index below guarantees it is never recorded twice.
 */
@Entity({ name: 'expenses' })
@Index(['restaurantId', 'clientId'], { unique: true, where: '"deletedAt" IS NULL' })
export class Expense extends BaseEntity {
  @Column({ name: 'restaurant_id', type: 'uuid' })
  restaurantId: string;

  @ManyToOne(() => Restaurant, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'restaurant_id' })
  restaurant: Restaurant;

  @Column({ name: 'client_id' })
  clientId: string;

  @Column({ name: 'cashier_id', type: 'uuid', nullable: true })
  cashierId?: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'cashier_id' })
  cashier?: User | null;

  // FCFA, always > 0.
  @Column({ type: 'int' })
  amount: number;

  @Column({ type: 'varchar', length: 255 })
  reason: string;

  @Column({ name: 'spent_at', type: 'timestamp' })
  spentAt: Date;
}
