import { FindOperator } from 'typeorm';
import { orderedAtFromClientId, RecipeConsumptionService } from './recipe-consumption.service';
import { RecipePortion } from './entities/recipe-portion.entity';
import { RecipeIngredient } from './entities/recipe-ingredient.entity';
import { MenuItem } from '../menu/entities/menu-item.entity';
import { Table } from '../tables/entities/table.entity';
import { Sale } from '../sales/entities/sale.entity';
import { StockItem } from '../stock/entities/stock-item.entity';
import { StockMovement } from '../stock/entities/stock-movement.entity';
import { StockMovementType } from '@shared/enums/stock-movement-type';

const restaurantId = 'r1';
const tableId = 't1';
const dish = 'riz-sauce';

/** Stock et mouvements en mémoire : riz suivi en kg, recette de 150 g par portion. */
function build() {
  const stock: Record<string, number> = { riz: 10, huile: 5 };
  const movements: any[] = [];
  let recipe = [
    { menuItemId: dish, stockItemId: 'riz', quantity: 150, unit: 'g', stockItem: { unit: 'kg' } },
    { menuItemId: dish, stockItemId: 'huile', quantity: 2, unit: 'cl', stockItem: { unit: 'L' } },
  ];
  let paidAt: Date | null = null;
  let portion: { baseMenuItemId: string; factor: number } | null = null;

  const repositories = new Map<unknown, unknown>([
    [RecipePortion, { findOne: async () => portion }],
    [
      RecipeIngredient,
      {
        find: async ({ where }: { where: { menuItemId: string } }) =>
          recipe.filter((line) => line.menuItemId === where.menuItemId),
      },
    ],
    [MenuItem, { findOne: async () => ({ name: 'Riz sauce' }) }],
    [Table, { findOne: async () => ({ id: tableId }) }],
    [
      Sale,
      {
        findOne: async ({ where }: { where: { printedAt: FindOperator<Date> } }) =>
          paidAt && paidAt >= where.printedAt.value ? { id: 'sale' } : null,
      },
    ],
    [StockItem, { findOne: async () => ({ id: 'x' }) }],
    [
      StockMovement,
      {
        find: async () => movements.filter((m) => m.tableId === tableId && !m.settledAt),
        update: async (_where: unknown, data: { settledAt: Date }) =>
          movements.filter((m) => m.tableId === tableId && !m.settledAt).forEach((m) => Object.assign(m, data)),
      },
    ],
  ]);
  const manager = { getRepository: (entity: unknown) => repositories.get(entity) };
  const dataSource = { transaction: (cb: (m: unknown) => unknown) => cb(manager) };
  const stockService = {
    applyMovement: jest.fn(async (_m: unknown, p: any) => {
      stock[p.stockItemId] += (p.type === StockMovementType.VENTE ? -1 : 1) * p.quantity;
      movements.push({ ...p });
      return { movement: p, alert: { crossedBelowThreshold: false } };
    }),
    sendLowStockAlertsIfNeeded: jest.fn(),
  };
  const service = new RecipeConsumptionService(dataSource as never, stockService as never);

  return {
    service,
    stock,
    movements,
    order: (delta: number, orderedAt: Date | null = null) =>
      service.applyOrderDelta({ restaurantId, tableId, menuItemId: dish, delta, orderedAt }),
    pay: (quantity: number, table: string | null = tableId) =>
      service.settleForSale(manager as never, {
        restaurantId,
        tableId: table,
        lines: [{ menuItemId: dish, quantity }],
      }),
    setRecipe: (lines: typeof recipe) => (recipe = lines),
    setPortion: (value: typeof portion) => (portion = value),
    setPaidAt: (date: Date) => (paidAt = date),
  };
}

describe('RecipeConsumptionService', () => {
  it('sort les ingrédients à la commande, convertis dans l’unité du produit', async () => {
    const { order, stock } = build();
    await order(2);
    expect(stock.riz).toBeCloseTo(9.7);
    expect(stock.huile).toBeCloseTo(4.96);
  });

  it('remet au stock au retrait, puis ne décompte pas une seconde fois au paiement', async () => {
    const { order, pay, stock } = build();
    await order(2);
    await order(-1);
    expect(stock.riz).toBeCloseTo(9.85);
    await pay(1);
    expect(stock.riz).toBeCloseTo(9.85);
  });

  it('au paiement, sort seulement les portions non décomptées à la commande', async () => {
    const { order, pay, stock } = build();
    await order(1);
    await pay(3);
    expect(stock.riz).toBeCloseTo(9.55);
  });

  it('vente sans table : tout sort au paiement', async () => {
    const { pay, stock } = build();
    await pay(2, null);
    expect(stock.riz).toBeCloseTo(9.7);
  });

  it('« Vider » remet tout ce qui était ouvert', async () => {
    const { order, service, stock } = build();
    await order(3);
    await service.releaseTable(restaurantId, tableId);
    expect(stock.riz).toBeCloseTo(10);
    expect(stock.huile).toBeCloseTo(5);
  });

  it('un retrait ne remet jamais plus que ce qui a été consommé', async () => {
    const { order, stock } = build();
    await order(1);
    await order(-4);
    expect(stock.riz).toBeCloseTo(10);
  });

  it('remet ce qui a réellement été consommé même si la recette a changé', async () => {
    const { order, setRecipe, stock } = build();
    await order(2);
    setRecipe([
      { menuItemId: dish, stockItemId: 'riz', quantity: 500, unit: 'g', stockItem: { unit: 'kg' } },
    ]);
    await order(-2);
    expect(stock.riz).toBeCloseTo(10);
    expect(stock.huile).toBeCloseTo(5);
  });

  it('ignore un ajout hors ligne arrivé après le paiement, pas une nouvelle commande', async () => {
    const { order, setPaidAt, stock } = build();
    setPaidAt(new Date('2026-01-01T12:00:00Z'));
    await order(1, new Date('2026-01-01T11:59:00Z'));
    expect(stock.riz).toBe(10);
    await order(1, new Date('2026-01-01T12:05:00Z'));
    expect(stock.riz).toBeCloseTo(9.85);
  });

  it('une portion sort la recette de sa base × coefficient, sans double décompte', async () => {
    const { order, pay, setPortion, setRecipe, stock } = build();
    setRecipe([{ menuItemId: 'entier', stockItemId: 'riz', quantity: 1, unit: 'kg', stockItem: { unit: 'kg' } }]);
    setPortion({ baseMenuItemId: 'entier', factor: 0.5 });

    await order(3);
    expect(stock.riz).toBeCloseTo(8.5);
    await order(-1);
    expect(stock.riz).toBeCloseTo(9);
    await pay(2);
    expect(stock.riz).toBeCloseTo(9);
  });

  it('lit l’heure de l’ajout dans la clé du mobile', () => {
    const date = new Date('2026-01-01T12:00:00Z');
    expect(orderedAtFromClientId(`orderitem-abc-def-${date.getTime() * 1000}`)).toEqual(date);
    expect(orderedAtFromClientId('autre-format')).toBeNull();
  });
});
