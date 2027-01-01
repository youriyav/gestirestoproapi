import { BarConsumptionService } from './bar-consumption.service';
import { StockItemKind } from '@shared/enums/stock-item-kind';
import { formatStockQuantity, quantityTolerance, toStockQuantity } from '@shared/utils/units';

describe('BarConsumptionService', () => {
  const whisky = { unit: 'bouteille', containerVolumeCl: 70, kind: StockItemKind.FINISHED };
  const soda = { unit: 'unité', containerVolumeCl: null, kind: StockItemKind.FINISHED };
  const lime = { unit: 'kg', containerVolumeCl: null, kind: StockItemKind.INGREDIENT };
  const line = (menuItemId: string, stockItemId: string, quantity: number, unit: string, stockItem: object) => ({
    menuItemId,
    stockItemId,
    quantity,
    unit,
    stockItem,
  });

  const ingredients = { find: jest.fn() };
  const portions = { find: jest.fn() };
  const service = new BarConsumptionService(ingredients as never, portions as never);

  beforeEach(() => {
    jest.clearAllMocks();
    portions.find.mockResolvedValue([]);
    ingredients.find.mockResolvedValue([]);
  });

  it('returns the linked product without reading any recipe', async () => {
    const result = await service.componentsFor('r1', [
      { id: 'baby', stockItemId: 'chivas', stockQuantityPerSale: 0.028571 },
    ]);
    expect(result.get('baby')).toEqual([{ stockItemId: 'chivas', quantity: 0.028571 }]);
    expect(ingredients.find).not.toHaveBeenCalled();
  });

  it('takes the bar products of a cocktail, not its kitchen ingredients', async () => {
    ingredients.find.mockResolvedValue([
      line('coca', 'chivas', 4, 'cl', whisky),
      line('coca', 'soda', 1, 'unité', soda),
      line('coca', 'lime', 10, 'g', lime),
    ]);
    const result = await service.componentsFor('r1', [{ id: 'coca', stockItemId: null, stockQuantityPerSale: 1 }]);
    expect(result.get('coca')).toEqual([
      { stockItemId: 'chivas', quantity: 0.057143 },
      { stockItemId: 'soda', quantity: 1 },
    ]);
  });

  it('applies the portion factor to the base recipe', async () => {
    portions.find.mockResolvedValue([{ menuItemId: 'double', baseMenuItemId: 'coca', factor: 2 }]);
    ingredients.find.mockResolvedValue([line('coca', 'soda', 1, 'unité', soda)]);
    const result = await service.componentsFor('r1', [{ id: 'double', stockItemId: null, stockQuantityPerSale: 1 }]);
    expect(result.get('double')).toEqual([{ stockItemId: 'soda', quantity: 2 }]);
  });
});

describe('bottle quantities', () => {
  const bottle = { unit: 'bouteille', containerVolumeCl: 70 };

  it('converts a dose into a fraction of a bottle', () => {
    expect(toStockQuantity(2, 'cl', bottle)).toBe(0.028571);
    expect(toStockQuantity(40, 'ml', bottle)).toBe(0.057143);
    expect(toStockQuantity(1, 'g', bottle)).toBeNull();
  });

  it('shows bottles and centilitres, hiding rounding residue', () => {
    expect(formatStockQuantity(2 - 0.028571 - 0.057143, bottle)).toBe('1 bt + 64 cl');
    expect(formatStockQuantity(35 * 0.028571, bottle)).toBe('1 bt');
    expect(formatStockQuantity(-0.028571, bottle)).toBe('-2 cl');
    expect(formatStockQuantity(2.5, { unit: 'kg' })).toBe('2.5 kg');
  });

  it('tolerates half a centilitre on a bottle', () => {
    expect(quantityTolerance(bottle)).toBeCloseTo(0.5 / 70);
    expect(quantityTolerance({ unit: 'kg' })).toBe(1e-5);
  });
});
