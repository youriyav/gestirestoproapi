import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { BaseEntity } from '../../../shared/entities/base.entity';
import { Restaurant } from '../../restaurants/entities/restaurant.entity';
import { Menu } from './menu.entity';
import { MenuCategory } from './menu-category.entity';

/**
 * A category shown in one menu. Each menu only has the categories linked to
 * it (a category can be in several menus). Invariant kept by MenusService: a
 * dish in a menu always has its category linked to that menu. Hard-deleted
 * config rows, like MenuEntry.
 */
@Entity({ name: 'menu_category_links' })
@Index('UQ_menu_category_links_menu_category', ['menuId', 'categoryId'], { unique: true })
export class MenuCategoryLink extends BaseEntity {
  @Column({ name: 'restaurant_id', type: 'uuid' })
  restaurantId: string;

  @ManyToOne(() => Restaurant, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'restaurant_id' })
  restaurant: Restaurant;

  @Column({ name: 'menu_id', type: 'uuid' })
  menuId: string;

  @ManyToOne(() => Menu, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'menu_id' })
  menu: Menu;

  @Column({ name: 'category_id', type: 'uuid' })
  categoryId: string;

  @ManyToOne(() => MenuCategory, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'category_id' })
  category: MenuCategory;

  @Column({ type: 'int', default: 0 })
  order: number;
}
