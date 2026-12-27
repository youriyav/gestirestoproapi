import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { BaseEntity } from '../../../shared/entities/base.entity';
import { Restaurant } from '../../restaurants/entities/restaurant.entity';
import type { PermissionGrid } from '../../../shared/permissions/permissions';

/** Permission grid of one role in one restaurant (only SUPERVISOR today). */
@Entity({ name: 'role_permissions' })
@Index('UQ_role_permissions_restaurant_role', ['restaurantId', 'role'], { unique: true })
export class RolePermission extends BaseEntity {
  @Column({ name: 'restaurant_id', type: 'uuid' })
  restaurantId: string;

  @ManyToOne(() => Restaurant, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'restaurant_id', foreignKeyConstraintName: 'FK_role_permissions_restaurant' })
  restaurant?: Restaurant;

  @Column({ type: 'varchar', length: 30 })
  role: string;

  @Column({ type: 'jsonb', default: {} })
  permissions: PermissionGrid;
}
