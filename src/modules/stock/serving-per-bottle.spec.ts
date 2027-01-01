import { MenuItemsService } from '../menu/menu-items.service';
import { StockService } from './stock.service';

// Whisky de 70 cl détaillé en 18 shots : les deux calculs qui en dépendent.
const whisky = { id: 'w', containerVolumeCl: 70, servingMeasureId: 'shot', servingsPerBottle: 18 };

describe('dose d\'une bouteille comptée en mesures', () => {
  const menu = Object.create(MenuItemsService.prototype) as {
    servingQuantity(cl: number, item: unknown): number;
  };

  it('sort exactement 1/18 pour un shot, même arrondi à 3,89 cl', () => {
    expect(menu.servingQuantity(3.89, whisky)).toBe(0.055556);
    expect(menu.servingQuantity(7.78, whisky)).toBe(0.111111);
  });

  it('garde les cl pour une autre dose ou sans nombre saisi', () => {
    expect(menu.servingQuantity(2, whisky)).toBe(0.028571);
    expect(menu.servingQuantity(3.89, { ...whisky, servingsPerBottle: null })).toBe(0.055571);
  });
});

describe('articles liés quand le nombre de mesures change', () => {
  const query = jest.fn();
  const service = Object.create(StockService.prototype) as {
    dataSource: unknown;
    updateServings(before: unknown, next: unknown): Promise<void>;
  };
  service.dataSource = {
    query,
    getRepository: () => ({ findOne: jest.fn().mockResolvedValue({ id: 'shot', volumeCl: 4 }) }),
  };
  const next = { volume: 70, measureId: 'shot', perBottle: 18 };

  const updates = async (before: unknown, cl: string) => {
    query.mockReset().mockResolvedValueOnce([{ id: 'dish', stock_serving_cl: cl }]);
    await service.updateServings(before, next);
    return query.mock.calls[1][1];
  };

  it('un article « Shot 4 cl » devient 1 shot', async () => {
    const before = { ...whisky, servingMeasureId: null, servingsPerBottle: null };
    expect(await updates(before, '4.00')).toEqual(['dish', 3.89, 0.055556]);
  });

  it('1 shot reste 1 shot quand la bouteille passe de 20 à 18', async () => {
    expect(await updates({ ...whisky, servingsPerBottle: 20 }, '3.50')).toEqual(['dish', 3.89, 0.055556]);
  });

  it('une autre dose garde ses cl', async () => {
    expect(await updates(whisky, '2.00')).toEqual(['dish', 2, 0.028571]);
  });
});
