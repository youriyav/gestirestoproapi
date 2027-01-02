import { Test, TestingModule } from '@nestjs/testing';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { StockService } from './stock.service';
import { StockItem } from './entities/stock-item.entity';
import { StockMovement } from './entities/stock-movement.entity';
import { CashierStock } from './entities/cashier-stock.entity';
import { StockMovementType } from '@shared/enums/stock-movement-type';
import { TenantContextService } from '@shared/tenant-context/tenant-context.service';
import { UsersService } from '../users/users.service';
import { MailService } from '../mail/mail.service';
import { DepartmentsService } from '../departments/departments.service';

type MockRepository<T = any> = Partial<Record<keyof Repository<T>, jest.Mock>>;

const createMockRepository = <T = any>(): MockRepository<T> => ({
  find: jest.fn(),
  findOne: jest.fn(),
  findOneOrFail: jest.fn(),
  create: jest.fn((data: unknown) => data),
  save: jest.fn(),
  update: jest.fn(),
  increment: jest.fn(),
});

const RESTAURANT_A = 'restaurant-a';

describe('StockService — applyMovement sign convention (via recordMovement)', () => {
  let service: StockService;
  let stockItemRepository: MockRepository<StockItem>;
  let stockItemManagerRepo: MockRepository<StockItem>;
  let stockMovementManagerRepo: MockRepository<StockMovement>;
  let mailService: jest.Mocked<Pick<MailService, 'sendLowStockAlert'>>;
  let usersService: jest.Mocked<Pick<UsersService, 'findAllScoped'>>;

  const setupStockItem = (quantityOnHand: number, alertThreshold: number, quantityAfter: number) => {
    stockItemRepository.findOne!.mockResolvedValue({ id: 'stock-1', restaurantId: RESTAURANT_A });
    stockItemManagerRepo.findOneOrFail!
      .mockResolvedValueOnce({ id: 'stock-1', quantityOnHand, alertThreshold, name: 'Item', unit: 'kg' })
      .mockResolvedValueOnce({ id: 'stock-1', quantityOnHand: quantityAfter, alertThreshold, name: 'Item', unit: 'kg' });
  };

  beforeEach(async () => {
    stockItemRepository = createMockRepository<StockItem>();
    stockItemManagerRepo = createMockRepository<StockItem>();
    stockMovementManagerRepo = createMockRepository<StockMovement>();
    stockMovementManagerRepo.save!.mockImplementation(async (data: unknown) => ({
      id: 'movement-1',
      ...(data as object),
    }));
    mailService = { sendLowStockAlert: jest.fn() };
    usersService = { findAllScoped: jest.fn().mockResolvedValue([{ email: 'owner@example.com' }]) };

    const mockManager = {
      getRepository: jest.fn((entity: unknown) => {
        if (entity === StockItem) return stockItemManagerRepo;
        if (entity === StockMovement) return stockMovementManagerRepo;
        throw new Error(`Unexpected entity: ${String(entity)}`);
      }),
    };
    const dataSource = { transaction: jest.fn((cb: (manager: unknown) => unknown) => cb(mockManager)) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        StockService,
        { provide: getRepositoryToken(StockItem), useValue: stockItemRepository },
        { provide: getRepositoryToken(StockMovement), useValue: createMockRepository<StockMovement>() },
        { provide: getDataSourceToken(), useValue: dataSource },
        { provide: UsersService, useValue: usersService },
        { provide: MailService, useValue: mailService },
        { provide: DepartmentsService, useValue: {} },
        {
          provide: TenantContextService,
          useValue: { getRestaurantIdOrThrow: jest.fn().mockReturnValue(RESTAURANT_A), getUserId: jest.fn() },
        },
      ],
    }).compile();

    service = module.get<StockService>(StockService);
  });

  it('RECEPTION adds to quantityOnHand (positive delta)', async () => {
    setupStockItem(10, 5, 15);
    await service.recordMovement('stock-1', { type: StockMovementType.RECEPTION, quantity: 5 } as never);
    expect(stockItemManagerRepo.increment).toHaveBeenCalledWith(
      { id: 'stock-1', restaurantId: RESTAURANT_A },
      'quantityOnHand',
      5,
    );
  });

  it('AJUSTEMENT adds to quantityOnHand (positive delta)', async () => {
    setupStockItem(10, 5, 12);
    await service.recordMovement('stock-1', { type: StockMovementType.AJUSTEMENT, quantity: 2 } as never);
    expect(stockItemManagerRepo.increment).toHaveBeenCalledWith(
      { id: 'stock-1', restaurantId: RESTAURANT_A },
      'quantityOnHand',
      2,
    );
  });

  it('PERTE subtracts from quantityOnHand (negative delta)', async () => {
    setupStockItem(10, 5, 7);
    await service.recordMovement('stock-1', { type: StockMovementType.PERTE, quantity: 3 } as never);
    expect(stockItemManagerRepo.increment).toHaveBeenCalledWith(
      { id: 'stock-1', restaurantId: RESTAURANT_A },
      'quantityOnHand',
      -3,
    );
  });

  it('fires a low-stock alert when the movement crosses below the threshold', async () => {
    setupStockItem(6, 5, 4); // 6 -> 4, crosses below threshold 5
    await service.recordMovement('stock-1', { type: StockMovementType.PERTE, quantity: 2 } as never);
    expect(mailService.sendLowStockAlert).toHaveBeenCalledWith(
      'owner@example.com',
      expect.objectContaining({ itemName: 'Item', quantityLabel: '4 kg', thresholdLabel: '5 kg' }),
    );
  });

  it('does not fire an alert when the movement stays at or above the threshold', async () => {
    setupStockItem(10, 5, 8); // 10 -> 8, still >= threshold 5
    await service.recordMovement('stock-1', { type: StockMovementType.PERTE, quantity: 2 } as never);
    expect(mailService.sendLowStockAlert).not.toHaveBeenCalled();
  });
});

describe('StockService — remove', () => {
  const build = async (held: number, found: boolean) => {
    const stockItemRepository = { ...createMockRepository<StockItem>(), metadata: { name: 'StockItem' } };
    stockItemRepository.findOne!.mockResolvedValue(found ? { id: 'stock-1' } : null);
    const cashierRepo = {
      createQueryBuilder: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnThis(),
        getCount: jest.fn().mockResolvedValue(held),
      }),
      delete: jest.fn(),
    };
    const itemRepo = { softDelete: jest.fn() };
    const manager = {
      getRepository: jest.fn((e: unknown) => (e === CashierStock ? cashierRepo : itemRepo)),
      query: jest.fn().mockResolvedValue([]),
    };
    const module = await Test.createTestingModule({
      providers: [
        StockService,
        { provide: getRepositoryToken(StockItem), useValue: stockItemRepository },
        { provide: getRepositoryToken(StockMovement), useValue: createMockRepository<StockMovement>() },
        { provide: getDataSourceToken(), useValue: { transaction: (cb: (m: unknown) => unknown) => cb(manager) } },
        { provide: UsersService, useValue: {} },
        { provide: MailService, useValue: {} },
        { provide: DepartmentsService, useValue: {} },
        { provide: TenantContextService, useValue: { getRestaurantIdOrThrow: () => RESTAURANT_A } },
      ],
    }).compile();
    return { service: module.get(StockService), manager, itemRepo, cashierRepo };
  };

  it('soft-deletes the item and unlinks dishes when no cashier holds any', async () => {
    const { service, manager, itemRepo, cashierRepo } = await build(0, true);
    await service.remove('stock-1');
    expect(manager.query).toHaveBeenCalledWith(expect.stringContaining('UPDATE "menu_items"'), ['stock-1']);
    expect(cashierRepo.delete).toHaveBeenCalledWith({ stockItemId: 'stock-1' });
    expect(itemRepo.softDelete).toHaveBeenCalledWith({ id: 'stock-1' });
  });

  it('refuses while a cashier still holds a non-zero balance', async () => {
    const { service, itemRepo } = await build(1, true);
    await expect(service.remove('stock-1')).rejects.toBeInstanceOf(ConflictException);
    expect(itemRepo.softDelete).not.toHaveBeenCalled();
  });

  it('404s for an item of another restaurant', async () => {
    const { service } = await build(0, false);
    await expect(service.remove('other')).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('StockService — findOrCreateByName', () => {
  const build = async (existing: unknown) => {
    const repo: any = { ...createMockRepository<StockItem>(), metadata: { name: 'StockItem' } };
    repo.findOne.mockResolvedValue(existing);
    repo.save.mockImplementation(async (d: unknown) => ({ id: 'new', ...(d as object) }));
    const module = await Test.createTestingModule({
      providers: [
        StockService,
        { provide: getRepositoryToken(StockItem), useValue: repo },
        { provide: getRepositoryToken(StockMovement), useValue: createMockRepository<StockMovement>() },
        { provide: getDataSourceToken(), useValue: {} },
        { provide: UsersService, useValue: {} },
        { provide: MailService, useValue: {} },
        { provide: DepartmentsService, useValue: {} },
        { provide: TenantContextService, useValue: { getRestaurantIdOrThrow: () => RESTAURANT_A } },
      ],
    }).compile();
    return { service: module.get(StockService), repo };
  };

  it('reuses the item with the same name', async () => {
    const { service, repo } = await build({ id: 'existing', name: 'Coca' });
    expect((await service.findOrCreateByName('Coca')).id).toBe('existing');
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('creates a zero-stock item otherwise', async () => {
    const { service, repo } = await build(null);
    const item = await service.findOrCreateByName('Coca');
    expect(item.id).toBe('new');
    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Coca', unit: 'unité', alertThreshold: 0, restaurantId: RESTAURANT_A }),
    );
  });
});
