import { Column, Entity, Index, JoinColumn, ManyToOne, OneToMany } from 'typeorm';
import { BaseEntity } from '../../../shared/entities/base.entity';
import { Restaurant } from '../../restaurants/entities/restaurant.entity';
import { MenuEntry } from './menu-entry.entity';

/**
 * A named menu ("Standard", "VIP"...) — the price list a room (Emplacement)
 * sells from. The dish catalog itself (MenuCategory/MenuItem) stays shared
 * per restaurant; what varies per menu lives in MenuEntry. Exactly one menu
 * per restaurant is the default, used by tables with no room and rooms with
 * no menu (enforced by UQ_menus_restaurant_default).
 */
@Entity({ name: 'menus' })
@Index('UQ_menus_restaurant_name', ['restaurantId', 'name'], {
  unique: true,
  where: '"deletedAt" IS NULL',
})
@Index('UQ_menus_restaurant_default', ['restaurantId'], {
  unique: true,
  where: '"is_default" = true AND "deletedAt" IS NULL',
})
export class Menu extends BaseEntity {
  @Column()
  name: string;

  @Column({ name: 'restaurant_id', type: 'uuid' })
  restaurantId: string;

  @ManyToOne(() => Restaurant, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'restaurant_id' })
  restaurant: Restaurant;

  @Column({ name: 'is_default', default: false })
  isDefault: boolean;

  @Column({ type: 'int', default: 0 })
  order: number;

  @OneToMany(() => MenuEntry, (entry) => entry.menu)
  entries?: MenuEntry[];
}
