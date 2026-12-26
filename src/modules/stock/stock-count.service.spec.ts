import { StockCountService } from './stock-count.service';
import { StockItem } from './entities/stock-item.entity';
import { StockMovementType } from '@shared/enums/stock-movement-type';

describe('StockCountService', () => {
  const theoretical: Record<string, number> = { manque: 9.85, surplus: 2, juste: 4 };
  const manager = {
    getRepository: (entity: unknown) =>
      entity === StockItem
        ? {
            findOne: async ({ where }: { where: { id: string } }) => ({
              id: where.id,
              quantityOnHand: theoretical[where.id],
            }),
          }
        : { create: (data: unknown) => data, save: async (data: unknown) => data },
  };
  const stockService = {
    applyMovement: jest.fn().mockResolvedValue({ alert: {} }),
    sendLowStockAlertsIfNeeded: jest.fn(),
  };
  const service = new StockCountService(
    {} as never,
    { transaction: (cb: (m: unknown) => unknown) => cb(manager) } as never,
    stockService as never,
    { getRestaurantIdOrThrow: () => 'r1', getUserId: () => 'u1' } as never,
  );

  it('corrige le manque en perte, le surplus en ajustement, et rien quand le compte est juste', async () => {
    const count = await service.create({
      lines: [
        { stockItemId: 'manque', countedQuantity: 9.8 },
        { stockItemId: 'surplus', countedQuantity: 2.5 },
        { stockItemId: 'juste', countedQuantity: 4 },
      ],
    });

    expect(stockService.applyMovement).toHaveBeenCalledTimes(2);
    expect(stockService.applyMovement).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({ stockItemId: 'manque', type: StockMovementType.PERTE, quantity: 0.05 }),
    );
    expect(stockService.applyMovement).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({ stockItemId: 'surplus', type: StockMovementType.AJUSTEMENT, quantity: 0.5 }),
    );
    expect(count.lines.map((line) => line.difference)).toEqual([0, -0.05, 0.5]);
  });
});
