import { Test, TestingModule } from '@nestjs/testing';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SalesService } from './sales.service';
import { Sale } from './entities/sale.entity';
import { Table } from '../tables/entities/table.entity';
import { TableOrderItem } from '../tables/entities/table-order-item.entity';
import { MenuItem } from '../menu/entities/menu-item.entity';
import { StockItem } from '../stock/entities/stock-item.entity';
import { StockMovement } from '../stock/entities/stock-movement.entity';
import { StockService } from '../stock/stock.service';
import { UsersService } from '../users/users.service';
import { MailService } from '../mail/mail.service';
import { ExpensesService } from '../expenses/expenses.service';
import { DepartmentsService } from '../departments/departments.service';
import { SaleItem } from './entities/sale-item.entity';
import { TenantContextService } from '@shared/tenant-context/tenant-context.service';
import { PAYMENT_METHOD } from '@shared/enums/payment-method';
import { BadRequestException } from '@nestjs/common';

type MockRepository<T = any> = Partial<Record<keyof Repository<T>, jest.Mock>>;

const createMockRepository = <T = any>(): MockRepository<T> => ({
  find: jest.fn(),
  findOne: jest.fn(),
  findOneOrFail: jest.fn(),
  create: jest.fn((data: unknown) => data),
  save: jest.fn(),
  update: jest.fn(),
  delete: jest.fn(),
  softDelete: jest.fn(),
  increment: jest.fn(),
});

const RESTAURANT_A = 'restaurant-a';
const CASHIER_ID = 'cashier-1';

describe('SalesService + StockService (sale-time stock deduction)', () => {
  let salesService: SalesService;
  let saleRepository: MockRepository<Sale>;
  let tableRepository: MockRepository<Table>;
  let menuItemRepository: MockRepository<MenuItem>;
  let stockItemManagerRepo: MockRepository<StockItem>;
  let stockMovementManagerRepo: MockRepository<StockMovement>;
  let orderItemManagerRepo: MockRepository<TableOrderItem>;
  let tableManagerRepo: MockRepository<Table>;
  let saleManagerRepo: MockRepository<Sale>;
  let mailService: jest.Mocked<Pick<MailService, 'sendLowStockAlert'>>;
  let usersService: jest.Mocked<Pick<UsersService, 'findAllScoped'>>;
  let expensesService: jest.Mocked<Pick<ExpensesService, 'sumForPeriod'>>;
  let departmentRows: { departmentId: string | null; name: string | null; amount: string }[];

  beforeEach(async () => {
    saleRepository = createMockRepository<Sale>();
    tableRepository = createMockRepository<Table>();
    menuItemRepository = createMockRepository<MenuItem>();
    saleManagerRepo = createMockRepository<Sale>();
    orderItemManagerRepo = createMockRepository<TableOrderItem>();
    tableManagerRepo = createMockRepository<Table>();
    stockItemManagerRepo = createMockRepository<StockItem>();
    stockMovementManagerRepo = createMockRepository<StockMovement>();

    saleRepository.findOne!.mockResolvedValue(undefined); // no existing sale for this clientId
    saleManagerRepo.save!.mockImplementation(async (data: unknown) => ({
      id: 'sale-1',
      ...(data as object),
    }));
    stockMovementManagerRepo.save!.mockImplementation(async (data: unknown) => ({
      id: 'movement-1',
      ...(data as object),
    }));

    const mockManager = {
      getRepository: jest.fn((entity: unknown) => {
        if (entity === Sale) return saleManagerRepo;
        if (entity === TableOrderItem) return orderItemManagerRepo;
        if (entity === Table) return tableManagerRepo;
        if (entity === StockItem) return stockItemManagerRepo;
        if (entity === StockMovement) return stockMovementManagerRepo;
        throw new Error(`Unexpected entity passed to manager.getRepository: ${String(entity)}`);
      }),
    };
    const dataSource = {
      transaction: jest.fn((cb: (manager: unknown) => unknown) => cb(mockManager)),
    };

    const tenantContext = {
      getRestaurantIdOrThrow: jest.fn().mockReturnValue(RESTAURANT_A),
      getUserId: jest.fn().mockReturnValue(undefined),
    };
    usersService = { findAllScoped: jest.fn().mockResolvedValue([]) };
    mailService = { sendLowStockAlert: jest.fn() };
    expensesService = { sumForPeriod: jest.fn().mockResolvedValue({ total: 0, count: 0 }) };
    departmentRows = [];
    // Chainable query builder whose getRawMany returns departmentRows.
    const queryBuilder: Record<string, jest.Mock> = {};
    for (const method of [
      'innerJoin',
      'select',
      'addSelect',
      'where',
      'andWhere',
      'groupBy',
      'addGroupBy',
    ]) {
      queryBuilder[method] = jest.fn(() => queryBuilder);
    }
    queryBuilder.getRawMany = jest.fn(() => Promise.resolve(departmentRows));
    const saleItemRepository = { createQueryBuilder: jest.fn(() => queryBuilder) };
    const departments = new Map([
      ['dep-cuisine', { id: 'dep-cuisine', name: 'Cuisine' }],
      ['dep-bar', { id: 'dep-bar', name: 'Bar' }],
    ]);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SalesService,
        StockService,
        { provide: getRepositoryToken(Sale), useValue: saleRepository },
        { provide: getRepositoryToken(Table), useValue: tableRepository },
        { provide: getRepositoryToken(TableOrderItem), useValue: createMockRepository() },
        { provide: getRepositoryToken(MenuItem), useValue: menuItemRepository },
        { provide: getRepositoryToken(StockItem), useValue: createMockRepository() },
        { provide: getRepositoryToken(StockMovement), useValue: createMockRepository() },
        { provide: getDataSourceToken(), useValue: dataSource },
        { provide: UsersService, useValue: usersService },
        { provide: MailService, useValue: mailService },
        { provide: ExpensesService, useValue: expensesService },
        { provide: getRepositoryToken(SaleItem), useValue: saleItemRepository },
        {
          provide: DepartmentsService,
          useValue: { findMapScoped: jest.fn().mockResolvedValue(departments) },
        },
        { provide: TenantContextService, useValue: tenantContext },
      ],
    }).compile();

    salesService = module.get<SalesService>(SalesService);
  });

  it("snapshots each line's department: the dish's, else its category's, else the cashier's pick", async () => {
    menuItemRepository.find!.mockResolvedValue([
      { id: 'menu-grill', category: { departmentId: 'dep-cuisine' } },
      { id: 'menu-cocktail', departmentId: 'dep-bar', category: { departmentId: 'dep-cuisine' } },
      { id: 'menu-bread', category: { departmentId: null } },
    ]);

    await salesService.create(
      {
        clientId: 'sale-1',
        tableLabel: '4',
        total: 0,
        printedAt: new Date().toISOString(),
        items: [
          { menuItemId: 'menu-grill', name: 'Brochettes', unitPrice: 3000, quantity: 1 },
          { menuItemId: 'menu-cocktail', name: 'Mojito', unitPrice: 4000, quantity: 1 },
          { menuItemId: 'menu-bread', name: 'Pain', unitPrice: 200, quantity: 1 },
          { name: 'Plat du jour', unitPrice: 5000, quantity: 1, departmentId: 'dep-cuisine' },
          { name: 'Inconnu', unitPrice: 100, quantity: 1, departmentId: 'dep-other-restaurant' },
        ],
      } as never,
      CASHIER_ID,
    );

    const [saved] = saleManagerRepo.save!.mock.calls[0] as [{ items: object[] }];
    expect(saved.items.map((item) => item)).toEqual([
      expect.objectContaining({ departmentId: 'dep-cuisine', departmentName: 'Cuisine' }),
      expect.objectContaining({ departmentId: 'dep-bar', departmentName: 'Bar' }),
      expect.objectContaining({ departmentId: null, departmentName: null }),
      expect.objectContaining({ departmentId: 'dep-cuisine', departmentName: 'Cuisine' }),
      expect.objectContaining({ departmentId: null, departmentName: null }),
    ]);
  });

  it('decrements the linked stock item by quantity × stockQuantityPerSale and records a movement', async () => {
    menuItemRepository.find!.mockResolvedValue([
      { id: 'menu-1', stockItemId: 'stock-1', stockQuantityPerSale: 2 },
    ]);
    stockItemManagerRepo
      .findOneOrFail!.mockResolvedValueOnce({
        id: 'stock-1',
        quantityOnHand: 20,
        alertThreshold: 5,
        name: 'Poulet',
        unit: 'kg',
      })
      .mockResolvedValueOnce({
        id: 'stock-1',
        quantityOnHand: 14,
        alertThreshold: 5,
        name: 'Poulet',
        unit: 'kg',
      });

    const dto = {
      clientId: 'sale-1',
      tableLabel: '4',
      total: 15000,
      printedAt: new Date().toISOString(),
      items: [{ menuItemId: 'menu-1', name: 'Tawouk', unitPrice: 5000, quantity: 3 }],
    } as never;

    const sale = await salesService.create(dto, CASHIER_ID);

    expect(sale).toEqual(expect.objectContaining({ id: 'sale-1' }));
    expect(stockItemManagerRepo.increment).toHaveBeenCalledWith(
      { id: 'stock-1', restaurantId: RESTAURANT_A },
      'quantityOnHand',
      -6, // 3 × 2
    );
    expect(stockMovementManagerRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        restaurantId: RESTAURANT_A,
        stockItemId: 'stock-1',
        type: 'vente',
        quantity: 6,
        reason: null,
      }),
    );
    // 20 -> 14, both >= threshold(5): no crossing, no alert.
    expect(mailService.sendLowStockAlert).not.toHaveBeenCalled();
  });

  it('never blocks the sale when the deduction pushes stock negative, and still alerts', async () => {
    menuItemRepository.find!.mockResolvedValue([
      { id: 'menu-2', stockItemId: 'stock-2', stockQuantityPerSale: 1 },
    ]);
    stockItemManagerRepo
      .findOneOrFail!.mockResolvedValueOnce({
        id: 'stock-2',
        quantityOnHand: 3,
        alertThreshold: 0,
        name: 'Frites',
        unit: 'kg',
      })
      .mockResolvedValueOnce({
        id: 'stock-2',
        quantityOnHand: -2,
        alertThreshold: 0,
        name: 'Frites',
        unit: 'kg',
      });
    usersService.findAllScoped.mockResolvedValue([{ email: 'owner@example.com' } as never]);

    const dto = {
      clientId: 'sale-2',
      tableLabel: '5',
      total: 10000,
      printedAt: new Date().toISOString(),
      items: [{ menuItemId: 'menu-2', name: 'Frites', unitPrice: 2000, quantity: 5 }],
    } as never;

    await expect(salesService.create(dto, CASHIER_ID)).resolves.toEqual(
      expect.objectContaining({ id: 'sale-1' }),
    );

    expect(stockItemManagerRepo.increment).toHaveBeenCalledWith(
      { id: 'stock-2', restaurantId: RESTAURANT_A },
      'quantityOnHand',
      -5,
    );
    expect(stockMovementManagerRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ stockItemId: 'stock-2', type: 'vente', quantity: 5 }),
    );
    // 3 -> -2, crossed below threshold(0): alert fires.
    expect(mailService.sendLowStockAlert).toHaveBeenCalledWith(
      'owner@example.com',
      expect.objectContaining({ itemName: 'Frites', quantityOnHand: -2 }),
    );
  });

  it('is a no-op for a sale with no stock-linked items — restaurants with nothing tracked are unaffected', async () => {
    const dto = {
      clientId: 'sale-3',
      tableLabel: '6',
      total: 3000,
      printedAt: new Date().toISOString(),
      items: [{ name: 'Boisson maison', unitPrice: 1000, quantity: 3 }], // no menuItemId at all
    } as never;

    await expect(salesService.create(dto, CASHIER_ID)).resolves.toEqual(
      expect.objectContaining({ id: 'sale-1' }),
    );

    expect(menuItemRepository.find).not.toHaveBeenCalled();
    expect(stockItemManagerRepo.increment).not.toHaveBeenCalled();
    expect(stockMovementManagerRepo.save).not.toHaveBeenCalled();
  });

  it('records the payment method chosen at the till', async () => {
    const dto = {
      clientId: 'sale-4',
      tableLabel: 'VIP A',
      total: 2000,
      paymentMethod: PAYMENT_METHOD.MOBILE_MONEY,
      printedAt: new Date().toISOString(),
      items: [{ name: 'Coca', unitPrice: 1000, quantity: 2 }],
    } as never;

    await salesService.create(dto, CASHIER_ID);

    expect(saleManagerRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({ paymentMethod: PAYMENT_METHOD.MOBILE_MONEY }),
    );
  });

  it('never dates a sale in the future (phone with a wrong clock or timezone)', async () => {
    const before = Date.now();
    const dto = {
      clientId: 'sale-5',
      tableLabel: '2',
      total: 1000,
      printedAt: new Date(before + 8 * 60 * 60 * 1000).toISOString(), // 8 h ahead
      items: [{ name: 'Coca', unitPrice: 1000, quantity: 1 }],
    } as never;

    await salesService.create(dto, CASHIER_ID);

    const [created] = saleManagerRepo.create!.mock.calls[0] as [{ printedAt: Date }];
    expect(created.printedAt.getTime()).toBeLessThanOrEqual(Date.now());
    expect(created.printedAt.getTime()).toBeGreaterThanOrEqual(before);
  });

  describe('table closing on payment', () => {
    const tableSale = (tableId: string) =>
      ({
        clientId: `sale-${tableId}`,
        tableId,
        tableLabel: tableId,
        total: 1000,
        printedAt: new Date().toISOString(),
        items: [{ name: 'Coca', unitPrice: 1000, quantity: 1 }],
      }) as never;

    it('frees a real table and clears its order', async () => {
      tableRepository.findOne!.mockResolvedValue({ id: 't3', restaurantId: RESTAURANT_A });
      tableManagerRepo.findOne!.mockResolvedValue({ id: 't3', isVirtual: false });

      await salesService.create(tableSale('t3'), CASHIER_ID);

      expect(orderItemManagerRepo.delete).toHaveBeenCalledWith({
        restaurantId: RESTAURANT_A,
        tableId: 't3',
      });
      expect(tableManagerRepo.update).toHaveBeenCalledWith(
        { id: 't3', restaurantId: RESTAURANT_A },
        { etat: 'libre' },
      );
      expect(tableManagerRepo.softDelete).not.toHaveBeenCalled();
    });

    it('closes (soft-deletes) a virtual table instead of freeing it', async () => {
      tableRepository.findOne!.mockResolvedValue({ id: 'v1', restaurantId: RESTAURANT_A });
      tableManagerRepo.findOne!.mockResolvedValue({ id: 'v1', isVirtual: true });

      await salesService.create(tableSale('v1'), CASHIER_ID);

      expect(orderItemManagerRepo.delete).toHaveBeenCalledWith({
        restaurantId: RESTAURANT_A,
        tableId: 'v1',
      });
      expect(tableManagerRepo.softDelete).toHaveBeenCalledWith({
        id: 'v1',
        restaurantId: RESTAURANT_A,
      });
      expect(tableManagerRepo.update).not.toHaveBeenCalled();
    });

    it('still records a sale replayed after its virtual table was closed', async () => {
      tableRepository.findOne!.mockResolvedValue({ id: 'v1', deletedAt: new Date() });
      tableManagerRepo.findOne!.mockResolvedValue(null);

      await expect(salesService.create(tableSale('v1'), CASHIER_ID)).resolves.toEqual(
        expect.objectContaining({ id: 'sale-1' }),
      );
      expect(tableRepository.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ withDeleted: true }),
      );
      expect(tableManagerRepo.update).not.toHaveBeenCalled();
      expect(tableManagerRepo.softDelete).not.toHaveBeenCalled();
    });
  });

  it('keeps the date of a sale sent late from the offline queue', async () => {
    const printedAt = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(); // 3 h ago
    const dto = {
      clientId: 'sale-6',
      tableLabel: '2',
      total: 1000,
      printedAt,
      items: [{ name: 'Coca', unitPrice: 1000, quantity: 1 }],
    } as never;

    await salesService.create(dto, CASHIER_ID);

    const [created] = saleManagerRepo.create!.mock.calls[0] as [{ printedAt: Date }];
    expect(created.printedAt.toISOString()).toBe(printedAt);
  });

  describe('getStats', () => {
    const period = { from: '2026-10-06T00:00:00.000', to: '2026-10-06T23:59:59.999' };

    it("aggregates the period's sales", async () => {
      saleRepository.find!.mockResolvedValue([
        { total: 10000, tableId: 't1', serverName: 'Aïcha', paymentMethod: PAYMENT_METHOD.CASH },
        { total: 6000, tableId: 't2', serverName: 'Marc', paymentMethod: PAYMENT_METHOD.CARD },
        { total: 5000, tableId: null, serverName: 'Aïcha', paymentMethod: PAYMENT_METHOD.CASH },
      ]);

      const stats = await salesService.getStats(period);

      const [findOptions] = saleRepository.find!.mock.calls[0] as [
        { where: { restaurantId: string } },
      ];
      expect(findOptions.where.restaurantId).toBe(RESTAURANT_A);
      expect(stats).toEqual({
        revenue: 21000,
        orderCount: 3,
        averageBasket: 7000,
        tablesServed: 2,
        paymentBreakdown: [
          { method: PAYMENT_METHOD.CASH, amount: 15000 },
          { method: PAYMENT_METHOD.MOBILE_MONEY, amount: 0 },
          { method: PAYMENT_METHOD.CARD, amount: 6000 },
        ],
        serverRanking: [
          { name: 'Aïcha', orderCount: 2, totalAmount: 15000 },
          { name: 'Marc', orderCount: 1, totalAmount: 6000 },
        ],
        totalExpenses: 0,
        expenseCount: 0,
        netRevenue: 21000,
        departmentBreakdown: [],
      });
    });

    it('breaks revenue down by department, highest first, merging a renamed department', async () => {
      saleRepository.find!.mockResolvedValue([]);
      departmentRows.push(
        { departmentId: 'dep-bar', name: 'Bar', amount: '4000' },
        { departmentId: null, name: null, amount: '500' },
        { departmentId: 'dep-cuisine', name: 'Cuisine', amount: '6000' },
        { departmentId: 'dep-cuisine', name: 'Grill', amount: '1000' },
      );

      const stats = await salesService.getStats(period);

      expect(stats.departmentBreakdown).toEqual([
        { departmentId: 'dep-cuisine', name: 'Cuisine', amount: 7000 },
        { departmentId: 'dep-bar', name: 'Bar', amount: 4000 },
        { departmentId: null, name: 'Sans département', amount: 500 },
      ]);
    });

    it("subtracts the period's expenses from revenue", async () => {
      saleRepository.find!.mockResolvedValue([
        { total: 10000, tableId: 't1', serverName: 'Aïcha', paymentMethod: PAYMENT_METHOD.CASH },
      ]);
      expensesService.sumForPeriod.mockResolvedValue({ total: 3500, count: 2 });

      const stats = await salesService.getStats(period);

      expect(expensesService.sumForPeriod).toHaveBeenCalledWith(
        new Date(period.from),
        new Date(period.to),
      );
      expect(stats.totalExpenses).toBe(3500);
      expect(stats.expenseCount).toBe(2);
      expect(stats.netRevenue).toBe(6500);
    });

    it('returns zeros for a period without sales', async () => {
      saleRepository.find!.mockResolvedValue([]);

      const stats = await salesService.getStats(period);

      expect(stats.revenue).toBe(0);
      expect(stats.averageBasket).toBe(0);
      expect(stats.serverRanking).toEqual([]);
      expect(stats.paymentBreakdown.every((entry) => entry.amount === 0)).toBe(true);
    });

    it('counts sales without a payment method or server separately', async () => {
      saleRepository.find!.mockResolvedValue([
        { total: 3000, tableId: 't1', serverName: null, paymentMethod: null },
      ]);

      const stats = await salesService.getStats(period);

      expect(stats.paymentBreakdown).toContainEqual({ method: null, amount: 3000 });
      expect(stats.serverRanking).toEqual([
        { name: 'Sans serveur', orderCount: 1, totalAmount: 3000 },
      ]);
    });

    it('rejects an empty or too long period', async () => {
      await expect(salesService.getStats({ from: period.to, to: period.from })).rejects.toThrow(
        BadRequestException,
      );
      await expect(
        salesService.getStats({ from: '2026-01-01T00:00:00.000', to: '2026-10-06T00:00:00.000' }),
      ).rejects.toThrow(BadRequestException);
      expect(saleRepository.find).not.toHaveBeenCalled();
    });
  });
});
