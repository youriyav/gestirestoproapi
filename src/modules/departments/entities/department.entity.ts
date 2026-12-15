import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { BaseEntity } from '../../../shared/entities/base.entity';
import { Restaurant } from '../../restaurants/entities/restaurant.entity';

/**
 * A preparation/revenue station of a restaurant (Cuisine, Bar, …). Menu
 * categories — and, as an exception, single dishes — point to one, so the
 * owner gets revenue per department, and departments with `printsTicket`
 * get a preparation ticket printed at the till when items are added.
 * "Cuisine" (prints) and "Bar" are created with every restaurant.
 */
@Entity({ name: 'departments' })
@Index(['restaurantId', 'name'], { unique: true, where: '"deletedAt" IS NULL' })
export class Department extends BaseEntity {
  @Column({ name: 'restaurant_id', type: 'uuid' })
  restaurantId: string;

  @ManyToOne(() => Restaurant, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'restaurant_id' })
  restaurant: Restaurant;

  @Column({ type: 'varchar', length: 50 })
  name: string;

  @Column({ name: 'prints_ticket', type: 'boolean', default: false })
  printsTicket: boolean;

  @Column({ type: 'int', default: 0 })
  order: number;
}
