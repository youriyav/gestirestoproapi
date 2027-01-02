import { StockMovementType } from '@shared/enums/stock-movement-type';
import { StockService } from './stock.service';

describe('StockService.findLevels', () => {
  const item = { id: 's1', unit: 'kg', alertThreshold: 2, quantityOnHand: 5 };
  const items = {
    findOne: jest.fn().mockResolvedValue(item),
    metadata: { name: 'StockItem' },
  };
  const at = new Date();
  const movements = {
    find: jest
      .fn()
      .mockResolvedValue(
        Object.values(StockMovementType).map((type) => ({ type, quantity: 1, createdAt: at })),
      ),
  };
  const service = new StockService(
    items as never,
    movements as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    { getRestaurantIdOrThrow: () => 'r1' } as never,
  );

  it('signs each movement by its type', async () => {
    const result = await service.findLevels('s1', new Date().toISOString());

    const signs = Object.fromEntries(
      Object.values(StockMovementType).map((type, i) => [type, result.movements[i].delta]),
    );
    expect(signs).toEqual({
      vente: -1,
      perte: -1,
      attribution: -1,
      reception: 1,
      ajustement: 1,
      retour: 1,
    });
    expect(result).toMatchObject({ unit: 'kg', alertThreshold: 2, quantityOnHand: 5 });
  });

  it('refuses a range that is too long', async () => {
    await expect(service.findLevels('s1', '2020-01-01T00:00:00.000Z')).rejects.toThrow();
  });
});
