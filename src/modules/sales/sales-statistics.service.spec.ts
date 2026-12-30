import { BadRequestException } from '@nestjs/common';
import { SalesStatisticsService } from './sales-statistics.service';

describe('SalesStatisticsService.getProducts', () => {
  const queryBuilder = (rows: object[]) => {
    const builder: Record<string, jest.Mock> = { getRawMany: jest.fn().mockResolvedValue(rows) };
    for (const method of [
      'innerJoin',
      'select',
      'addSelect',
      'where',
      'andWhere',
      'groupBy',
      'addGroupBy',
    ]) {
      builder[method] = jest.fn(() => builder);
    }
    return builder;
  };
  const query = { from: '2026-12-30T00:00:00.000Z', to: '2026-12-30T23:59:59.999Z' };
  const setup = (rows: object[] = []) => {
    const builder = queryBuilder(rows);
    const service = new SalesStatisticsService(
      { createQueryBuilder: () => builder } as never,
      { getRestaurantIdOrThrow: () => 'r1' } as never,
    );
    return { builder, service };
  };

  it('returns numeric totals, highest amount first', async () => {
    const { builder, service } = setup([
      { menuItemId: 'a', name: 'Coca', quantity: '6', amount: '3000' },
      { menuItemId: null, name: 'Gâteau', quantity: '1', amount: '8000' },
    ]);

    await expect(service.getProducts(query)).resolves.toEqual([
      { menuItemId: null, name: 'Gâteau', quantity: 1, amount: 8000 },
      { menuItemId: 'a', name: 'Coca', quantity: 6, amount: 3000 },
    ]);
    expect(builder.where).toHaveBeenCalledWith('sale.restaurantId = :restaurantId', {
      restaurantId: 'r1',
    });
    expect(builder.andWhere).toHaveBeenCalledTimes(1); // the period only
  });

  it('filters by cashier and department', async () => {
    const { builder, service } = setup();

    await service.getProducts({ ...query, cashierId: 'c1', departmentId: 'd1' });

    expect(builder.andWhere).toHaveBeenCalledWith('sale.cashierId = :cashierId', {
      cashierId: 'c1',
    });
    expect(builder.andWhere).toHaveBeenCalledWith('item.departmentId = :departmentId', {
      departmentId: 'd1',
    });
  });

  it('selects the lines without department with "none"', async () => {
    const { builder, service } = setup();

    await service.getProducts({ ...query, departmentId: 'none' });

    expect(builder.andWhere).toHaveBeenCalledWith('item.departmentId IS NULL');
  });

  it('refuses a reversed period', async () => {
    const { service } = setup();

    await expect(service.getProducts({ ...query, to: '2026-12-01T00:00:00.000Z' })).rejects.toThrow(
      BadRequestException,
    );
  });
});
