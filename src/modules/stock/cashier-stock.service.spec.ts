import { BadRequestException, NotFoundException } from '@nestjs/common';
import { CashierStockService } from './cashier-stock.service';
import { CashierStock } from './entities/cashier-stock.entity';
import { CashierStockMovement } from './entities/cashier-stock-movement.entity';
import { StockItem } from './entities/stock-item.entity';
import { User } from '@modules/users/users.entity';
import { StockMovementType } from '@shared/enums/stock-movement-type';
import { USER_ROLES } from '@shared/enums/user-roles';

const RESTAURANT = 'restaurant-a';
const CASHIER = 'cashier-1';
const ITEM = 'stock-1';
const OWNER = 'owner-1';

describe('CashierStockService', () => {
  let service: CashierStockService;
  let userRepo: { findOne: jest.Mock };
  let itemRepo: { findOne: jest.Mock };
  let balanceManagerRepo: { findOne: jest.Mock; find?: jest.Mock };
  let movementManagerRepo: { create: jest.Mock; save: jest.Mock };
  let manager: { getRepository: jest.Mock; query: jest.Mock };
  let stockService: { applyMovement: jest.Mock; sendLowStockAlertsIfNeeded: jest.Mock };
  let balanceRepository: { find: jest.Mock; findOneOrFail: jest.Mock };

  beforeEach(() => {
    userRepo = { findOne: jest.fn().mockResolvedValue({ id: CASHIER, role: USER_ROLES.CASHIER }) };
    itemRepo = { findOne: jest.fn().mockResolvedValue({ id: ITEM }) };
    balanceManagerRepo = { findOne: jest.fn() };
    movementManagerRepo = {
      create: jest.fn((data: unknown) => data),
      save: jest.fn().mockResolvedValue(undefined),
    };
    manager = {
      getRepository: jest.fn((entity: unknown) => {
        if (entity === User) return userRepo;
        if (entity === StockItem) return itemRepo;
        if (entity === CashierStock) return balanceManagerRepo;
        if (entity === CashierStockMovement) return movementManagerRepo;
        throw new Error('unexpected entity');
      }),
      query: jest.fn().mockResolvedValue(undefined),
    };
    stockService = {
      applyMovement: jest
        .fn()
        .mockResolvedValue({ movement: {}, alert: { crossedBelowThreshold: false } }),
      sendLowStockAlertsIfNeeded: jest.fn().mockResolvedValue(undefined),
    };
    balanceRepository = {
      find: jest.fn(),
      findOneOrFail: jest.fn().mockResolvedValue({
        cashierId: CASHIER,
        stockItemId: ITEM,
        quantity: 10,
        cashier: { first_name: 'Awa', last_name: 'Diop' },
        stockItem: { name: 'Coca', unit: 'bouteille' },
      }),
    };
    const dataSource = { transaction: jest.fn((cb: (m: unknown) => unknown) => cb(manager)) };
    const tenantContext = {
      getRestaurantIdOrThrow: jest.fn().mockReturnValue(RESTAURANT),
      getUserId: jest.fn().mockReturnValue(OWNER),
    };
    service = new CashierStockService(
      balanceRepository as never,
      {} as never,
      dataSource as never,
      stockService as never,
      tenantContext as never,
    );
  });

  it('allocate: takes the quantity out of the central stock and adds it to the cashier', async () => {
    const result = await service.allocate({ cashierId: CASHIER, stockItemId: ITEM, quantity: 10 });

    expect(stockService.applyMovement).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({
        type: StockMovementType.ATTRIBUTION,
        quantity: 10,
        stockItemId: ITEM,
      }),
    );
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO "cashier_stock"'),
      [RESTAURANT, CASHIER, ITEM, 10],
    );
    expect(movementManagerRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'attribution', quantity: 10, createdByUserId: OWNER }),
    );
    expect(result).toEqual(
      expect.objectContaining({ cashierName: 'Awa Diop', name: 'Coca', quantity: 10 }),
    );
  });

  it('allocate: refuses a user who is not a cashier of this restaurant', async () => {
    userRepo.findOne.mockResolvedValue({ id: CASHIER, role: USER_ROLES.SERVER });
    await expect(
      service.allocate({ cashierId: CASHIER, stockItemId: ITEM, quantity: 1 }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(stockService.applyMovement).not.toHaveBeenCalled();
  });

  it('returnToCentral: puts the quantity back in the central stock and takes it from the cashier', async () => {
    balanceManagerRepo.findOne.mockResolvedValue({ quantity: 8 });

    await service.returnToCentral({ cashierId: CASHIER, stockItemId: ITEM, quantity: 3 });

    expect(stockService.applyMovement).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({ type: StockMovementType.RETOUR, quantity: 3 }),
    );
    expect(manager.query).toHaveBeenCalledWith(expect.any(String), [RESTAURANT, CASHIER, ITEM, -3]);
  });

  it('returnToCentral: refuses to return more than the cashier holds', async () => {
    balanceManagerRepo.findOne.mockResolvedValue({ quantity: 2 });

    await expect(
      service.returnToCentral({ cashierId: CASHIER, stockItemId: ITEM, quantity: 3 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(stockService.applyMovement).not.toHaveBeenCalled();
  });

  it("deductForSale: lowers the seller's allocation (even below zero) and never touches the central stock", async () => {
    await service.deductForSale(manager as never, {
      restaurantId: RESTAURANT,
      cashierId: CASHIER,
      saleId: 'sale-1',
      deductions: [{ stockItemId: ITEM, quantity: 20 }],
    });

    expect(manager.query).toHaveBeenCalledWith(expect.any(String), [
      RESTAURANT,
      CASHIER,
      ITEM,
      -20,
    ]);
    expect(movementManagerRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'vente', quantity: 20, saleId: 'sale-1' }),
    );
    expect(stockService.applyMovement).not.toHaveBeenCalled();
  });

  describe('réinitialisation et modification', () => {
    it('resetBalance: remet le solde au stock central et à 0', async () => {
      balanceManagerRepo.findOne.mockResolvedValue({ quantity: 6 });

      await service.resetBalance({ cashierId: CASHIER, stockItemId: ITEM });

      expect(stockService.applyMovement).toHaveBeenCalledWith(
        manager,
        expect.objectContaining({ type: StockMovementType.RETOUR, quantity: 6 }),
      );
      expect(manager.query).toHaveBeenCalledWith(expect.any(String), [RESTAURANT, CASHIER, ITEM, -6]);
      expect(movementManagerRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'retour', quantity: 6, reason: 'Réinitialisation' }),
      );
    });

    it('resetBalance: un solde négatif revient à 0 sans toucher au stock central', async () => {
      balanceManagerRepo.findOne.mockResolvedValue({ quantity: -2 });

      await service.resetBalance({ cashierId: CASHIER, stockItemId: ITEM });

      expect(stockService.applyMovement).not.toHaveBeenCalled();
      expect(manager.query).toHaveBeenCalledWith(expect.any(String), [RESTAURANT, CASHIER, ITEM, 2]);
    });

    it('resetBalance: rien à faire sur une ligne déjà à 0 ou absente', async () => {
      balanceManagerRepo.findOne.mockResolvedValue(null);

      await service.resetBalance({ cashierId: CASHIER, stockItemId: ITEM });

      expect(stockService.applyMovement).not.toHaveBeenCalled();
      expect(manager.query).not.toHaveBeenCalled();
      expect(movementManagerRepo.save).not.toHaveBeenCalled();
    });

    it('setBalance: une hausse sort la différence du stock central', async () => {
      balanceManagerRepo.findOne.mockResolvedValue({ quantity: 4 });

      await service.setBalance({ cashierId: CASHIER, stockItemId: ITEM, quantity: 10 });

      expect(stockService.applyMovement).toHaveBeenCalledWith(
        manager,
        expect.objectContaining({ type: StockMovementType.ATTRIBUTION, quantity: 6 }),
      );
      expect(manager.query).toHaveBeenCalledWith(expect.any(String), [RESTAURANT, CASHIER, ITEM, 6]);
    });

    it('setBalance: une baisse rend la différence au stock central', async () => {
      balanceManagerRepo.findOne.mockResolvedValue({ quantity: 10 });

      await service.setBalance({ cashierId: CASHIER, stockItemId: ITEM, quantity: 4 });

      expect(stockService.applyMovement).toHaveBeenCalledWith(
        manager,
        expect.objectContaining({ type: StockMovementType.RETOUR, quantity: 6 }),
      );
      expect(manager.query).toHaveBeenCalledWith(expect.any(String), [RESTAURANT, CASHIER, ITEM, -6]);
    });

    it('setBalance: depuis un solde négatif, seule la nouvelle quantité sort du stock central', async () => {
      balanceManagerRepo.findOne.mockResolvedValue({ quantity: -3 });

      await service.setBalance({ cashierId: CASHIER, stockItemId: ITEM, quantity: 5 });

      expect(stockService.applyMovement).toHaveBeenCalledWith(
        manager,
        expect.objectContaining({ type: StockMovementType.ATTRIBUTION, quantity: 5 }),
      );
      expect(manager.query).toHaveBeenCalledWith(expect.any(String), [RESTAURANT, CASHIER, ITEM, 8]);
    });

    it('resetAll: réinitialise chaque ligne non nulle du caissier', async () => {
      userRepo.findOne.mockResolvedValue({ id: CASHIER, role: USER_ROLES.CASHIER });
      balanceManagerRepo.find = jest.fn().mockResolvedValue([
        { stockItemId: 'a', quantity: 3 },
        { stockItemId: 'b', quantity: 0 },
        { stockItemId: 'c', quantity: 5 },
      ]);
      balanceManagerRepo.findOne
        .mockResolvedValueOnce({ quantity: 3 })
        .mockResolvedValueOnce({ quantity: 5 });
      jest.spyOn(service, 'findBalances').mockResolvedValue([]);

      await service.resetAll({ cashierId: CASHIER });

      expect(stockService.applyMovement).toHaveBeenCalledTimes(2);
      expect(manager.query).toHaveBeenCalledWith(expect.any(String), [RESTAURANT, CASHIER, 'a', -3]);
      expect(manager.query).toHaveBeenCalledWith(expect.any(String), [RESTAURANT, CASHIER, 'c', -5]);
    });
  });

  describe('réservations liées à une table', () => {
    const TABLE = 'table-1';
    const reserved = (net: number, cashierId = CASHIER) => {
      const qb: Record<string, jest.Mock> = {};
      for (const m of ['select', 'addSelect', 'where', 'andWhere', 'setParameter', 'groupBy', 'addGroupBy']) {
        qb[m] = jest.fn().mockReturnValue(qb);
      }
      qb.getRawMany = jest.fn().mockResolvedValue([{ cashierId, stockItemId: ITEM, net: String(net) }]);
      (movementManagerRepo as Record<string, unknown>).createQueryBuilder = jest.fn().mockReturnValue(qb);
      (movementManagerRepo as Record<string, unknown>).update = jest.fn().mockResolvedValue(undefined);
    };
    const balanceDelta = () => manager.query.mock.calls.map((c) => c[1][3]);

    it('un ajout retire de la dotation et note une commande liée à la table', async () => {
      await service.reserveForOrderItem({
        restaurantId: RESTAURANT,
        cashierId: CASHIER,
        tableId: TABLE,
        stockItemId: ITEM,
        quantity: 3,
      });
      expect(balanceDelta()).toEqual([-3]);
      expect(movementManagerRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'commande', quantity: 3, tableId: TABLE }),
      );
    });

    it('un retrait remet, sans dépasser ce que le caissier a réservé sur la table', async () => {
      reserved(2);
      await service.reserveForOrderItem({
        restaurantId: RESTAURANT,
        cashierId: CASHIER,
        tableId: TABLE,
        stockItemId: ITEM,
        quantity: -5,
      });
      expect(balanceDelta()).toEqual([2]);
      expect(movementManagerRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'annulation', quantity: 2 }),
      );
    });

    it("un retrait d'une ligne que le caissier n'avait pas réservée ne remet rien", async () => {
      reserved(4, 'another-cashier');
      await service.reserveForOrderItem({
        restaurantId: RESTAURANT,
        cashierId: CASHIER,
        tableId: TABLE,
        stockItemId: ITEM,
        quantity: -1,
      });
      expect(manager.query).not.toHaveBeenCalled();
    });

    it('settleForSale ne laisse à décompter que ce qui n\'était pas réservé, puis solde la table', async () => {
      reserved(3);
      const remaining = await service.settleForSale(manager as never, {
        restaurantId: RESTAURANT,
        tableId: TABLE,
        deductions: [{ stockItemId: ITEM, quantity: 5 }],
      });
      expect(remaining).toEqual([{ stockItemId: ITEM, quantity: 2 }]);
      expect((movementManagerRepo as Record<string, jest.Mock>).update).toHaveBeenCalledWith(
        expect.objectContaining({ tableId: TABLE }),
        expect.objectContaining({ settledAt: expect.any(Date) }),
      );
    });

    it('settleForSale : tout était réservé → plus rien à décompter', async () => {
      reserved(5);
      const remaining = await service.settleForSale(manager as never, {
        restaurantId: RESTAURANT,
        tableId: TABLE,
        deductions: [{ stockItemId: ITEM, quantity: 5 }],
      });
      expect(remaining).toEqual([]);
    });

    it('releaseTable remet à chaque caissier ce qui restait réservé', async () => {
      reserved(4);
      await service.releaseTable(RESTAURANT, TABLE);
      expect(balanceDelta()).toEqual([4]);
      expect(movementManagerRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'annulation', quantity: 4, tableId: TABLE }),
      );
    });
  });

  describe('liste du jour : initiale, restante, vendue, coût', () => {
    const build = (soldRows: { cashierId: string; stockItemId: string; sold: string }[], rows: unknown[]) => {
      const qb: Record<string, jest.Mock> = {};
      for (const m of ['select', 'addSelect', 'where', 'andWhere', 'setParameter', 'groupBy', 'addGroupBy']) {
        qb[m] = jest.fn().mockReturnValue(qb);
      }
      qb.getRawMany = jest.fn().mockResolvedValue(soldRows);
      const movementRepository = { createQueryBuilder: jest.fn().mockReturnValue(qb) };
      const balances = { find: jest.fn().mockResolvedValue(rows) };
      const svc = new CashierStockService(
        balances as never,
        movementRepository as never,
        {} as never,
        {} as never,
        { getRestaurantIdOrThrow: () => RESTAURANT, getUserId: () => CASHIER } as never,
      );
      return { svc, qb };
    };
    const row = (itemId: string, quantity: number, costPerUnit: number | null) => ({
      cashierId: CASHIER,
      stockItemId: itemId,
      quantity,
      cashier: { first_name: 'Awa', last_name: 'Diop' },
      stockItem: { name: itemId, unit: 'u', costPerUnit },
    });

    it('vendue = somme calculée ; initiale = restante + vendue ; coût = vendue × coût unitaire', async () => {
      const { svc } = build(
        [{ cashierId: CASHIER, stockItemId: 'coca', sold: '3' }],
        [row('coca', 7, 300), row('eau', 5, null)],
      );
      const result = await svc.findBalances(CASHIER, new Date('2026-12-19T00:00:00Z'));
      const coca = result.find((r) => r.stockItemId === 'coca')!;
      expect(coca).toEqual(
        expect.objectContaining({ quantity: 7, soldQuantity: 3, initialQuantity: 10, soldCost: 900 }),
      );
      // produit sans mouvement du jour, sans coût
      const eau = result.find((r) => r.stockItemId === 'eau')!;
      expect(eau).toEqual(
        expect.objectContaining({ quantity: 5, soldQuantity: 0, initialQuantity: 5, soldCost: null }),
      );
    });

    it('ne compte que depuis le début de la journée demandée', async () => {
      const { svc, qb } = build([], [row('coca', 7, 300)]);
      const from = new Date('2026-12-19T00:00:00Z');
      await svc.findBalances(CASHIER, from);
      expect(qb.where).toHaveBeenCalledWith(expect.stringContaining('createdAt >= :from'), {
        restaurantId: RESTAURANT,
        from,
      });
    });
  });
});
