import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { TablesService } from './tables.service';
import { Table } from './entities/table.entity';
import { TableOrderItem } from './entities/table-order-item.entity';
import { MenusService } from '../menu/menus.service';
import { DepartmentsService } from '@modules/departments/departments.service';
import { User } from '../users/users.entity';
import { Emplacement } from '../emplacements/entities/emplacement.entity';
import { MenuItem } from '../menu/entities/menu-item.entity';
import { CashierStockService } from '../stock/cashier-stock.service';
import { BarConsumptionService } from '../stock/bar-consumption.service';
import { RecipeIngredient } from '../recipes/entities/recipe-ingredient.entity';
import { RecipePortion } from '../recipes/entities/recipe-portion.entity';
import { RecipeConsumptionService } from '../recipes/recipe-consumption.service';
import { TenantContextService } from '@shared/tenant-context/tenant-context.service';
import { USER_ROLES } from '@shared/enums/user-roles';

type MockRepository<T = any> = Partial<Record<keyof Repository<T>, jest.Mock>>;

const createMockRepository = <T = any>(): MockRepository<T> => ({
  find: jest.fn(),
  findOne: jest.fn(),
  findOneOrFail: jest.fn(),
  create: jest.fn((data: unknown) => data),
  save: jest.fn(),
  update: jest.fn(),
  delete: jest.fn(),
  softDelete: jest.fn(),
  metadata: { name: 'Table' } as never,
});

const RESTAURANT_A = 'test-restaurant-id';

describe('TablesService', () => {
  let service: TablesService;
  let tableRepository: MockRepository<Table>;
  let userRepository: MockRepository<User>;
  let emplacementRepository: MockRepository<Emplacement>;
  let orderItemRepository: MockRepository<TableOrderItem>;
  let menusService: {
    resolveMenuIdsForTables: jest.Mock;
    resolveMenuIdForTable: jest.Mock;
    findEntry: jest.Mock;
  };
  let tenantContext: jest.Mocked<Pick<TenantContextService, 'getRestaurantIdOrThrow' | 'getUserId'>>;
  let menuItemRepository: MockRepository<MenuItem>;
  let cashierStockService: { reserveForOrderItem: jest.Mock; releaseTable: jest.Mock };

  beforeEach(async () => {
    tenantContext = {
      getRestaurantIdOrThrow: jest.fn().mockReturnValue(RESTAURANT_A),
      getUserId: jest.fn().mockReturnValue('cashier-1'),
    };
    cashierStockService = {
      reserveForOrderItem: jest.fn().mockResolvedValue(undefined),
      releaseTable: jest.fn().mockResolvedValue(undefined),
    };
    menusService = {
      resolveMenuIdsForTables: jest.fn(
        async (tables: { id: string }[]) => new Map(tables.map((t) => [t.id, 'default-menu'])),
      ),
      resolveMenuIdForTable: jest.fn(),
      findEntry: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TablesService,
        { provide: getRepositoryToken(Table), useValue: createMockRepository() },
        { provide: getRepositoryToken(User), useValue: createMockRepository() },
        { provide: getRepositoryToken(Emplacement), useValue: createMockRepository() },
        { provide: getRepositoryToken(TableOrderItem), useValue: createMockRepository() },
        { provide: getRepositoryToken(MenuItem), useValue: createMockRepository() },
        { provide: CashierStockService, useValue: cashierStockService },
        BarConsumptionService,
        { provide: getRepositoryToken(RecipeIngredient), useValue: { find: jest.fn().mockResolvedValue([]) } },
        { provide: getRepositoryToken(RecipePortion), useValue: { find: jest.fn().mockResolvedValue([]) } },
        { provide: MenusService, useValue: menusService },
        {
          provide: RecipeConsumptionService,
          useValue: { applyOrderDelta: jest.fn(), releaseTable: jest.fn() },
        },
        {
          provide: DepartmentsService,
          useValue: {
            findScopedOrNull: jest.fn((id?: string) =>
              Promise.resolve(id === 'dep-cuisine' ? { id: 'dep-cuisine' } : null),
            ),
          },
        },
        { provide: TenantContextService, useValue: tenantContext },
      ],
    }).compile();

    service = module.get<TablesService>(TablesService);
    tableRepository = module.get(getRepositoryToken(Table));
    userRepository = module.get(getRepositoryToken(User));
    emplacementRepository = module.get(getRepositoryToken(Emplacement));
    orderItemRepository = module.get(getRepositoryToken(TableOrderItem));
    menuItemRepository = module.get(getRepositoryToken(MenuItem));
    orderItemRepository.find!.mockResolvedValue([]);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('findAll', () => {
    it('loads tables scoped to the current restaurant with staff and emplacement relations', async () => {
      const tables = [
        { id: '1', restaurantId: RESTAURANT_A, assignedStaff: null, emplacement: null },
      ];
      tableRepository.find!.mockResolvedValue(tables);

      const result = await service.findAll();

      expect(tableRepository.find).toHaveBeenCalledWith({
        order: { createdAt: 'ASC' },
        relations: ['assignedStaff', 'emplacement'],
        where: { restaurantId: RESTAURANT_A },
      });
      expect(result).toEqual([{ ...tables[0], orderItems: [], menuId: 'default-menu' }]);
    });

    it("exposes each table's resolved menu", async () => {
      const tables = [
        { id: 't-vip', restaurantId: RESTAURANT_A, emplacement: { menuId: 'menu-vip' } },
        { id: 't-terrasse', restaurantId: RESTAURANT_A, emplacement: null },
      ];
      tableRepository.find!.mockResolvedValue(tables);
      menusService.resolveMenuIdsForTables.mockResolvedValue(
        new Map([
          ['t-vip', 'menu-vip'],
          ['t-terrasse', 'default-menu'],
        ]),
      );

      const result = await service.findAll();

      expect(result.map((t) => t.menuId)).toEqual(['menu-vip', 'default-menu']);
    });

    it('throws when there is no tenant context', async () => {
      tenantContext.getRestaurantIdOrThrow.mockImplementation(() => {
        throw new ForbiddenException('No tenant context available for this operation');
      });

      await expect(service.findAll()).rejects.toThrow(ForbiddenException);
    });

    it('strips the assigned staff down to safe fields', async () => {
      const tables = [
        {
          id: '1',
          restaurantId: RESTAURANT_A,
          assignedStaff: {
            id: 'staff-1',
            first_name: 'Ada',
            last_name: 'Lovelace',
            email: 'a@b.com',
          },
          emplacement: null,
        },
      ];
      tableRepository.find!.mockResolvedValue(tables);

      const [result] = await service.findAll();

      expect(result.assignedStaff).toEqual({
        id: 'staff-1',
        first_name: 'Ada',
        last_name: 'Lovelace',
      });
    });
  });

  describe('addOrderItem — server-side pricing', () => {
    const table = { id: 't1', restaurantId: RESTAURANT_A, etat: 'occupee', emplacementId: 'e-vip' };
    const baseDto = {
      clientId: 'c1',
      menuItemId: 'item-1',
      name: 'Loaded Fries',
      unitPrice: 1,
      quantity: 2,
    };
    const customDto = { clientId: 'c2', name: 'Supplément', unitPrice: 500, quantity: 1 };

    beforeEach(() => {
      tableRepository.findOne!.mockResolvedValue(table);
      orderItemRepository.save!.mockImplementation((entity: unknown) => Promise.resolve(entity));
      menusService.resolveMenuIdForTable.mockResolvedValue('menu-vip');
    });

    it("prices a new dish from the table's menu, ignoring the client's price", async () => {
      orderItemRepository.findOne!.mockResolvedValue(null); // no idempotent replay, no open line
      menusService.findEntry.mockResolvedValue({ price: 9000, isAvailable: true });

      const result = await service.addOrderItem('t1', baseDto as never, USER_ROLES.CASHIER);

      expect(menusService.findEntry).toHaveBeenCalledWith('menu-vip', 'item-1');
      expect(result.unitPrice).toBe(9000);
    });

    it("rejects a dish that isn't in the table's menu", async () => {
      orderItemRepository.findOne!.mockResolvedValue(null);
      menusService.findEntry.mockResolvedValue(null);

      await expect(
        service.addOrderItem('t1', baseDto as never, USER_ROLES.CASHIER),
      ).rejects.toThrow(BadRequestException);
      expect(orderItemRepository.save).not.toHaveBeenCalled();
    });

    it('accepts a dish marked unavailable (offline replay is never dropped)', async () => {
      orderItemRepository.findOne!.mockResolvedValue(null);
      menusService.findEntry.mockResolvedValue({ price: 9000, isAvailable: false });

      const result = await service.addOrderItem('t1', baseDto as never, USER_ROLES.CASHIER);

      expect(result.unitPrice).toBe(9000);
    });

    it("reuses the open order line's price, even if the menu price changed", async () => {
      orderItemRepository
        .findOne!.mockResolvedValueOnce(null) // idempotency check
        .mockResolvedValueOnce({ unitPrice: 7000 }); // open line on this table

      const result = await service.addOrderItem('t1', baseDto as never, USER_ROLES.CASHIER);

      expect(result.unitPrice).toBe(7000);
      expect(menusService.findEntry).not.toHaveBeenCalled();
    });

    it('never rejects a removal (negative delta), priced like the open line', async () => {
      orderItemRepository
        .findOne!.mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ unitPrice: 7000 });

      const result = await service.addOrderItem(
        't1',
        { ...baseDto, quantity: -1 } as never,
        USER_ROLES.SERVER,
      );

      expect(result.unitPrice).toBe(7000);
      expect(menusService.findEntry).not.toHaveBeenCalled();
    });

    it("keeps the client's price for a custom line (no menuItemId)", async () => {
      orderItemRepository.findOne!.mockResolvedValue(null);

      const result = await service.addOrderItem('t1', customDto as never, USER_ROLES.CASHIER);

      expect(result.unitPrice).toBe(500);
      expect(result.menuItemId).toBeNull();
      expect(menusService.findEntry).not.toHaveBeenCalled();
    });

    it("keeps the cashier's department on a custom line, dropping an unknown one", async () => {
      orderItemRepository.findOne!.mockResolvedValue(null);

      const kept = await service.addOrderItem(
        't1',
        { ...customDto, departmentId: 'dep-cuisine' } as never,
        USER_ROLES.CASHIER,
      );
      const dropped = await service.addOrderItem(
        't1',
        { ...customDto, clientId: 'c3', departmentId: 'dep-unknown' } as never,
        USER_ROLES.CASHIER,
      );

      expect(kept.departmentId).toBe('dep-cuisine');
      expect(dropped.departmentId).toBeNull();
    });

    it('ignores a department sent with a menu dish (it comes from the menu)', async () => {
      orderItemRepository.findOne!.mockResolvedValue(null);
      menusService.findEntry.mockResolvedValue({ price: 9000, isAvailable: true });

      const result = await service.addOrderItem(
        't1',
        { ...baseDto, departmentId: 'dep-cuisine' } as never,
        USER_ROLES.CASHIER,
      );

      expect(result.departmentId).toBeNull();
    });

    it('lets the owner add a custom line too', async () => {
      orderItemRepository.findOne!.mockResolvedValue(null);

      const result = await service.addOrderItem('t1', customDto as never, USER_ROLES.OWNER);

      expect(result.unitPrice).toBe(500);
    });

    it('refuses a custom line sent by a server (cashier only)', async () => {
      orderItemRepository.findOne!.mockResolvedValue(null);

      await expect(
        service.addOrderItem('t1', customDto as never, USER_ROLES.SERVER),
      ).rejects.toThrow(ForbiddenException);
      expect(orderItemRepository.save).not.toHaveBeenCalled();
    });

    it('still lets a server remove a custom line (negative delta)', async () => {
      orderItemRepository.findOne!.mockResolvedValue(null);

      const result = await service.addOrderItem(
        't1',
        { ...customDto, quantity: -1 } as never,
        USER_ROLES.SERVER,
      );

      expect(result.quantity).toBe(-1);
    });

    it('refuses a custom line without a price', async () => {
      orderItemRepository.findOne!.mockResolvedValue(null);

      await expect(
        service.addOrderItem('t1', { ...customDto, unitPrice: 0 } as never, USER_ROLES.CASHIER),
      ).rejects.toThrow(BadRequestException);
      expect(orderItemRepository.save).not.toHaveBeenCalled();
    });

    it('returns an already-recorded custom line on replay, whatever the role', async () => {
      const recorded = { id: 'oi-1', clientId: 'c2' };
      orderItemRepository.findOne!.mockResolvedValue(recorded);

      const result = await service.addOrderItem('t1', customDto as never, USER_ROLES.SERVER);

      expect(result).toBe(recorded);
      expect(orderItemRepository.save).not.toHaveBeenCalled();
    });
  });

  describe('create', () => {
    it('creates a table when no staff or emplacement is provided', async () => {
      const dto = { nom: 'T1', capacite: 4 };
      tableRepository.save!.mockImplementation((entity: unknown) => Promise.resolve(entity));

      const result = await service.create(dto as any);

      expect(userRepository.findOne).not.toHaveBeenCalled();
      expect(emplacementRepository.findOne).not.toHaveBeenCalled();
      expect(result).toEqual({ ...dto, restaurantId: RESTAURANT_A });
    });

    it('rejects an emplacementId that does not belong to the caller restaurant', async () => {
      emplacementRepository.findOne!.mockResolvedValue(null);

      await expect(
        service.create({
          nom: 'T1',
          capacite: 4,
          emplacementId: 'other-restaurant-emplacement',
        } as any),
      ).rejects.toThrow(BadRequestException);
      expect(tableRepository.save).not.toHaveBeenCalled();
    });

    it('accepts an emplacementId that belongs to the caller restaurant', async () => {
      emplacementRepository.findOne!.mockResolvedValue({ id: 'e1', restaurantId: RESTAURANT_A });
      tableRepository.save!.mockImplementation((entity: unknown) => Promise.resolve(entity));

      const dto = { nom: 'T1', capacite: 4, emplacementId: 'e1' };
      const result = await service.create(dto as any);

      expect(emplacementRepository.findOne).toHaveBeenCalledWith({
        where: { id: 'e1', restaurantId: RESTAURANT_A },
      });
      expect(result).toEqual({ ...dto, restaurantId: RESTAURANT_A });
    });

    it('rejects an assignedStaffId that does not belong to the caller restaurant', async () => {
      userRepository.findOne!.mockResolvedValue(null);

      await expect(
        service.create({
          nom: 'T1',
          capacite: 4,
          assignedStaffId: 'other-restaurant-staff',
        } as any),
      ).rejects.toThrow(BadRequestException);
      expect(tableRepository.save).not.toHaveBeenCalled();
    });
  });

  describe('virtual tables', () => {
    beforeEach(() => {
      tableRepository.save!.mockImplementation(async (data: object) => ({ id: 'v1', ...data }));
      tableRepository.findOneOrFail!.mockImplementation(async () => ({
        ...(tableRepository.save!.mock.calls[0][0] as object),
        id: 'v1',
        assignedStaff: null,
      }));
      menusService.resolveMenuIdForTable.mockResolvedValue('room-menu');
    });

    it('splits a second customer off a real table as "T3-B", same room, occupied', async () => {
      tableRepository.findOne!.mockResolvedValue({
        id: 't3',
        nom: 'T3',
        restaurantId: RESTAURANT_A,
        emplacementId: 'e1',
        isVirtual: false,
      });
      tableRepository.find!.mockResolvedValue([]);

      const result = await service.createVirtual({ parentTableId: 't3' });

      expect(tableRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          nom: 'T3-B',
          parentTableId: 't3',
          emplacementId: 'e1',
          isVirtual: true,
          etat: 'occupee',
          capacite: 0,
          restaurantId: RESTAURANT_A,
        }),
      );
      expect(result).toEqual(
        expect.objectContaining({ id: 'v1', nom: 'T3-B', orderItems: [], menuId: 'room-menu' }),
      );
    });

    it('takes the next free letter among the open virtual tables of the parent', async () => {
      tableRepository.findOne!.mockResolvedValue({
        id: 't3',
        nom: 'T3',
        restaurantId: RESTAURANT_A,
      });
      tableRepository.find!.mockResolvedValue([{ nom: 'T3-B' }, { nom: 'T3-D' }]);

      await service.createVirtual({ parentTableId: 't3' });

      expect(tableRepository.save).toHaveBeenCalledWith(expect.objectContaining({ nom: 'T3-C' }));
    });

    it('splitting a virtual table splits its real parent table', async () => {
      tableRepository
        .findOne!.mockResolvedValueOnce({
          id: 'v0',
          nom: 'T3-B',
          restaurantId: RESTAURANT_A,
          isVirtual: true,
          parentTableId: 't3',
        })
        .mockResolvedValueOnce({ id: 't3', nom: 'T3', restaurantId: RESTAURANT_A });
      tableRepository.find!.mockResolvedValue([{ nom: 'T3-B' }]);

      await service.createVirtual({ parentTableId: 'v0' });

      expect(tableRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ nom: 'T3-C', parentTableId: 't3' }),
      );
    });

    it('opens a standalone virtual table named "Virtuelle N" by default', async () => {
      tableRepository.find!.mockResolvedValue([{ nom: 'Virtuelle 1' }]);

      await service.createVirtual({});

      expect(tableRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          nom: 'Virtuelle 2',
          parentTableId: null,
          emplacementId: null,
          isVirtual: true,
        }),
      );
    });

    it('keeps the name typed at the till for a standalone virtual table', async () => {
      await service.createVirtual({ nom: '  Comptoir  ' });

      expect(tableRepository.find).not.toHaveBeenCalled();
      expect(tableRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ nom: 'Comptoir' }),
      );
    });

    it("rejects a standalone virtual table in another restaurant's room", async () => {
      emplacementRepository.findOne!.mockResolvedValue(null);

      await expect(service.createVirtual({ emplacementId: 'foreign' })).rejects.toThrow(
        BadRequestException,
      );
      expect(tableRepository.save).not.toHaveBeenCalled();
    });

    it('clearing a virtual table closes it instead of freeing it', async () => {
      tableRepository.findOne!.mockResolvedValue({ id: 'v1', isVirtual: true });

      await service.clearOrder('v1');

      expect(orderItemRepository.delete).toHaveBeenCalledWith({
        restaurantId: RESTAURANT_A,
        tableId: 'v1',
      });
      expect(tableRepository.softDelete).toHaveBeenCalledWith({
        id: 'v1',
        restaurantId: RESTAURANT_A,
      });
      expect(tableRepository.update).not.toHaveBeenCalled();
    });

    it('clearing a real table frees it', async () => {
      tableRepository.findOne!.mockResolvedValue({ id: 't3', isVirtual: false });

      await service.clearOrder('t3');

      expect(cashierStockService.releaseTable).toHaveBeenCalledWith(RESTAURANT_A, 't3');

      expect(tableRepository.update).toHaveBeenCalledWith(
        { id: 't3', restaurantId: RESTAURANT_A },
        { etat: 'libre' },
      );
      expect(tableRepository.softDelete).not.toHaveBeenCalled();
    });
  });

  describe('transferOrder', () => {
    const source = { id: 't1', nom: '3', etat: 'occupee', isVirtual: false };
    const target = { id: 't2', nom: '5', etat: 'libre', isVirtual: false };
    const line = (tableId: string, quantity = 1) => ({
      tableId,
      menuItemId: 'item-1',
      name: 'Coca',
      unitPrice: 500,
      quantity,
    });
    let tables: MockRepository;
    let items: MockRepository;
    let movements: MockRepository;

    const setup = (rows: object[], from: object = source) => {
      tables = createMockRepository();
      items = createMockRepository();
      movements = createMockRepository();
      items.find!.mockResolvedValue(rows);
      tables.findOne!.mockImplementation(({ where }: { where: { id: string } }) =>
        Promise.resolve([from, target].find((t) => (t as { id: string }).id === where.id)),
      );
      const manager = {
        getRepository: (entity: unknown) =>
          entity === Table ? tables : entity === TableOrderItem ? items : movements,
      };
      Object.assign(tableRepository, {
        manager: { transaction: (work: (m: unknown) => unknown) => work(manager) },
      });
    };
    const transfer = (merge?: boolean) =>
      service.transferOrder('t1', { targetTableId: 't2', merge });

    it('moves the order and the open stock movements to a free table', async () => {
      setup([line('t1')]);

      await transfer();

      expect(items.update).toHaveBeenCalledWith(
        { restaurantId: RESTAURANT_A, tableId: 't1' },
        { tableId: 't2' },
      );
      // Dotation du caissier et stock des recettes.
      expect(movements.update).toHaveBeenCalledTimes(2);
      expect(tables.update).toHaveBeenCalledWith(
        { id: 't2', restaurantId: RESTAURANT_A },
        { etat: 'occupee' },
      );
      expect(tables.update).toHaveBeenCalledWith(
        { id: 't1', restaurantId: RESTAURANT_A },
        { etat: 'libre' },
      );
    });

    it('moves nothing onto an occupied table without confirmation', async () => {
      setup([line('t1'), line('t2')]);

      await expect(transfer()).rejects.toMatchObject({ response: { code: 'TABLE_OCCUPIED' } });
      expect(items.update).not.toHaveBeenCalled();
    });

    it('merges once confirmed, keeping the lines of the target', async () => {
      setup([line('t1'), line('t2')]);

      await transfer(true);

      expect(items.delete).not.toHaveBeenCalled();
      expect(items.update).toHaveBeenCalled();
    });

    it('closes a virtual source table', async () => {
      setup([line('t1')], { ...source, isVirtual: true });

      await transfer();

      expect(tables.softDelete).toHaveBeenCalledWith({ id: 't1', restaurantId: RESTAURANT_A });
    });

    it('refuses a table whose lines were all removed', async () => {
      setup([line('t1'), line('t1', -1)]);

      await expect(transfer()).rejects.toThrow(BadRequestException);
    });

    it('refuses a table of another restaurant', async () => {
      setup([line('t1')]);
      tables.findOne!.mockResolvedValue(null);

      await expect(transfer()).rejects.toThrow('Table introuvable');
    });
  });

  describe('merged tables — same dish at two prices', () => {
    const row = (unitPrice: number) => ({
      tableId: 't1',
      menuItemId: 'item-1',
      name: 'Coca',
      unitPrice,
      quantity: 1,
    });

    it('lists one line per price', async () => {
      tableRepository.find!.mockResolvedValue([{ id: 't1', assignedStaff: null }]);
      orderItemRepository.find!.mockResolvedValue([row(500), row(700), row(500)]);

      const [table] = await service.findAll();

      expect(table.orderItems.map((l) => [l.unitPrice, l.quantity])).toEqual([
        [500, 2],
        [700, 1],
      ]);
    });

    it('adjusts the line at the price sent', async () => {
      tableRepository.findOne!.mockResolvedValue({ id: 't1', restaurantId: RESTAURANT_A });
      orderItemRepository.save!.mockImplementation((entity: unknown) => Promise.resolve(entity));
      orderItemRepository
        .findOne!.mockResolvedValueOnce(null)
        .mockResolvedValueOnce(row(500))
        .mockResolvedValueOnce(row(700));

      const result = await service.addOrderItem(
        't1',
        { clientId: 'c9', menuItemId: 'item-1', name: 'Coca', unitPrice: 700, quantity: -1 } as never,
        USER_ROLES.CASHIER,
      );

      expect(result.unitPrice).toBe(700);
    });
  });

  describe('addOrderItem — dotation du caissier', () => {
    const table = { id: 't1', restaurantId: RESTAURANT_A, etat: 'occupee' };
    const dto = { clientId: 'c1', menuItemId: 'item-1', name: 'Coca', unitPrice: 500, quantity: 3 };

    beforeEach(() => {
      tableRepository.findOne!.mockResolvedValue(table);
      orderItemRepository.save!.mockImplementation((entity: unknown) => Promise.resolve(entity));
      orderItemRepository
        .findOne!.mockResolvedValueOnce(null) // pas un rejeu
        .mockResolvedValueOnce({ unitPrice: 500 }); // ligne déjà ouverte
      menuItemRepository.findOne!.mockResolvedValue({ id: 'item-1', stockItemId: 'stock-1', stockQuantityPerSale: 2 });
    });

    it('un caissier qui ajoute fait baisser sa dotation (quantité × stockQuantityPerSale)', async () => {
      await service.addOrderItem('t1', dto as never, USER_ROLES.CASHIER);
      expect(cashierStockService.reserveForOrderItem).toHaveBeenCalledWith({
        restaurantId: RESTAURANT_A,
        cashierId: 'cashier-1',
        tableId: 't1',
        stockItemId: 'stock-1',
        quantity: 6,
      });
    });

    it('un retrait passe un delta négatif', async () => {
      await service.addOrderItem('t1', { ...dto, quantity: -1 } as never, USER_ROLES.CASHIER);
      expect(cashierStockService.reserveForOrderItem).toHaveBeenCalledWith(
        expect.objectContaining({ quantity: -2 }),
      );
    });

    it("un serveur ne touche aucune dotation", async () => {
      await service.addOrderItem('t1', dto as never, USER_ROLES.SERVER);
      expect(cashierStockService.reserveForOrderItem).not.toHaveBeenCalled();
    });

    it("un événement déjà reçu (rejeu hors-ligne) n'est pas recompté", async () => {
      orderItemRepository.findOne!.mockReset();
      orderItemRepository.findOne!.mockResolvedValue({ id: 'existing' });
      await service.addOrderItem('t1', dto as never, USER_ROLES.CASHIER);
      expect(cashierStockService.reserveForOrderItem).not.toHaveBeenCalled();
    });

    it("une erreur de dotation ne fait pas échouer l'ajout", async () => {
      cashierStockService.reserveForOrderItem.mockRejectedValue(new Error('db'));
      await expect(service.addOrderItem('t1', dto as never, USER_ROLES.CASHIER)).resolves.toBeDefined();
    });
  });
});
