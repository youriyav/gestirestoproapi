import { Test, TestingModule } from '@nestjs/testing';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { StockService } from './stock.service';
import { StockItem } from './entities/stock-item.entity';
import { StockMovement } from './entities/stock-movement.entity';
import { StockMovementType } from '@shared/enums/stock-movement-type';
import { TenantContextService } from '@shared/tenant-context/tenant-context.service';
import { UsersService } from '../users/users.service';
import { MailService } from '../mail/mail.service';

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
      expect.objectContaining({ itemName: 'Item', quantityOnHand: 4, alertThreshold: 5 }),
    );
  });

  it('does not fire an alert when the movement stays at or above the threshold', async () => {
    setupStockItem(10, 5, 8); // 10 -> 8, still >= threshold 5
    await service.recordMovement('stock-1', { type: StockMovementType.PERTE, quantity: 2 } as never);
    expect(mailService.sendLowStockAlert).not.toHaveBeenCalled();
  });
});
