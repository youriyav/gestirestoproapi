import { Test, TestingModule } from '@nestjs/testing';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { In, Repository } from 'typeorm';
import { MenusService, DEFAULT_MENU_NAME } from './menus.service';
import { Menu } from './entities/menu.entity';
import { MenuEntry } from './entities/menu-entry.entity';
import { MenuItem } from './entities/menu-item.entity';
import { Emplacement } from '../emplacements/entities/emplacement.entity';
import { MenuCategory } from './entities/menu-category.entity';
import { MenuCategoryLink } from './entities/menu-category-link.entity';
import { TenantContextService } from '@shared/tenant-context/tenant-context.service';

type MockRepository<T = any> = Partial<Record<keyof Repository<T>, jest.Mock>>;

const createMockRepository = <T = any>(name: string): MockRepository<T> => ({
  find: jest.fn().mockResolvedValue([]),
  findOne: jest.fn(),
  create: jest.fn((data: unknown) => data),
  save: jest.fn((entity: unknown) =>
    Promise.resolve(Array.isArray(entity) ? entity : { id: 'new-id', ...(entity as object) }),
  ),
  update: jest.fn(),
  delete: jest.fn(),
  softDelete: jest.fn(),
  count: jest.fn(),
  metadata: { name } as never,
});

const RESTAURANT_A = 'restaurant-a';
const DEFAULT_MENU = {
  id: 'menu-default',
  restaurantId: RESTAURANT_A,
  isDefault: true,
  name: DEFAULT_MENU_NAME,
};
const VIP_MENU = { id: 'menu-vip', restaurantId: RESTAURANT_A, isDefault: false, name: 'VIP' };

describe('MenusService', () => {
  let service: MenusService;
  let menuRepository: MockRepository<Menu>;
  let entryRepository: MockRepository<MenuEntry>;
  let itemRepository: MockRepository<MenuItem>;
  let emplacementRepository: MockRepository<Emplacement>;
  let categoryRepository: MockRepository<MenuCategory>;
  let linkRepository: MockRepository<MenuCategoryLink>;
  let txRepos: Map<unknown, MockRepository>;

  beforeEach(async () => {
    menuRepository = createMockRepository('Menu');
    entryRepository = createMockRepository('MenuEntry');
    itemRepository = createMockRepository('MenuItem');
    emplacementRepository = createMockRepository('Emplacement');
    categoryRepository = createMockRepository('MenuCategory');
    linkRepository = createMockRepository('MenuCategoryLink');

    txRepos = new Map<unknown, MockRepository>([
      [Menu, createMockRepository('Menu')],
      [MenuEntry, createMockRepository('MenuEntry')],
      [MenuCategoryLink, createMockRepository('MenuCategoryLink')],
      [MenuItem, createMockRepository('MenuItem')],
      [Emplacement, createMockRepository('Emplacement')],
    ]);
    const manager = { getRepository: jest.fn((entity: unknown) => txRepos.get(entity)) };
    const dataSource = {
      transaction: jest.fn((work: (m: typeof manager) => unknown) => work(manager)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MenusService,
        { provide: getRepositoryToken(Menu), useValue: menuRepository },
        { provide: getRepositoryToken(MenuEntry), useValue: entryRepository },
        { provide: getRepositoryToken(MenuItem), useValue: itemRepository },
        { provide: getRepositoryToken(Emplacement), useValue: emplacementRepository },
        { provide: getRepositoryToken(MenuCategory), useValue: categoryRepository },
        { provide: getRepositoryToken(MenuCategoryLink), useValue: linkRepository },
        { provide: getDataSourceToken(), useValue: dataSource },
        {
          provide: TenantContextService,
          useValue: { getRestaurantIdOrThrow: jest.fn().mockReturnValue(RESTAURANT_A) },
        },
      ],
    }).compile();

    service = module.get(MenusService);
  });

  describe('getOrCreateDefault', () => {
    it('returns the existing default menu', async () => {
      menuRepository.findOne!.mockResolvedValue(DEFAULT_MENU);

      await expect(service.getOrCreateDefault()).resolves.toBe(DEFAULT_MENU);
      expect(menuRepository.save).not.toHaveBeenCalled();
    });

    it('creates it, empty, on first use', async () => {
      menuRepository.findOne!.mockResolvedValue(null);

      const menu = await service.getOrCreateDefault();

      expect(menu).toMatchObject({
        name: DEFAULT_MENU_NAME,
        isDefault: true,
        restaurantId: RESTAURANT_A,
      });
      expect(entryRepository.save).not.toHaveBeenCalled();
    });
  });

  describe('menu resolution', () => {
    it("uses the room's menu", async () => {
      await expect(
        service.resolveMenuIdForTable({ emplacement: { menuId: 'menu-vip' } }),
      ).resolves.toBe('menu-vip');
      expect(menuRepository.findOne).not.toHaveBeenCalled();
    });

    it('falls back to the default menu for a room without menu', async () => {
      menuRepository.findOne!.mockResolvedValue(DEFAULT_MENU);

      await expect(service.resolveMenuIdForTable({ emplacement: { menuId: null } })).resolves.toBe(
        DEFAULT_MENU.id,
      );
    });

    it('falls back to the default menu for a table without room', async () => {
      menuRepository.findOne!.mockResolvedValue(DEFAULT_MENU);

      await expect(service.resolveMenuIdForTable({ emplacementId: null })).resolves.toBe(
        DEFAULT_MENU.id,
      );
      expect(emplacementRepository.findOne).not.toHaveBeenCalled();
    });

    it('loads the room (scoped) when only its id is known', async () => {
      emplacementRepository.findOne!.mockResolvedValue({ id: 'e-vip', menuId: 'menu-vip' });

      await expect(service.resolveMenuIdForTable({ emplacementId: 'e-vip' })).resolves.toBe(
        'menu-vip',
      );
      expect(emplacementRepository.findOne).toHaveBeenCalledWith({
        where: { id: 'e-vip', restaurantId: RESTAURANT_A },
      });
    });

    it('resolves many tables with a single default-menu lookup', async () => {
      menuRepository.findOne!.mockResolvedValue(DEFAULT_MENU);

      const result = await service.resolveMenuIdsForTables([
        { id: 't1', emplacement: { menuId: 'menu-vip' } },
        { id: 't2', emplacement: null },
        { id: 't3', emplacement: { menuId: null } },
      ]);

      expect(result).toEqual(
        new Map([
          ['t1', 'menu-vip'],
          ['t2', DEFAULT_MENU.id],
          ['t3', DEFAULT_MENU.id],
        ]),
      );
      expect(menuRepository.findOne).toHaveBeenCalledTimes(1);
    });
  });

  describe('default menu guards', () => {
    it('refuses to delete the default menu', async () => {
      menuRepository.findOne!.mockResolvedValue(DEFAULT_MENU);

      await expect(service.remove(DEFAULT_MENU.id)).rejects.toThrow(BadRequestException);
    });

    it('refuses to unset the default flag directly', async () => {
      menuRepository.findOne!.mockResolvedValue(DEFAULT_MENU);

      await expect(service.update(DEFAULT_MENU.id, { isDefault: false })).rejects.toThrow(
        BadRequestException,
      );
    });

    it('deleting a menu sends its rooms back to the default menu and drops its entries', async () => {
      menuRepository.findOne!.mockResolvedValue(VIP_MENU);

      await service.remove(VIP_MENU.id);

      expect(txRepos.get(Emplacement)!.update).toHaveBeenCalledWith(
        { menuId: VIP_MENU.id, restaurantId: RESTAURANT_A },
        { menuId: null },
      );
      expect(txRepos.get(MenuEntry)!.delete).toHaveBeenCalledWith({
        menuId: VIP_MENU.id,
        restaurantId: RESTAURANT_A,
      });
      expect(txRepos.get(Menu)!.softDelete).toHaveBeenCalledWith({
        id: VIP_MENU.id,
        restaurantId: RESTAURANT_A,
      });
    });

    it('making a menu the default clears the previous one first, in one transaction', async () => {
      menuRepository.findOne!.mockResolvedValue(VIP_MENU);

      await service.update(VIP_MENU.id, { isDefault: true });

      const txMenus = txRepos.get(Menu)!;
      expect(txMenus.update).toHaveBeenNthCalledWith(
        1,
        { restaurantId: RESTAURANT_A, isDefault: true },
        { isDefault: false },
      );
      expect(txMenus.update).toHaveBeenNthCalledWith(
        2,
        { id: VIP_MENU.id, restaurantId: RESTAURANT_A },
        { isDefault: true },
      );
      // Prices live in menu entries only: dishes are untouched.
      expect(txRepos.get(MenuItem)!.update).not.toHaveBeenCalled();
    });

    it('rejects a duplicate menu name', async () => {
      menuRepository.findOne!.mockResolvedValue(VIP_MENU);

      await expect(service.create({ name: 'VIP' })).rejects.toThrow(ConflictException);
    });
  });

  describe('entries', () => {
    it('rejects a dish from another restaurant (scoped lookup)', async () => {
      menuRepository.findOne!.mockResolvedValue(VIP_MENU);
      itemRepository.find!.mockResolvedValue([]); // not found within RESTAURANT_A

      await expect(
        service.upsertEntries(VIP_MENU.id, [{ menuItemId: 'foreign-item', price: 9000 }]),
      ).rejects.toThrow(NotFoundException);
      expect(entryRepository.save).not.toHaveBeenCalled();
    });

    it('adds new dishes and updates existing ones', async () => {
      menuRepository.findOne!.mockResolvedValue(VIP_MENU);
      itemRepository.find!.mockResolvedValue([{ id: 'item-1' }, { id: 'item-2' }]);
      entryRepository.find!.mockResolvedValue([
        { id: 'entry-1', menuItemId: 'item-1', price: 7000, isAvailable: true, order: 3 },
      ]);

      await service.upsertEntries(VIP_MENU.id, [
        { menuItemId: 'item-1', price: 9000 },
        { menuItemId: 'item-2', price: 4000, isAvailable: false },
      ]);

      expect(entryRepository.save).toHaveBeenCalledWith([
        expect.objectContaining({ id: 'entry-1', price: 9000, isAvailable: true, order: 3 }),
        expect.objectContaining({
          menuItemId: 'item-2',
          menuId: VIP_MENU.id,
          price: 4000,
          isAvailable: false,
        }),
      ]);
      expect(itemRepository.update).not.toHaveBeenCalled();
    });

    it('adding a dish to a menu also shows its category there', async () => {
      menuRepository.findOne!.mockResolvedValue(VIP_MENU);
      itemRepository.find!.mockResolvedValue([{ id: 'item-1', categoryId: 'cat-mezza' }]);

      await service.upsertEntries(VIP_MENU.id, [{ menuItemId: 'item-1', price: 9000 }]);

      expect(linkRepository.save).toHaveBeenCalledWith([
        expect.objectContaining({ menuId: VIP_MENU.id, categoryId: 'cat-mezza' }),
      ]);
    });

    it('edits the default menu like any other, without touching the dishes', async () => {
      menuRepository.findOne!.mockResolvedValue(DEFAULT_MENU);
      itemRepository.find!.mockResolvedValue([{ id: 'item-1' }]);

      await service.upsertEntries(DEFAULT_MENU.id, [
        { menuItemId: 'item-1', price: 7500, isAvailable: false },
      ]);

      expect(entryRepository.save).toHaveBeenCalledWith([
        expect.objectContaining({ menuId: DEFAULT_MENU.id, price: 7500, isAvailable: false }),
      ]);
      expect(itemRepository.update).not.toHaveBeenCalled();
    });

    it('removing a dish from the default menu only deletes its entry', async () => {
      menuRepository.findOne!.mockResolvedValue(DEFAULT_MENU);
      entryRepository.delete!.mockResolvedValue({ affected: 1 });

      await service.removeEntry(DEFAULT_MENU.id, 'item-1');

      expect(entryRepository.delete).toHaveBeenCalledWith({
        menuId: DEFAULT_MENU.id,
        menuItemId: 'item-1',
        restaurantId: RESTAURANT_A,
      });
      expect(itemRepository.update).not.toHaveBeenCalled();
    });

    it('rejects the same dish twice in one batch', async () => {
      menuRepository.findOne!.mockResolvedValue(VIP_MENU);

      await expect(
        service.upsertEntries(VIP_MENU.id, [
          { menuItemId: 'item-1', price: 1 },
          { menuItemId: 'item-1', price: 2 },
        ]),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('dishes seen from the catalog', () => {
    it("rejects placing a dish in another restaurant's menu (scoped count)", async () => {
      menuRepository.count!.mockResolvedValue(1); // only 1 of the 2 is ours

      await expect(service.assertMenusExist([VIP_MENU.id, 'foreign-menu'])).rejects.toThrow(
        NotFoundException,
      );
      expect(menuRepository.count).toHaveBeenCalledWith({
        where: { id: In([VIP_MENU.id, 'foreign-menu']), restaurantId: RESTAURANT_A },
      });
    });

    it('rejects the same menu twice', async () => {
      await expect(service.assertMenusExist([VIP_MENU.id, VIP_MENU.id])).rejects.toThrow(
        BadRequestException,
      );
    });

    it('places a new dish in each menu at its own price', async () => {
      await service.placeNewItem({ id: 'item-1', categoryId: 'cat-1', order: 2 }, [
        { menuId: DEFAULT_MENU.id, price: 7000 },
        { menuId: VIP_MENU.id, price: 9000, isAvailable: false },
      ]);

      expect(entryRepository.save).toHaveBeenCalledWith([
        expect.objectContaining({
          menuId: DEFAULT_MENU.id,
          menuItemId: 'item-1',
          price: 7000,
          isAvailable: true,
          order: 2,
          restaurantId: RESTAURANT_A,
        }),
        expect.objectContaining({ menuId: VIP_MENU.id, price: 9000, isAvailable: false }),
      ]);
      // ...and its category joins both menus.
      expect(linkRepository.save).toHaveBeenCalledWith([
        expect.objectContaining({ menuId: DEFAULT_MENU.id, categoryId: 'cat-1' }),
        expect.objectContaining({ menuId: VIP_MENU.id, categoryId: 'cat-1' }),
      ]);
    });

    it("doesn't link a category twice to the same menu", async () => {
      linkRepository.find!.mockResolvedValue([{ menuId: DEFAULT_MENU.id, categoryId: 'cat-1' }]);

      await service.placeNewItem({ id: 'item-1', categoryId: 'cat-1', order: 0 }, [
        { menuId: DEFAULT_MENU.id, price: 7000 },
        { menuId: VIP_MENU.id, price: 9000 },
      ]);

      expect(linkRepository.save).toHaveBeenCalledWith([
        expect.objectContaining({ menuId: VIP_MENU.id, categoryId: 'cat-1' }),
      ]);
    });

    describe('deprecated price/availability shortcut (older apps)', () => {
      const DISH = { id: 'item-1', categoryId: 'cat-1', order: 0 };

      beforeEach(() => {
        menuRepository.findOne!.mockResolvedValue(DEFAULT_MENU);
      });

      it("updates the dish's default-menu entry", async () => {
        entryRepository.findOne!.mockResolvedValue({
          id: 'entry-1',
          price: 7000,
          isAvailable: true,
        });

        await service.setDefaultMenuValues(DISH, { isAvailable: false });

        expect(entryRepository.save).toHaveBeenCalledWith(
          expect.objectContaining({ id: 'entry-1', price: 7000, isAvailable: false }),
        );
      });

      it('adds the dish to the default menu when a price is given', async () => {
        entryRepository.findOne!.mockResolvedValue(null);

        await service.setDefaultMenuValues(DISH, { price: 8000 });

        expect(entryRepository.save).toHaveBeenCalledWith([
          expect.objectContaining({ menuId: DEFAULT_MENU.id, menuItemId: 'item-1', price: 8000 }),
        ]);
      });

      it('refuses to add it without a price', async () => {
        entryRepository.findOne!.mockResolvedValue(null);

        await expect(service.setDefaultMenuValues(DISH, { isAvailable: true })).rejects.toThrow(
          BadRequestException,
        );
      });
    });

    it('catalog price: the default menu first, else another menu (unavailable)', async () => {
      menuRepository.findOne!.mockResolvedValue(DEFAULT_MENU);
      entryRepository.find!.mockResolvedValue([
        {
          menuItemId: 'item-1',
          menuId: VIP_MENU.id,
          price: 9000,
          isAvailable: true,
          menu: { order: 1 },
        },
        {
          menuItemId: 'item-1',
          menuId: DEFAULT_MENU.id,
          price: 7000,
          isAvailable: true,
          menu: { order: 0 },
        },
        {
          menuItemId: 'wagyu',
          menuId: VIP_MENU.id,
          price: 25000,
          isAvailable: true,
          menu: { order: 1 },
        },
      ]);

      const prices = await service.findCatalogPrices();

      expect(prices.get('item-1')).toEqual({ price: 7000, isAvailable: true });
      expect(prices.get('wagyu')).toEqual({ price: 25000, isAvailable: false });
      expect(prices.has('in-no-menu')).toBe(false);
    });
  });

  describe('categories of a menu', () => {
    it("links existing categories, refusing another restaurant's (scoped count)", async () => {
      menuRepository.findOne!.mockResolvedValue(VIP_MENU);
      categoryRepository.count!.mockResolvedValue(1); // 1 of 2 is ours

      await expect(
        service.linkCategories(VIP_MENU.id, ['cat-mezza', 'foreign-cat']),
      ).rejects.toThrow(NotFoundException);
      expect(categoryRepository.count).toHaveBeenCalledWith({
        where: { id: In(['cat-mezza', 'foreign-cat']), restaurantId: RESTAURANT_A },
      });
      expect(linkRepository.save).not.toHaveBeenCalled();
    });

    it('removing a category from a menu removes its dishes from that menu only', async () => {
      menuRepository.findOne!.mockResolvedValue(VIP_MENU);
      linkRepository.findOne!.mockResolvedValue({ id: 'link-1' });
      itemRepository.find!.mockResolvedValue([{ id: 'item-1' }, { id: 'item-2' }]);

      await service.unlinkCategory(VIP_MENU.id, 'cat-mezza');

      expect(txRepos.get(MenuEntry)!.delete).toHaveBeenCalledWith({
        menuId: VIP_MENU.id,
        restaurantId: RESTAURANT_A,
        menuItemId: In(['item-1', 'item-2']),
      });
      expect(txRepos.get(MenuCategoryLink)!.delete).toHaveBeenCalledWith({
        id: 'link-1',
        restaurantId: RESTAURANT_A,
      });
    });

    it("404s removing a category that isn't in this menu", async () => {
      menuRepository.findOne!.mockResolvedValue(VIP_MENU);
      linkRepository.findOne!.mockResolvedValue(null);

      await expect(service.unlinkCategory(VIP_MENU.id, 'cat-mezza')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('a new menu starts empty', async () => {
      menuRepository.findOne!.mockResolvedValueOnce(null).mockResolvedValue(DEFAULT_MENU);

      await service.create({ name: 'VIP' });

      expect(txRepos.get(Menu)!.save).toHaveBeenCalled();
      expect(txRepos.get(MenuCategoryLink)!.save).not.toHaveBeenCalled();
      expect(txRepos.get(MenuEntry)!.save).not.toHaveBeenCalled();
    });

    it('copying a menu copies its categories and its dishes at their prices', async () => {
      menuRepository.findOne!.mockResolvedValueOnce(null).mockResolvedValue(DEFAULT_MENU);
      txRepos.get(Menu)!.save!.mockResolvedValue({ id: 'menu-new' });
      txRepos
        .get(MenuCategoryLink)!
        .find!.mockResolvedValue([{ categoryId: 'cat-mezza', order: 1 }]);
      txRepos
        .get(MenuEntry)!
        .find!.mockResolvedValue([
          { menuItemId: 'item-1', price: 7000, isAvailable: false, order: 2 },
        ]);

      await service.create({ name: 'VIP', copyFromMenuId: DEFAULT_MENU.id });

      expect(txRepos.get(MenuCategoryLink)!.save).toHaveBeenCalledWith([
        { restaurantId: RESTAURANT_A, menuId: 'menu-new', categoryId: 'cat-mezza', order: 1 },
      ]);
      expect(txRepos.get(MenuEntry)!.save).toHaveBeenCalledWith([
        {
          restaurantId: RESTAURANT_A,
          menuId: 'menu-new',
          menuItemId: 'item-1',
          price: 7000,
          isAvailable: false,
          order: 2,
        },
      ]);
    });

    it('a new category goes to every menu when none is chosen', async () => {
      menuRepository.findOne!.mockResolvedValue(DEFAULT_MENU);
      menuRepository.find!.mockResolvedValue([DEFAULT_MENU, VIP_MENU]);

      await expect(service.resolveTargetMenuIds()).resolves.toEqual([DEFAULT_MENU.id, VIP_MENU.id]);
    });
  });

  describe('resolved & public menus', () => {
    const categories = [
      { id: 'cat-mezza', name: 'Mezza', slug: 'mezza', icon: null, order: 0 },
      { id: 'cat-vip', name: 'Signature', slug: 'signature', icon: null, order: 1 },
      { id: 'cat-empty', name: 'Desserts', slug: 'desserts', icon: null, order: 2 },
    ];
    const dish = (id: string, categoryId: string, extra: object = {}) => ({
      id,
      name: id,
      categoryId,
      order: 0,
      deletedAt: undefined,
      ...extra,
    });
    const vipEntries = [
      { menuItem: dish('Loaded Fries', 'cat-mezza'), price: 9000, isAvailable: true, order: 1 },
      { menuItem: dish('Wagyu', 'cat-vip'), price: 25000, isAvailable: true, order: 0 },
      { menuItem: dish('Frites', 'cat-mezza'), price: 4000, isAvailable: false, order: 0 },
      {
        menuItem: dish('Supprimé', 'cat-mezza', { deletedAt: new Date() }),
        price: 1,
        isAvailable: true,
        order: 0,
      },
    ];

    beforeEach(() => {
      // Honors `where.id: In([...])`, like the real repository.
      categoryRepository.find!.mockImplementation(
        ({ where }: { where: { id?: { value: string[] } } }) =>
          Promise.resolve(categories.filter((c) => !where.id || where.id.value.includes(c.id))),
      );
    });

    it("resolves a menu: its own categories, each with this menu's dishes and prices (unavailable included)", async () => {
      menuRepository.findOne!.mockResolvedValue(VIP_MENU);
      entryRepository.find!.mockResolvedValue(vipEntries);
      linkRepository.find!.mockResolvedValue([
        { categoryId: 'cat-mezza', order: 0 },
        { categoryId: 'cat-vip', order: 1 },
        { categoryId: 'cat-empty', order: 2 },
      ]);

      const resolved = await service.getResolved(VIP_MENU.id);

      expect(resolved.menu).toEqual({ id: VIP_MENU.id, name: 'VIP', isDefault: false });
      expect(resolved.categories.map((c) => c.id)).toEqual(['cat-mezza', 'cat-vip', 'cat-empty']);
      const mezza = resolved.categories[0].items;
      // Entry order first; the soft-deleted dish is dropped.
      expect(mezza.map((i) => [i.name, i.price, i.isAvailable])).toEqual([
        ['Frites', 4000, false],
        ['Loaded Fries', 9000, true],
      ]);
      expect(resolved.categories[2].items).toEqual([]);
    });

    it("gives each dish its own department, else its category's", async () => {
      menuRepository.findOne!.mockResolvedValue(VIP_MENU);
      entryRepository.find!.mockResolvedValue([
        {
          menuItem: dish('Brochettes', 'cat-mezza', { category: { departmentId: 'dep-cuisine' } }),
          price: 3000,
          isAvailable: true,
          order: 0,
        },
        {
          menuItem: dish('Mojito', 'cat-mezza', {
            departmentId: 'dep-bar',
            category: { departmentId: 'dep-cuisine' },
          }),
          price: 4000,
          isAvailable: true,
          order: 1,
        },
        {
          menuItem: dish('Eau', 'cat-mezza', { category: {} }),
          price: 500,
          isAvailable: true,
          order: 2,
        },
      ]);
      linkRepository.find!.mockResolvedValue([{ categoryId: 'cat-mezza', order: 0 }]);

      const resolved = await service.getResolved(VIP_MENU.id);

      expect(resolved.categories[0].items.map((i) => [i.name, i.departmentId])).toEqual([
        ['Brochettes', 'dep-cuisine'],
        ['Mojito', 'dep-bar'],
        ['Eau', null],
      ]);
    });

    it("leaves out the restaurant's categories that aren't in this menu", async () => {
      menuRepository.findOne!.mockResolvedValue(VIP_MENU);
      entryRepository.find!.mockResolvedValue([]);
      linkRepository.find!.mockResolvedValue([{ categoryId: 'cat-vip', order: 0 }]);

      const resolved = await service.getResolved(VIP_MENU.id);

      expect(resolved.categories.map((c) => c.id)).toEqual(['cat-vip']);
    });

    it('keeps the category of a dish of the menu even if its link is missing (safety net)', async () => {
      menuRepository.findOne!.mockResolvedValue(VIP_MENU);
      entryRepository.find!.mockResolvedValue(vipEntries);
      linkRepository.find!.mockResolvedValue([]);

      const resolved = await service.getResolved(VIP_MENU.id);

      expect(resolved.categories.map((c) => c.id)).toEqual(['cat-mezza', 'cat-vip']);
    });

    it("shows the room's menu on the public page, available dishes only, non-empty categories only", async () => {
      emplacementRepository.findOne!.mockResolvedValue({ id: 'e-vip', menuId: VIP_MENU.id });
      entryRepository.find!.mockResolvedValue(vipEntries);

      const result = await service.findPublicMenu({
        salle: '6f1c2a4e-1111-4222-8333-444455556666',
      });

      expect(entryRepository.find).toHaveBeenCalledWith(
        expect.objectContaining({ where: { menuId: VIP_MENU.id, restaurantId: RESTAURANT_A } }),
      );
      expect(result.items.map((i) => [i.name, i.price])).toEqual([
        ['Wagyu', 25000],
        ['Loaded Fries', 9000],
      ]);
      expect(result.categories.map((c) => c.id)).toEqual(['cat-mezza', 'cat-vip']);
    });

    it('falls back to the default menu for an unknown or foreign room id', async () => {
      emplacementRepository.findOne!.mockResolvedValue(null); // not in this restaurant
      menuRepository.findOne!.mockResolvedValue(DEFAULT_MENU);
      entryRepository.find!.mockResolvedValue([]);

      await service.findPublicMenu({ salle: '6f1c2a4e-1111-4222-8333-444455556666' });

      expect(entryRepository.find).toHaveBeenCalledWith(
        expect.objectContaining({ where: { menuId: DEFAULT_MENU.id, restaurantId: RESTAURANT_A } }),
      );
    });

    it('falls back to the default menu for a malformed room id, without querying it', async () => {
      menuRepository.findOne!.mockResolvedValue(DEFAULT_MENU);
      entryRepository.find!.mockResolvedValue([]);

      await service.findPublicMenu({ salle: "x' OR 1=1 --" });

      expect(emplacementRepository.findOne).not.toHaveBeenCalled();
      expect(entryRepository.find).toHaveBeenCalledWith(
        expect.objectContaining({ where: { menuId: DEFAULT_MENU.id, restaurantId: RESTAURANT_A } }),
      );
    });

    it('filters the public items by category slug and search', async () => {
      menuRepository.findOne!.mockResolvedValue(DEFAULT_MENU);
      entryRepository.find!.mockResolvedValue(vipEntries);

      const byCategory = await service.findPublicMenu({ category: 'signature' });
      expect(byCategory.items.map((i) => i.name)).toEqual(['Wagyu']);

      const bySearch = await service.findPublicMenu({ search: 'loaded' });
      expect(bySearch.items.map((i) => i.name)).toEqual(['Loaded Fries']);

      const unknownCategory = await service.findPublicMenu({ category: 'nope' });
      expect(unknownCategory.items).toEqual([]);
    });
  });
});
