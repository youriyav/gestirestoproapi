import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { isUUID } from 'class-validator';
import { Menu } from './entities/menu.entity';
import { MenuEntry } from './entities/menu-entry.entity';
import { MenuCategoryLink } from './entities/menu-category-link.entity';
import { MenuItem } from './entities/menu-item.entity';
import { MenuCategory } from './entities/menu-category.entity';
import { Emplacement } from '../emplacements/entities/emplacement.entity';
import { CreateMenuDto } from './dto/create-menu.dto';
import { UpdateMenuDto } from './dto/update-menu.dto';
import { MenuEntryInputDto } from './dto/upsert-menu-entries.dto';
import { TenantScopedBaseService } from '@shared/services/tenant-scoped-base.service';
import { TenantContextService } from '@shared/tenant-context/tenant-context.service';

export const DEFAULT_MENU_NAME = 'Menu principal';

/** A dish as sold in one menu: catalog fields + that menu's price/availability. */
export interface ResolvedMenuItem {
  id: string;
  name: string;
  categoryId: string;
  unit: string | null;
  description: string | null;
  imageUrl: string | null;
  stockItemId: string | null;
  // Effective department: the dish's own, else its category's.
  departmentId: string | null;
  price: number;
  isAvailable: boolean;
  order: number;
}

export interface ResolvedMenuCategory {
  id: string;
  name: string;
  slug: string;
  icon: string | null;
  order: number;
  departmentId: string | null;
  items: ResolvedMenuItem[];
}

/** A whole menu, ready to display: categories (in order), each with the dishes of this menu. */
export interface ResolvedMenu {
  menu: Pick<Menu, 'id' | 'name' | 'isDefault'>;
  categories: ResolvedMenuCategory[];
}

/**
 * A dish's price as seen from the catalog (dish API): its price in the
 * default menu. A dish absent from the default menu shows its price in
 * another menu and is unavailable.
 */
export interface CatalogPrice {
  price: number;
  isAvailable: boolean;
}

/** One menu a dish is sold in, at one price. */
export interface MenuPlacement {
  menuId: string;
  price: number;
  isAvailable?: boolean;
}

/** What a table needs to resolve its menu: the room it sits in, if any. */
export interface TableMenuSource {
  emplacementId?: string | null;
  emplacement?: Pick<Emplacement, 'menuId'> | null;
}

/** A dish as needed to place it in a menu (its category gets linked to that menu too). */
export type PlaceableItem = Pick<MenuItem, 'id' | 'categoryId' | 'order'>;

/**
 * Named menus (per-room price lists), each with its own categories
 * (MenuCategoryLink) and dishes (MenuEntry). Entries are the only home of a
 * dish's price and availability — MenuItem holds catalog fields only, shared
 * by every menu the dish is in.
 *
 * Invariant: a dish in a menu has its category linked to that menu — every
 * write that puts a dish in a menu links its category (ensureCategoryLinks).
 */
@Injectable()
export class MenusService extends TenantScopedBaseService<Menu> {
  constructor(
    @InjectRepository(Menu)
    private readonly menuRepository: Repository<Menu>,
    @InjectRepository(MenuEntry)
    private readonly entryRepository: Repository<MenuEntry>,
    @InjectRepository(MenuItem)
    private readonly itemRepository: Repository<MenuItem>,
    @InjectRepository(Emplacement)
    private readonly emplacementRepository: Repository<Emplacement>,
    @InjectRepository(MenuCategory)
    private readonly categoryRepository: Repository<MenuCategory>,
    @InjectRepository(MenuCategoryLink)
    private readonly linkRepository: Repository<MenuCategoryLink>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    tenantContext: TenantContextService,
  ) {
    super(menuRepository, tenantContext);
  }

  // ----- Menus -----

  async findAll(): Promise<Menu[]> {
    await this.getOrCreateDefault();
    return this.findAllScoped(undefined, { order: { order: 'ASC', name: 'ASC' } });
  }

  async findOne(id: string): Promise<Menu> {
    return this.findOneScopedOrFail(id);
  }

  /**
   * A new menu starts empty, or as a copy (categories, dishes, prices) of
   * `copyFromMenuId` — created and filled in one transaction.
   */
  async create(dto: CreateMenuDto): Promise<Menu> {
    await this.assertNameAvailable(dto.name);
    // Ensure a default exists first, so a non-default menu is never the only one.
    await this.getOrCreateDefault();

    const { isDefault, copyFromMenuId, ...data } = dto;
    if (copyFromMenuId) {
      await this.findOneScopedOrFail(copyFromMenuId);
    }
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();

    const menu = await this.dataSource.transaction(async (manager) => {
      const menus = manager.getRepository(Menu);
      const created = await menus.save(menus.create({ ...data, isDefault: false, restaurantId }));
      if (!copyFromMenuId) return created;

      const links = manager.getRepository(MenuCategoryLink);
      const sourceLinks = await links.find({ where: { menuId: copyFromMenuId, restaurantId } });
      if (sourceLinks.length > 0) {
        await links.save(
          sourceLinks.map((link) =>
            links.create({
              restaurantId,
              menuId: created.id,
              categoryId: link.categoryId,
              order: link.order,
            }),
          ),
        );
      }

      const entries = manager.getRepository(MenuEntry);
      const sourceEntries = await entries.find({ where: { menuId: copyFromMenuId, restaurantId } });
      if (sourceEntries.length > 0) {
        await entries.save(
          sourceEntries.map((entry) =>
            entries.create({
              restaurantId,
              menuId: created.id,
              menuItemId: entry.menuItemId,
              price: entry.price,
              isAvailable: entry.isAvailable,
              order: entry.order,
            }),
          ),
        );
      }
      return created;
    });

    if (isDefault) {
      await this.makeDefault(menu.id);
    }
    return this.findOneScopedOrFail(menu.id);
  }

  async update(id: string, dto: UpdateMenuDto): Promise<Menu> {
    const menu = await this.findOneScopedOrFail(id);

    if (dto.name && dto.name !== menu.name) {
      await this.assertNameAvailable(dto.name);
    }
    if (dto.isDefault === false && menu.isDefault) {
      throw new BadRequestException(
        'Ce menu est le menu par défaut : définissez un autre menu par défaut à la place.',
      );
    }

    const { isDefault, ...data } = dto;
    if (Object.keys(data).length > 0) {
      await this.updateScoped(id, data);
    }
    if (isDefault && !menu.isDefault) {
      await this.makeDefault(id);
    }
    return this.findOneScopedOrFail(id);
  }

  /** Rooms using the deleted menu fall back to the default menu. */
  async remove(id: string): Promise<void> {
    const menu = await this.findOneScopedOrFail(id);
    if (menu.isDefault) {
      throw new BadRequestException('Le menu par défaut ne peut pas être supprimé.');
    }

    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();
    await this.dataSource.transaction(async (manager) => {
      await manager
        .getRepository(Emplacement)
        .update({ menuId: id, restaurantId }, { menuId: null });
      await manager.getRepository(MenuEntry).delete({ menuId: id, restaurantId });
      await manager.getRepository(MenuCategoryLink).delete({ menuId: id, restaurantId });
      await manager.getRepository(Menu).softDelete({ id, restaurantId });
    });
  }

  /**
   * The restaurant's default menu, created (empty) on first use — dishes are
   * placed in menus explicitly when they're created.
   */
  async getOrCreateDefault(): Promise<Menu> {
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();
    const existing = await this.menuRepository.findOne({
      where: { restaurantId, isDefault: true },
    });
    if (existing) return existing;

    return this.saveScoped({ name: DEFAULT_MENU_NAME, isDefault: true, order: 0 });
  }

  // ----- Entries -----

  async findEntries(menuId: string): Promise<MenuEntry[]> {
    await this.findOneScopedOrFail(menuId);
    return this.entryRepository.find({
      where: { menuId, restaurantId: this.tenantContext.getRestaurantIdOrThrow() },
      relations: ['menuItem', 'menuItem.category'],
      order: { order: 'ASC' },
    });
  }

  async upsertEntries(menuId: string, inputs: MenuEntryInputDto[]): Promise<MenuEntry[]> {
    await this.findOneScopedOrFail(menuId);
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();

    const menuItemIds = [...new Set(inputs.map((input) => input.menuItemId))];
    if (menuItemIds.length !== inputs.length) {
      throw new BadRequestException('Un même article apparaît plusieurs fois dans la requête.');
    }
    // Scoped lookup: a dish from another restaurant (guessed UUID) is "not found".
    const items = await this.itemRepository.find({ where: { id: In(menuItemIds), restaurantId } });
    if (items.length !== menuItemIds.length) {
      throw new NotFoundException('Un ou plusieurs articles sont introuvables dans ce restaurant.');
    }

    const existing = await this.entryRepository.find({
      where: { menuId, restaurantId, menuItemId: In(menuItemIds) },
    });
    const byItem = new Map(existing.map((entry) => [entry.menuItemId, entry]));

    const toSave = inputs.map((input) => {
      const entry =
        byItem.get(input.menuItemId) ??
        this.entryRepository.create({ restaurantId, menuId, menuItemId: input.menuItemId });
      entry.price = input.price;
      entry.isAvailable = input.isAvailable ?? entry.isAvailable ?? true;
      entry.order = input.order ?? entry.order ?? 0;
      return entry;
    });

    const saved = await this.entryRepository.save(toSave);
    await this.ensureCategoryLinks(items.map((item) => ({ menuId, categoryId: item.categoryId })));
    return saved;
  }

  async removeEntry(menuId: string, menuItemId: string): Promise<void> {
    await this.findOneScopedOrFail(menuId);
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();

    const result = await this.entryRepository.delete({ menuId, menuItemId, restaurantId });
    if (!result.affected) {
      throw new NotFoundException("Cet article n'est pas dans ce menu.");
    }
  }

  // ----- Categories of a menu -----

  /** PUT /menus/:id/categories — shows these (existing) categories in this menu. */
  async linkCategories(menuId: string, categoryIds: string[]): Promise<ResolvedMenu> {
    await this.findOneScopedOrFail(menuId);
    const unique = [...new Set(categoryIds)];
    // Scoped count: another restaurant's category (guessed UUID) is "not found".
    const found = await this.categoryRepository.count({
      where: { id: In(unique), restaurantId: this.tenantContext.getRestaurantIdOrThrow() },
    });
    if (found !== unique.length) {
      throw new NotFoundException(
        'Une ou plusieurs catégories sont introuvables dans ce restaurant.',
      );
    }
    await this.ensureCategoryLinks(unique.map((categoryId) => ({ menuId, categoryId })));
    return this.getResolved(menuId);
  }

  /**
   * DELETE /menus/:id/categories/:categoryId — hides a category from this
   * menu, together with its dishes there (they stay in the other menus).
   */
  async unlinkCategory(menuId: string, categoryId: string): Promise<void> {
    await this.findOneScopedOrFail(menuId);
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();

    const link = await this.linkRepository.findOne({ where: { menuId, categoryId, restaurantId } });
    if (!link) {
      throw new NotFoundException("Cette catégorie n'est pas dans ce menu.");
    }
    const items = await this.itemRepository.find({
      where: { categoryId, restaurantId },
      withDeleted: true,
    });

    await this.dataSource.transaction(async (manager) => {
      if (items.length > 0) {
        await manager.getRepository(MenuEntry).delete({
          menuId,
          restaurantId,
          menuItemId: In(items.map((item) => item.id)),
        });
      }
      await manager.getRepository(MenuCategoryLink).delete({ id: link.id, restaurantId });
    });
  }

  /**
   * Target menus of a new category: `menuIds` (checked to be this
   * restaurant's), or every menu when omitted. Call before creating it.
   */
  async resolveTargetMenuIds(menuIds?: string[]): Promise<string[]> {
    if (menuIds) {
      await this.assertMenusExist(menuIds);
      return menuIds;
    }
    return (await this.findAll()).map((menu) => menu.id);
  }

  async linkCategoryToMenus(categoryId: string, menuIds: string[]): Promise<void> {
    await this.ensureCategoryLinks(menuIds.map((menuId) => ({ menuId, categoryId })));
  }

  /** A dish moved to another category: that category joins every menu the dish is in. */
  async linkCategoryWhereItemIs(menuItemId: string, categoryId: string): Promise<void> {
    const entries = await this.entryRepository.find({
      where: { menuItemId, restaurantId: this.tenantContext.getRestaurantIdOrThrow() },
    });
    await this.ensureCategoryLinks(entries.map((entry) => ({ menuId: entry.menuId, categoryId })));
  }

  /** A (soft-)deleted category leaves every menu. */
  async removeCategoryLinks(categoryId: string): Promise<void> {
    await this.linkRepository.delete({
      categoryId,
      restaurantId: this.tenantContext.getRestaurantIdOrThrow(),
    });
  }

  /** Links each (menu, category) pair that isn't already, after the category's catalog order. */
  private async ensureCategoryLinks(
    pairs: { menuId: string; categoryId: string }[],
  ): Promise<void> {
    if (pairs.length === 0) return;
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();
    const menuIds = [...new Set(pairs.map((pair) => pair.menuId))];
    const categoryIds = [...new Set(pairs.map((pair) => pair.categoryId))];

    const [existing, categories] = await Promise.all([
      this.linkRepository.find({ where: { restaurantId, menuId: In(menuIds) } }),
      this.categoryRepository.find({ where: { restaurantId, id: In(categoryIds) } }),
    ]);
    const linked = new Set(existing.map((link) => `${link.menuId}:${link.categoryId}`));
    const orderOf = new Map(categories.map((category) => [category.id, category.order]));

    const missing = new Map<string, MenuCategoryLink>();
    for (const { menuId, categoryId } of pairs) {
      const key = `${menuId}:${categoryId}`;
      if (linked.has(key) || missing.has(key)) continue;
      missing.set(
        key,
        this.linkRepository.create({
          restaurantId,
          menuId,
          categoryId,
          order: orderOf.get(categoryId) ?? 0,
        }),
      );
    }
    if (missing.size > 0) {
      await this.linkRepository.save([...missing.values()]);
    }
  }

  // ----- Dishes seen from the catalog (MenuItemsService) -----

  /** 404 if any of these isn't one of this restaurant's menus — call it before creating the dish. */
  async assertMenusExist(menuIds: string[]): Promise<void> {
    const unique = [...new Set(menuIds)];
    if (unique.length !== menuIds.length) {
      throw new BadRequestException('Un même menu apparaît plusieurs fois dans la requête.');
    }
    if (unique.length === 0) return;
    const found = await this.menuRepository.count({
      where: { id: In(unique), restaurantId: this.tenantContext.getRestaurantIdOrThrow() },
    });
    if (found !== unique.length) {
      throw new NotFoundException('Un ou plusieurs menus sont introuvables dans ce restaurant.');
    }
  }

  /**
   * Puts a just-created dish in the given menus (checked beforehand with
   * assertMenusExist), and its category in them.
   */
  async placeNewItem(item: PlaceableItem, placements: MenuPlacement[]): Promise<void> {
    if (placements.length === 0) return;
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();
    await this.entryRepository.save(
      placements.map((placement) =>
        this.entryRepository.create({
          restaurantId,
          menuId: placement.menuId,
          menuItemId: item.id,
          price: placement.price,
          isAvailable: placement.isAvailable ?? true,
          order: item.order ?? 0,
        }),
      ),
    );
    await this.ensureCategoryLinks(
      placements.map((placement) => ({ menuId: placement.menuId, categoryId: item.categoryId })),
    );
  }

  /**
   * Deprecated dish-API shortcut (older apps send price/isAvailable on the
   * dish): applies them to the dish's entry in the default menu, adding the
   * dish there when a price is given.
   */
  async setDefaultMenuValues(
    item: PlaceableItem,
    values: { price?: number; isAvailable?: boolean },
  ): Promise<void> {
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();
    const defaultMenu = await this.getOrCreateDefault();
    const entry = await this.entryRepository.findOne({
      where: { menuId: defaultMenu.id, menuItemId: item.id, restaurantId },
    });

    if (!entry) {
      if (values.price === undefined) {
        throw new BadRequestException(
          "Cet article n'est pas dans le menu par défaut : indiquez son prix pour l'y ajouter.",
        );
      }
      await this.placeNewItem(item, [
        { menuId: defaultMenu.id, price: values.price, isAvailable: values.isAvailable },
      ]);
      return;
    }

    if (values.price !== undefined) entry.price = values.price;
    if (values.isAvailable !== undefined) entry.isAvailable = values.isAvailable;
    await this.entryRepository.save(entry);
  }

  /**
   * Catalog price of each dish (see CatalogPrice), exposed read-only by the
   * dish API for apps that still read `price` / `isAvailable` there. Dishes
   * in no menu are absent from the map.
   */
  async findCatalogPrices(menuItemIds?: string[]): Promise<Map<string, CatalogPrice>> {
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();
    const defaultMenuId = (await this.getOrCreateDefault()).id;
    const entries = await this.entryRepository.find({
      where: { restaurantId, ...(menuItemIds ? { menuItemId: In(menuItemIds) } : {}) },
      relations: ['menu'],
    });

    // Default menu first, then the other menus in display order.
    const rank = (entry: MenuEntry) => (entry.menuId === defaultMenuId ? -1 : entry.menu.order);
    const ranked = entries
      .filter((entry) => entry.menu && !entry.menu.deletedAt)
      .sort((a, b) => rank(a) - rank(b));

    const prices = new Map<string, CatalogPrice>();
    for (const entry of ranked) {
      if (prices.has(entry.menuItemId)) continue;
      prices.set(entry.menuItemId, {
        price: entry.price,
        isAvailable: entry.menuId === defaultMenuId && entry.isAvailable,
      });
    }
    return prices;
  }

  // ----- Resolved (display-ready) menus -----

  /**
   * GET /menus/:id/resolved — the categories of this menu, each with the
   * dishes of this menu at this menu's price (unavailable ones included, so
   * staff can see them; filter on isAvailable to sell). A category of this
   * menu with no dish yet is kept, with an empty `items`.
   */
  async getResolved(menuId: string): Promise<ResolvedMenu> {
    const menu = await this.findOneScopedOrFail(menuId);
    const items = await this.findResolvedItems(menu.id);
    const categories = await this.findMenuCategories(menu.id, items);
    return {
      menu: { id: menu.id, name: menu.name, isDefault: menu.isDefault },
      categories: categories.map((category) => ({
        ...category,
        items: items.filter((item) => item.categoryId === category.id),
      })),
    };
  }

  /**
   * Public QR-code menu (tenant already resolved from the slug). `salle` is a
   * room id: its menu is shown, or the default menu if the room has none.
   * An unknown, malformed or other restaurant's room id silently falls back
   * to the default menu too — never an error that would reveal anything.
   * Only available dishes are returned, and only categories that have some.
   */
  async findPublicMenu(params: {
    salle?: string;
    category?: string;
    search?: string;
  }): Promise<{ categories: Omit<ResolvedMenuCategory, 'items'>[]; items: ResolvedMenuItem[] }> {
    const menuId = await this.resolvePublicMenuId(params.salle);
    const allItems = await this.findResolvedItems(menuId);
    const categories = await this.findMenuCategories(menuId, allItems);

    const available = allItems.filter((item) => item.isAvailable);
    const shownCategories = categories.filter((category) =>
      available.some((item) => item.categoryId === category.id),
    );

    const categoryId = params.category
      ? (categories.find((category) => category.slug === params.category)?.id ?? null)
      : undefined;
    const needle = params.search?.toLowerCase();
    const items = available.filter(
      (item) =>
        (categoryId === undefined || item.categoryId === categoryId) &&
        (!needle || item.name.toLowerCase().includes(needle)),
    );

    return { categories: shownCategories, items };
  }

  private async resolvePublicMenuId(salle?: string): Promise<string> {
    if (salle && isUUID(salle)) {
      const room = await this.emplacementRepository.findOne({
        where: { id: salle, restaurantId: this.tenantContext.getRestaurantIdOrThrow() },
      });
      if (room?.menuId) return room.menuId;
    }
    return (await this.getOrCreateDefault()).id;
  }

  /**
   * The categories of one menu, in catalog order (the admin reorders
   * categories through MenuCategory.order): those linked to it, plus — as a
   * safety net if the invariant was ever broken — those of its dishes.
   */
  private async findMenuCategories(
    menuId: string,
    items: ResolvedMenuItem[],
  ): Promise<Omit<ResolvedMenuCategory, 'items'>[]> {
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();
    const links = await this.linkRepository.find({ where: { menuId, restaurantId } });
    const ids = [
      ...new Set([
        ...links.map((link) => link.categoryId),
        ...items.map((item) => item.categoryId),
      ]),
    ];
    if (ids.length === 0) return [];

    const categories = await this.categoryRepository.find({
      where: { restaurantId, id: In(ids) },
    });
    return categories
      .sort((a, b) => a.order - b.order)
      .map((category) => ({
        id: category.id,
        name: category.name,
        slug: category.slug,
        icon: category.icon ?? null,
        order: category.order,
        departmentId: category.departmentId ?? null,
      }));
  }

  /** The dishes of one menu, in display order (entry order, then catalog order). */
  private async findResolvedItems(menuId: string): Promise<ResolvedMenuItem[]> {
    const entries = await this.entryRepository.find({
      where: { menuId, restaurantId: this.tenantContext.getRestaurantIdOrThrow() },
      relations: ['menuItem', 'menuItem.category'],
    });

    return entries
      .filter((entry) => entry.menuItem && !entry.menuItem.deletedAt)
      .sort((a, b) => a.order - b.order || a.menuItem.order - b.menuItem.order)
      .map((entry) => ({
        id: entry.menuItem.id,
        name: entry.menuItem.name,
        categoryId: entry.menuItem.categoryId,
        unit: entry.menuItem.unit ?? null,
        description: entry.menuItem.description ?? null,
        imageUrl: entry.menuItem.imageUrl ?? null,
        stockItemId: entry.menuItem.stockItemId ?? null,
        departmentId: entry.menuItem.departmentId ?? entry.menuItem.category?.departmentId ?? null,
        price: entry.price,
        isAvailable: entry.isAvailable,
        order: entry.order,
      }));
  }

  // ----- Resolution -----

  /** A table sells from its room's menu, or from the default menu (no room / room without menu). */
  async resolveMenuIdForTable(table: TableMenuSource): Promise<string> {
    const roomMenuId = await this.roomMenuId(table);
    return roomMenuId ?? (await this.getOrCreateDefault()).id;
  }

  /** Same as resolveMenuIdForTable, for many tables with a single default-menu lookup. */
  async resolveMenuIdsForTables<T extends TableMenuSource & { id: string }>(
    tables: T[],
  ): Promise<Map<string, string>> {
    const defaultMenuId = (await this.getOrCreateDefault()).id;
    const result = new Map<string, string>();
    for (const table of tables) {
      result.set(table.id, table.emplacement?.menuId ?? defaultMenuId);
    }
    return result;
  }

  async findEntry(menuId: string, menuItemId: string): Promise<MenuEntry | null> {
    return this.entryRepository.findOne({
      where: { menuId, menuItemId, restaurantId: this.tenantContext.getRestaurantIdOrThrow() },
    });
  }

  // ----- Helpers -----

  private async roomMenuId(table: TableMenuSource): Promise<string | null> {
    if (table.emplacement !== undefined) {
      return table.emplacement?.menuId ?? null;
    }
    if (!table.emplacementId) return null;

    const room = await this.emplacementRepository.findOne({
      where: { id: table.emplacementId, restaurantId: this.tenantContext.getRestaurantIdOrThrow() },
    });
    return room?.menuId ?? null;
  }

  private async makeDefault(id: string): Promise<void> {
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();
    // Two steps in one transaction: UQ_menus_restaurant_default allows only
    // one default at a time, so the old one must be cleared first.
    await this.dataSource.transaction(async (manager) => {
      const menus = manager.getRepository(Menu);
      await menus.update({ restaurantId, isDefault: true }, { isDefault: false });
      await menus.update({ id, restaurantId }, { isDefault: true });
    });
  }

  private async assertNameAvailable(name: string): Promise<void> {
    const clash = await this.menuRepository.findOne({
      where: { name, restaurantId: this.tenantContext.getRestaurantIdOrThrow() },
    });
    if (clash) {
      throw new ConflictException(`Un menu nommé « ${name} » existe déjà.`);
    }
  }
}
