import { BadRequestException } from '@nestjs/common';
import { RecipesService } from './recipes.service';
import { StockItemKind } from '@shared/enums/stock-item-kind';

function build({
  items = [] as any[],
  ingredients = [] as any[],
  stockItems = [] as any[],
  portions = [] as any[],
}) {
  const transaction = jest.fn();
  const service = new RecipesService(
    {
      find: async ({ where }: any) =>
        ingredients.filter((line) => !where.menuItemId || line.menuItemId === where.menuItemId),
    } as never,
    {
      find: async ({ where }: any) =>
        portions.filter((p) => !where.baseMenuItemId || p.baseMenuItemId === where.baseMenuItemId),
    } as never,
    { find: async () => items, findOne: async ({ where }: any) => ({ id: where.id, name: 'Riz', restaurantId: 'r1' }) } as never,
    { find: async () => stockItems } as never,
    { transaction } as never,
    { getRestaurantIdOrThrow: () => 'r1' } as never,
  );
  return { service, transaction };
}

describe('RecipesService', () => {
  it('liste les plats de cuisine et non classés, pas les boissons', async () => {
    const bar = { name: 'Bar' };
    const cuisine = { name: 'Cuisine' };
    const { service } = build({
      items: [
        { id: 'riz', category: { department: cuisine } },
        { id: 'pizza', category: {} },
        { id: 'biere', category: { department: bar } },
        { id: 'jus-lie', stockItemId: 's1', category: {} },
        // Le département du plat l'emporte sur celui de sa catégorie.
        { id: 'cocktail', department: bar, category: { department: cuisine } },
        { id: 'biere-avec-recette', category: { department: bar } },
      ],
      ingredients: [{ menuItemId: 'biere-avec-recette', stockItem: null }],
    });

    const ids = (await service.findAll()).map((recipe) => recipe.menuItemId);

    expect(ids).toEqual(['riz', 'pizza', 'biere-avec-recette']);
  });

  const poulet = {
    menuItemId: 'entier',
    stockItemId: 's1',
    quantity: 1,
    unit: 'poulet',
    stockItem: { name: 'Poulet', unit: 'poulet' },
  };

  it('calcule les ingrédients d’une portion à partir de sa base', async () => {
    const { service } = build({
      items: [{ id: 'entier' }, { id: 'demi' }],
      ingredients: [poulet],
      portions: [
        { menuItemId: 'demi', baseMenuItemId: 'entier', factor: 0.5, baseMenuItem: { name: 'Poulet' } },
      ],
    });

    const demi = (await service.findAll()).find((recipe) => recipe.menuItemId === 'demi')!;

    expect(demi.portionOf).toEqual({ menuItemId: 'entier', name: 'Poulet', factor: 0.5 });
    expect(demi.ingredients.map((line) => line.quantity)).toEqual([0.5]);
  });

  it.each([
    ['lui-même', 'plat', []],
    ['une base sans recette', 'vide', []],
    ['un plat qui sert déjà de base', 'entier', [{ baseMenuItemId: 'plat', menuItem: {} }]],
  ])('refuse une portion : %s', async (_label, base, portions) => {
    const { service, transaction } = build({ ingredients: [poulet], portions });

    await expect(
      service.replace('plat', { ingredients: [], portionOf: { menuItemId: base, factor: 0.5 } }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('refuse un produit fini comme ingrédient', async () => {
    const { service, transaction } = build({
      stockItems: [{ id: 's1', name: 'Castel', unit: 'u', kind: StockItemKind.FINISHED }],
    });

    await expect(
      service.replace('plat', { ingredients: [{ stockItemId: 's1', quantity: 1, unit: 'u' }] }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(transaction).not.toHaveBeenCalled();
  });
});
