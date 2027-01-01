import { BadRequestException } from '@nestjs/common';
import { SalesService } from './sales.service';

/** getAnalytics only: the rest of SalesService is covered by sales.service.spec.ts. */
describe('SalesService.getAnalytics', () => {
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
  const query = {
    from: '2026-12-21T00:00:00.000Z',
    to: '2026-12-27T23:59:59.999Z',
    previousFrom: '2026-12-14T00:00:00.000Z',
    previousTo: '2026-12-20T23:59:59.999Z',
  };
  const at = new Date('2026-12-22T12:00:00.000Z');
  const sales = { find: jest.fn() };
  const saleItems = { createQueryBuilder: jest.fn() };
  const menuItems = { find: jest.fn() };
  const service = new SalesService(
    sales as never,
    saleItems as never,
    {} as never,
    {} as never,
    menuItems as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    { getRestaurantIdOrThrow: () => 'r1' } as never,
  );

  it('returns both periods, numeric totals per dish and the dishes never sold', async () => {
    sales.find.mockResolvedValueOnce([{ total: 3000, printedAt: at }]).mockResolvedValueOnce([]);
    saleItems.createQueryBuilder
      .mockReturnValueOnce(
        queryBuilder([{ menuItemId: 'a', name: 'Coca', quantity: '6', amount: '3000' }]),
      )
      .mockReturnValueOnce(queryBuilder([{ menuItemId: 'a' }]));
    menuItems.find.mockResolvedValue([
      { id: 'a', name: 'Coca', category: { name: 'Boissons' } },
      { id: 'b', name: 'Tarte', category: null },
    ]);

    await expect(service.getAnalytics(query)).resolves.toEqual({
      sales: [{ at, total: 3000 }],
      previousSales: [],
      products: [{ menuItemId: 'a', name: 'Coca', quantity: 6, amount: 3000 }],
      unsold: [{ menuItemId: 'b', name: 'Tarte', categoryName: null }],
    });
    expect(sales.find.mock.calls[0][0].where.restaurantId).toBe('r1');
  });

  it('refuses a reversed previous period', async () => {
    await expect(
      service.getAnalytics({ ...query, previousTo: '2026-12-01T00:00:00.000Z' }),
    ).rejects.toThrow(BadRequestException);
  });
});
