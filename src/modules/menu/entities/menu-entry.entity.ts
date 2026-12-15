import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { BaseEntity } from '../../../shared/entities/base.entity';
import { Restaurant } from '../../restaurants/entities/restaurant.entity';
import { Menu } from './menu.entity';
import { MenuItem } from './menu-item.entity';

/**
 * A dish as sold in one menu: its price and availability there. A dish with
 * no entry in a menu simply isn't offered in it (how room-exclusive dishes
 * work); isAvailable is a temporary "out of stock" within that menu.
 * Removing a dish from a menu hard-deletes its entry — these are config
 * rows, and past prices are already snapshotted on orders/sales.
 */
@Entity({ name: 'menu_entries' })
@Index('UQ_menu_entries_menu_item', ['menuId', 'menuItemId'], { unique: true })
export class MenuEntry extends BaseEntity {
  @Column({ name: 'restaurant_id', type: 'uuid' })
  restaurantId: string;

  @ManyToOne(() => Restaurant, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'restaurant_id' })
  restaurant: Restaurant;

  @Column({ name: 'menu_id', type: 'uuid' })
  menuId: string;

  @ManyToOne(() => Menu, (menu) => menu.entries, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'menu_id' })
  menu: Menu;

  @Column({ name: 'menu_item_id', type: 'uuid' })
  menuItemId: string;

  @ManyToOne(() => MenuItem, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'menu_item_id' })
  menuItem: MenuItem;

  @Column({ type: 'int' })
  price: number;

  @Column({ name: 'is_available', default: true })
  isAvailable: boolean;

  @Column({ type: 'int', default: 0 })
  order: number;
}
