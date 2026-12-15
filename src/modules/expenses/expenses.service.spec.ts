import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { ExpensesService } from './expenses.service';
import { Expense } from './entities/expense.entity';
import { TenantContextService } from '@shared/tenant-context/tenant-context.service';

type MockRepository<T = any> = Partial<Record<keyof Repository<T>, jest.Mock>>;

const RESTAURANT_A = 'restaurant-a';
const CASHIER_ID = 'cashier-1';

describe('ExpensesService', () => {
  let service: ExpensesService;
  let repo: MockRepository<Expense>;

  beforeEach(async () => {
    repo = {
      findOne: jest.fn().mockResolvedValue(null),
      findAndCount: jest.fn().mockResolvedValue([[], 0]),
      create: jest.fn((data: unknown) => data),
      save: jest.fn((data: unknown) => Promise.resolve({ id: 'expense-1', ...(data as object) })),
      softDelete: jest.fn(),
      sum: jest.fn().mockResolvedValue(null),
      count: jest.fn().mockResolvedValue(0),
    };
    const tenantContext = { getRestaurantIdOrThrow: jest.fn().mockReturnValue(RESTAURANT_A) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ExpensesService,
        {
          provide: getRepositoryToken(Expense),
          useValue: { ...repo, metadata: { name: 'Expense' } },
        },
        { provide: TenantContextService, useValue: tenantContext },
      ],
    }).compile();

    service = module.get(ExpensesService);
  });

  const dto = {
    clientId: 'expense-1',
    amount: 5000,
    reason: 'Achat de gaz',
    spentAt: '2025-01-10T10:00:00.000Z',
  };

  describe('create', () => {
    it("records the expense in the caller's restaurant, for the calling cashier", async () => {
      const expense = await service.create(dto, CASHIER_ID);

      expect(repo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          restaurantId: RESTAURANT_A,
          cashierId: CASHIER_ID,
          clientId: 'expense-1',
          amount: 5000,
          reason: 'Achat de gaz',
          spentAt: new Date(dto.spentAt),
        }),
      );
      expect(expense.id).toBe('expense-1');
    });

    it('returns the existing row when the same clientId is sent again', async () => {
      const existing = { id: 'expense-0', ...dto };
      repo.findOne!.mockResolvedValue(existing);

      const expense = await service.create(dto, CASHIER_ID);

      expect(repo.findOne).toHaveBeenCalledWith({
        where: { restaurantId: RESTAURANT_A, clientId: 'expense-1' },
      });
      expect(repo.save).not.toHaveBeenCalled();
      expect(expense).toBe(existing);
    });

    it('caps a device timestamp set in the future', async () => {
      await service.create({ ...dto, spentAt: '2999-01-01T00:00:00.000Z' }, CASHIER_ID);

      const [saved] = repo.save!.mock.calls[0] as [Expense];
      expect(saved.spentAt.getTime()).toBeLessThanOrEqual(Date.now());
    });
  });

  describe('findAll', () => {
    it('filters by restaurant, day and cashier, and returns the total amount', async () => {
      repo.findAndCount!.mockResolvedValue([[{ id: 'e1', amount: 2000 }], 1]);
      repo.sum!.mockResolvedValue(2000);

      const result = await service.findAll({ date: '2026-12-10', cashierId: CASHIER_ID });

      const [options] = repo.findAndCount!.mock.calls[0] as [
        { where: { restaurantId: string; cashierId: string } },
      ];
      expect(options.where.restaurantId).toBe(RESTAURANT_A);
      expect(options.where.cashierId).toBe(CASHIER_ID);
      expect(result.meta).toEqual({
        total: 1,
        page: 1,
        limit: 50,
        totalPages: 1,
        totalAmount: 2000,
      });
    });

    it('filters by period (from/to) over `date`, for both the list and the total', async () => {
      repo.findAndCount!.mockResolvedValue([[], 0]);
      repo.sum!.mockResolvedValue(null);
      const from = '2026-12-07T23:00:00.000Z';
      const to = '2026-12-14T22:59:59.999Z';

      const result = await service.findAll({ from, to, date: '2026-12-10' });

      const [options] = repo.findAndCount!.mock.calls[0] as [
        { where: { spentAt: { value: Date[] } } },
      ];
      expect(options.where.spentAt.value).toEqual([new Date(from), new Date(to)]);
      const [, sumWhere] = repo.sum!.mock.calls[0] as [string, { spentAt: { value: Date[] } }];
      expect(sumWhere.spentAt.value).toEqual([new Date(from), new Date(to)]);
      expect(result.meta.totalAmount).toBe(0);
    });
  });

  describe('sumForPeriod', () => {
    it("sums the restaurant's expenses, 0 when there are none", async () => {
      expect(await service.sumForPeriod(new Date(), new Date())).toEqual({ total: 0, count: 0 });

      repo.sum!.mockResolvedValue(7500);
      repo.count!.mockResolvedValue(3);
      expect(await service.sumForPeriod(new Date(), new Date())).toEqual({ total: 7500, count: 3 });

      const [, where] = repo.sum!.mock.calls[0] as [string, { restaurantId: string }];
      expect(where.restaurantId).toBe(RESTAURANT_A);
    });
  });

  describe('remove', () => {
    it("404s on an expense outside the caller's restaurant", async () => {
      repo.findOne!.mockResolvedValue(null);

      await expect(service.remove('other')).rejects.toThrow(NotFoundException);
      expect(repo.softDelete).not.toHaveBeenCalled();
    });

    it('soft-deletes an expense of the restaurant', async () => {
      repo.findOne!.mockResolvedValue({ id: 'e1', restaurantId: RESTAURANT_A });

      await service.remove('e1');

      expect(repo.softDelete).toHaveBeenCalledWith({ id: 'e1', restaurantId: RESTAURANT_A });
    });
  });
});
