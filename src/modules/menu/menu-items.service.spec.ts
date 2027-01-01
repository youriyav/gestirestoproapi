import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { MenuItemsService } from './menu-items.service';
import { MenuItem } from './entities/menu-item.entity';
import { MenuCategory } from './entities/menu-category.entity';
import { MinioService } from '@modules/storage/minio.service';
import { RecipePortion } from '../recipes/entities/recipe-portion.entity';
import { RecipeIngredient } from '../recipes/entities/recipe-ingredient.entity';
import { StockService } from '@modules/stock/stock.service';
import { BarConsumptionService } from '@modules/stock/bar-consumption.service';
import { MENU_IMAGE_UPLOAD_PATH } from './menu.constants';
import { MenusService } from './menus.service';
import { TenantContextService } from '@shared/tenant-context/tenant-context.service';
import { DepartmentsService } from '@modules/departments/departments.service';

type MockRepository<T = any> = Partial<Record<keyof Repository<T>, jest.Mock>>;

const createMockRepository = <T = any>(): MockRepository<T> => ({
  find: jest.fn(),
  findOne: jest.fn(),
  create: jest.fn((data: unknown) => data),
  save: jest.fn(),
  update: jest.fn(),
  remove: jest.fn(),
  softDelete: jest.fn(),
  count: jest.fn(),
  createQueryBuilder: jest.fn(),
  metadata: { name: 'MenuItem' } as never,
});

const createMockQueryBuilder = () => ({
  leftJoinAndSelect: jest.fn().mockReturnThis(),
  where: jest.fn().mockReturnThis(),
  andWhere: jest.fn().mockReturnThis(),
  orderBy: jest.fn().mockReturnThis(),
  addOrderBy: jest.fn().mockReturnThis(),
  getMany: jest.fn(),
});

const RESTAURANT_A = 'test-restaurant-id';

describe('MenuItemsService', () => {
  let service: MenuItemsService;
  let itemRepository: MockRepository<MenuItem>;
  let categoryRepository: MockRepository<MenuCategory>;
  let minioService: { uploadFile: jest.Mock; deleteFile: jest.Mock };
  let stockService: { findOneScopedOrFail: jest.Mock; findOrCreateByName: jest.Mock };
  let menusService: {
    assertMenusExist: jest.Mock;
    placeNewItem: jest.Mock;
    getOrCreateDefault: jest.Mock;
    setDefaultMenuValues: jest.Mock;
    findCatalogPrices: jest.Mock;
    linkCategoryWhereItemIs: jest.Mock;
  };
  let tenantContext: jest.Mocked<Pick<TenantContextService, 'getRestaurantIdOrThrow'>>;
  let departmentsService: { assertBelongsToRestaurant: jest.Mock };

  beforeEach(async () => {
    tenantContext = { getRestaurantIdOrThrow: jest.fn().mockReturnValue(RESTAURANT_A) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MenuItemsService,
        { provide: getRepositoryToken(MenuItem), useValue: createMockRepository() },
        { provide: getRepositoryToken(MenuCategory), useValue: createMockRepository() },
        { provide: getRepositoryToken(RecipePortion), useValue: { count: jest.fn().mockResolvedValue(0) } },
        { provide: getRepositoryToken(RecipeIngredient), useValue: { count: jest.fn().mockResolvedValue(0) } },
        {
          provide: MinioService,
          useValue: { uploadFile: jest.fn(), deleteFile: jest.fn() },
        },
        { provide: StockService, useValue: { findOneScopedOrFail: jest.fn(), findOrCreateByName: jest.fn() } },
        {
          provide: MenusService,
          useValue: {
            assertMenusExist: jest.fn(),
            placeNewItem: jest.fn(),
            getOrCreateDefault: jest.fn().mockResolvedValue({ id: 'menu-default' }),
            setDefaultMenuValues: jest.fn(),
            findCatalogPrices: jest.fn().mockResolvedValue(new Map()),
            linkCategoryWhereItemIs: jest.fn(),
          },
        },
        { provide: TenantContextService, useValue: tenantContext },
        { provide: DepartmentsService, useValue: { assertBelongsToRestaurant: jest.fn() } },
        { provide: BarConsumptionService, useValue: { componentsFor: jest.fn().mockResolvedValue(new Map()) } },
      ],
    }).compile();

    service = module.get<MenuItemsService>(MenuItemsService);
    itemRepository = module.get(getRepositoryToken(MenuItem));
    categoryRepository = module.get(getRepositoryToken(MenuCategory));
    minioService = module.get(MinioService);
    stockService = module.get(StockService);
    menusService = module.get(MenusService);
    departmentsService = module.get(DepartmentsService);
  });

  describe('menus of a dish', () => {
    const saved = { id: 'item-1', name: 'Loaded Fries', categoryId: 'cat-1', order: 4 };

    beforeEach(() => {
      categoryRepository.findOne!.mockResolvedValue({ id: 'cat-1', restaurantId: RESTAURANT_A });
      itemRepository.save!.mockResolvedValue(saved);
      itemRepository.findOne!.mockResolvedValue({ ...saved, category: { id: 'cat-1' } });
    });

    it('creates the dish without price columns, then places it in the given menus', async () => {
      const menus = [
        { menuId: 'menu-default', price: 7000 },
        { menuId: 'menu-vip', price: 9000 },
      ];

      await service.create({ name: 'Loaded Fries', categoryId: 'cat-1', menus });

      expect(menusService.assertMenusExist).toHaveBeenCalledWith(['menu-default', 'menu-vip']);
      expect(itemRepository.create).toHaveBeenCalledWith({
        name: 'Loaded Fries',
        categoryId: 'cat-1',
        restaurantId: RESTAURANT_A,
      });
      expect(menusService.placeNewItem).toHaveBeenCalledWith(saved, menus);
    });

    it("checks the menus before creating anything (another restaurant's menu → nothing saved)", async () => {
      menusService.assertMenusExist.mockRejectedValue(new NotFoundException());

      await expect(
        service.create({
          name: 'x',
          categoryId: 'cat-1',
          menus: [{ menuId: 'foreign-menu', price: 1 }],
        }),
      ).rejects.toThrow(NotFoundException);
      expect(itemRepository.save).not.toHaveBeenCalled();
    });

    it('deprecated `price` on create (older apps) places the dish in the default menu', async () => {
      await service.create({ name: 'Loaded Fries', categoryId: 'cat-1', price: 7000 });

      expect(menusService.placeNewItem).toHaveBeenCalledWith(saved, [
        { menuId: 'menu-default', price: 7000, isAvailable: undefined },
      ]);
    });

    it('creates a catalog-only dish when neither menus nor price is given', async () => {
      await service.create({ name: 'Loaded Fries', categoryId: 'cat-1' });

      expect(menusService.placeNewItem).toHaveBeenCalledWith(saved, []);
    });

    it('deprecated `price` on update goes to the default menu, never to the dish row', async () => {
      await service.update('item-1', { price: 8000 });

      expect(itemRepository.update).not.toHaveBeenCalled();
      expect(menusService.setDefaultMenuValues).toHaveBeenCalledWith(
        { id: 'item-1', categoryId: 'cat-1', order: 4 },
        { price: 8000, isAvailable: undefined },
      );
    });

    it("moving a dish to another category puts that category in the dish's menus", async () => {
      await service.update('item-1', { categoryId: 'cat-2' });

      expect(menusService.linkCategoryWhereItemIs).toHaveBeenCalledWith('item-1', 'cat-2');
    });

    it('a catalog-only edit leaves the menus alone', async () => {
      await service.update('item-1', { name: 'Frites maison' });

      expect(itemRepository.update).toHaveBeenCalledWith(
        { id: 'item-1', restaurantId: RESTAURANT_A },
        { name: 'Frites maison' },
      );
      expect(menusService.setDefaultMenuValues).not.toHaveBeenCalled();
      expect(menusService.linkCategoryWhereItemIs).not.toHaveBeenCalled();
    });

    it("exposes each dish's default-menu price read-only, 0/unavailable when in no menu", async () => {
      itemRepository.find!.mockResolvedValue([
        { id: 'item-1', name: 'Loaded Fries' },
        { id: 'item-2', name: 'Orphan' },
      ]);
      menusService.findCatalogPrices.mockResolvedValue(
        new Map([['item-1', { price: 7000, isAvailable: true }]]),
      );

      const items = await service.findAllAdmin();

      expect(items).toEqual([
        { id: 'item-1', name: 'Loaded Fries', price: 7000, isAvailable: true, barComponents: [] },
        { id: 'item-2', name: 'Orphan', price: 0, isAvailable: false, barComponents: [] },
      ]);
    });
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('doses of a bottle', () => {
    const bottle = { id: 'chivas', kind: 'finished', unit: 'bouteille', containerVolumeCl: 70 };
    const baby = {
      id: 'item-1',
      categoryId: 'cat-1',
      restaurantId: RESTAURANT_A,
      stockItemId: 'chivas',
      stockServingCl: 2,
      stockQuantityPerSale: 0.028571,
    };

    beforeEach(() => {
      categoryRepository.findOne!.mockResolvedValue({ id: 'cat-1' });
      itemRepository.findOne!.mockResolvedValue({ ...baby, category: { id: 'cat-1' } });
      itemRepository.save!.mockResolvedValue(baby);
      stockService.findOneScopedOrFail.mockResolvedValue(bottle);
    });

    const written = () => itemRepository.update!.mock.calls[0][1];

    it('derives the quantity per sale from the dose', async () => {
      await service.create({ name: 'Chivas baby', categoryId: 'cat-1', stockItemId: 'chivas', stockServingCl: 2 });
      expect(itemRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ stockServingCl: 2, stockQuantityPerSale: 0.028571 }),
      );
    });

    it('refuses a dose on a product without a bottle volume', async () => {
      stockService.findOneScopedOrFail.mockResolvedValue({ ...bottle, containerVolumeCl: null });
      await expect(
        service.create({ name: 'Coca', categoryId: 'cat-1', stockItemId: 'chivas', stockServingCl: 2 }),
      ).rejects.toThrow(BadRequestException);
      expect(itemRepository.save).not.toHaveBeenCalled();
    });

    it('keeps the dose when an app that ignores doses sends a quantity', async () => {
      await service.update('item-1', { stockQuantityPerSale: 0.029 });
      expect(written()).toEqual(expect.objectContaining({ stockServingCl: 2, stockQuantityPerSale: 0.028571 }));
    });

    it('goes back to a whole bottle when the dose is removed', async () => {
      await service.update('item-1', { stockServingCl: null });
      expect(written()).toEqual(expect.objectContaining({ stockServingCl: null, stockQuantityPerSale: 1 }));
    });

    it('drops the dose when the product is unlinked', async () => {
      await service.update('item-1', { stockItemId: null } as never);
      expect(written()).toEqual(expect.objectContaining({ stockServingCl: null }));
    });
  });

  describe('create', () => {
    it('throws NotFoundException when the category does not exist in this restaurant', async () => {
      categoryRepository.findOne!.mockResolvedValue(null);

      await expect(
        service.create({ name: 'Margherita', categoryId: 'missing', price: 5000 } as any),
      ).rejects.toThrow(NotFoundException);
      expect(categoryRepository.findOne).toHaveBeenCalledWith({
        where: { id: 'missing', restaurantId: RESTAURANT_A },
      });
      expect(itemRepository.save).not.toHaveBeenCalled();
    });

    it('creates the item scoped to the current restaurant when the category exists', async () => {
      const dto = { name: 'Margherita', categoryId: 'cat-1' };
      categoryRepository.findOne!.mockResolvedValue({ id: 'cat-1', restaurantId: RESTAURANT_A });
      itemRepository.save!.mockImplementation((entity: unknown) => Promise.resolve(entity));
      itemRepository.findOne!.mockResolvedValue({
        id: 'item-1',
        ...dto,
        restaurantId: RESTAURANT_A,
      });

      const result = await service.create(dto as any);

      expect(itemRepository.create).toHaveBeenCalledWith({ ...dto, restaurantId: RESTAURANT_A });
      expect(result).toEqual({
        id: 'item-1',
        ...dto,
        restaurantId: RESTAURANT_A,
        price: 0,
        isAvailable: false,
      });
    });

    it("refuses another restaurant's department and saves nothing", async () => {
      categoryRepository.findOne!.mockResolvedValue({ id: 'cat-1', restaurantId: RESTAURANT_A });
      departmentsService.assertBelongsToRestaurant.mockRejectedValue(new NotFoundException());

      await expect(
        service.create({ name: 'Mojito', categoryId: 'cat-1', departmentId: 'dep-other' } as any),
      ).rejects.toThrow(NotFoundException);
      expect(departmentsService.assertBelongsToRestaurant).toHaveBeenCalledWith('dep-other');
      expect(itemRepository.save).not.toHaveBeenCalled();
    });

    it('throws when there is no tenant context', async () => {
      categoryRepository.findOne!.mockImplementation(() => {
        throw new ForbiddenException('No tenant context available for this operation');
      });

      await expect(
        service.create({ name: 'x', categoryId: 'cat-1', price: 1 } as any),
      ).rejects.toThrow(ForbiddenException);
    });

    it('validates a linked stockItemId belongs to the current tenant before saving', async () => {
      const dto = { name: 'Margherita', categoryId: 'cat-1', price: 5000, stockItemId: 'stock-1' };
      categoryRepository.findOne!.mockResolvedValue({ id: 'cat-1', restaurantId: RESTAURANT_A });
      stockService.findOneScopedOrFail.mockResolvedValue({
        id: 'stock-1',
        restaurantId: RESTAURANT_A,
      });
      itemRepository.save!.mockImplementation((entity: unknown) => Promise.resolve(entity));
      itemRepository.findOne!.mockResolvedValue({
        id: 'item-1',
        ...dto,
        restaurantId: RESTAURANT_A,
      });

      await service.create(dto as any);

      expect(stockService.findOneScopedOrFail).toHaveBeenCalledWith('stock-1');
      expect(itemRepository.save).toHaveBeenCalled();
    });

    it('404s when the linked stockItemId belongs to another restaurant', async () => {
      const dto = {
        name: 'Margherita',
        categoryId: 'cat-1',
        price: 5000,
        stockItemId: 'other-tenant-stock',
      };
      categoryRepository.findOne!.mockResolvedValue({ id: 'cat-1', restaurantId: RESTAURANT_A });
      stockService.findOneScopedOrFail.mockRejectedValue(new NotFoundException());

      await expect(service.create(dto as any)).rejects.toThrow(NotFoundException);
      expect(itemRepository.save).not.toHaveBeenCalled();
    });

    it('never calls stockService when no stockItemId is given', async () => {
      const dto = { name: 'Margherita', categoryId: 'cat-1', price: 5000 };
      categoryRepository.findOne!.mockResolvedValue({ id: 'cat-1', restaurantId: RESTAURANT_A });
      itemRepository.save!.mockImplementation((entity: unknown) => Promise.resolve(entity));
      itemRepository.findOne!.mockResolvedValue({
        id: 'item-1',
        ...dto,
        restaurantId: RESTAURANT_A,
      });

      await service.create(dto as any);

      expect(stockService.findOneScopedOrFail).not.toHaveBeenCalled();
    });

    describe('trackStock', () => {
      const arrange = () => {
        categoryRepository.findOne!.mockResolvedValue({ id: 'cat-1', restaurantId: RESTAURANT_A });
        itemRepository.save!.mockImplementation((entity: unknown) => Promise.resolve(entity));
        itemRepository.findOne!.mockResolvedValue({ id: 'item-1', restaurantId: RESTAURANT_A });
      };

      it('creates/reuses a stock item named after the dish and links it', async () => {
        arrange();
        stockService.findOrCreateByName.mockResolvedValue({ id: 'stock-new' });

        await service.create({ name: 'Coca', categoryId: 'cat-1', price: 500, trackStock: true } as any);

        expect(stockService.findOrCreateByName).toHaveBeenCalledWith('Coca');
        expect(itemRepository.create).toHaveBeenCalledWith(
          expect.objectContaining({ stockItemId: 'stock-new' }),
        );
        expect(itemRepository.create).toHaveBeenCalledWith(
          expect.not.objectContaining({ trackStock: expect.anything() }),
        );
      });

      it('is ignored when a stockItemId is given', async () => {
        arrange();
        stockService.findOneScopedOrFail.mockResolvedValue({ id: 'stock-1' });

        await service.create({
          name: 'Coca',
          categoryId: 'cat-1',
          price: 500,
          stockItemId: 'stock-1',
          trackStock: true,
        } as any);

        expect(stockService.findOrCreateByName).not.toHaveBeenCalled();
      });

      it('is not used when trackStock is absent', async () => {
        arrange();
        await service.create({ name: 'Coca', categoryId: 'cat-1', price: 500 } as any);
        expect(stockService.findOrCreateByName).not.toHaveBeenCalled();
      });
    });
  });

  describe('remove', () => {
    it('deletes the stored image before removing an item that has one', async () => {
      const item = {
        id: '1',
        imageObjectKey: 'menu-items/1234-abc.jpg',
        restaurantId: RESTAURANT_A,
      };
      itemRepository.findOne!.mockResolvedValue(item);
      minioService.deleteFile.mockResolvedValue(undefined);

      await service.remove('1');

      expect(minioService.deleteFile).toHaveBeenCalledWith(RESTAURANT_A, item.imageObjectKey);
      expect(itemRepository.softDelete).toHaveBeenCalledWith({
        id: '1',
        restaurantId: RESTAURANT_A,
      });
    });

    it('404s when the item belongs to another restaurant (or does not exist)', async () => {
      itemRepository.findOne!.mockResolvedValue(null);

      await expect(service.remove('other-tenant-id')).rejects.toThrow(NotFoundException);
      expect(itemRepository.softDelete).not.toHaveBeenCalled();
    });

    it('does not call MinIO when the item has no image', async () => {
      const item = { id: '1', imageObjectKey: null, restaurantId: RESTAURANT_A };
      itemRepository.findOne!.mockResolvedValue(item);

      await service.remove('1');

      expect(minioService.deleteFile).not.toHaveBeenCalled();
      expect(itemRepository.softDelete).toHaveBeenCalledWith({
        id: '1',
        restaurantId: RESTAURANT_A,
      });
    });

    it('still removes the item if the MinIO delete fails', async () => {
      const item = {
        id: '1',
        imageObjectKey: 'menu-items/broken.jpg',
        restaurantId: RESTAURANT_A,
      };
      itemRepository.findOne!.mockResolvedValue(item);
      minioService.deleteFile.mockRejectedValue(new Error('bucket unreachable'));

      await service.remove('1');

      expect(itemRepository.softDelete).toHaveBeenCalledWith({
        id: '1',
        restaurantId: RESTAURANT_A,
      });
    });
  });

  describe('uploadImage', () => {
    it('replaces an existing image and updates the item, scoped to the current restaurant', async () => {
      const item = {
        id: '1',
        imageObjectKey: 'menu-items/old.jpg',
        restaurantId: RESTAURANT_A,
      };
      const file = { buffer: Buffer.from(''), originalname: 'new.jpg' } as Express.Multer.File;
      itemRepository.findOne!.mockResolvedValue(item);
      minioService.deleteFile.mockResolvedValue(undefined);
      minioService.uploadFile.mockResolvedValue({
        objectKey: 'menu-items/new.jpg',
        url: 'http://minio/zoya-restaurant/menu-items/new.jpg',
        size: 10,
        mimeType: 'image/jpeg',
      });

      await service.uploadImage('1', file);

      expect(minioService.deleteFile).toHaveBeenCalledWith(RESTAURANT_A, 'menu-items/old.jpg');
      expect(minioService.uploadFile).toHaveBeenCalledWith(
        RESTAURANT_A,
        file,
        MENU_IMAGE_UPLOAD_PATH,
      );
      expect(itemRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          imageUrl: 'http://minio/zoya-restaurant/menu-items/new.jpg',
          imageObjectKey: 'menu-items/new.jpg',
        }),
      );
    });
  });
});
