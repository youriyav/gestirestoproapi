import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { DepartmentsService, DEFAULT_DEPARTMENTS } from './departments.service';
import { Department } from './entities/department.entity';
import { MenuCategory } from '../menu/entities/menu-category.entity';
import { MenuItem } from '../menu/entities/menu-item.entity';
import { TenantContextService } from '@shared/tenant-context/tenant-context.service';

const RESTAURANT_A = 'restaurant-a';

describe('DepartmentsService', () => {
  let service: DepartmentsService;
  let repo: Record<string, jest.Mock>;
  let txManager: Record<string, jest.Mock>;

  beforeEach(async () => {
    txManager = { update: jest.fn(), softDelete: jest.fn() };
    repo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((data: unknown) => data),
      save: jest.fn((data: unknown) => Promise.resolve({ id: 'dep-1', ...(data as object) })),
      update: jest.fn(),
      softDelete: jest.fn(),
    };
    const repoWithManager = {
      ...repo,
      metadata: { name: 'Department' },
      manager: { transaction: jest.fn((work: (m: unknown) => unknown) => work(txManager)) },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DepartmentsService,
        { provide: getRepositoryToken(Department), useValue: repoWithManager },
        {
          provide: TenantContextService,
          useValue: { getRestaurantIdOrThrow: jest.fn().mockReturnValue(RESTAURANT_A) },
        },
      ],
    }).compile();

    service = module.get(DepartmentsService);
  });

  it("creates a department in the caller's restaurant", async () => {
    const department = await service.create({ name: 'Pâtisserie', printsTicket: true });

    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Pâtisserie',
        printsTicket: true,
        restaurantId: RESTAURANT_A,
      }),
    );
    expect(department.id).toBe('dep-1');
  });

  it('refuses a name already used in the restaurant', async () => {
    repo.findOne.mockResolvedValue({ id: 'dep-0', name: 'Bar' });

    await expect(service.create({ name: 'Bar' })).rejects.toThrow(ConflictException);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('unassigns its categories and dishes when deleted', async () => {
    repo.findOne.mockResolvedValue({ id: 'dep-1', restaurantId: RESTAURANT_A });

    await service.remove('dep-1');

    const where = { restaurantId: RESTAURANT_A, departmentId: 'dep-1' };
    expect(txManager.update).toHaveBeenCalledWith(MenuCategory, where, { departmentId: null });
    expect(txManager.update).toHaveBeenCalledWith(MenuItem, where, { departmentId: null });
    expect(txManager.softDelete).toHaveBeenCalledWith(Department, {
      id: 'dep-1',
      restaurantId: RESTAURANT_A,
    });
  });

  it("404s when deleting another restaurant's department", async () => {
    await expect(service.remove('dep-other')).rejects.toThrow(NotFoundException);
    expect(txManager.softDelete).not.toHaveBeenCalled();
  });

  it('returns null for an unknown department instead of failing', async () => {
    expect(await service.findScopedOrNull('dep-unknown')).toBeNull();
    expect(await service.findScopedOrNull(undefined)).toBeNull();
  });

  it('creates Cuisine (prints tickets) and Bar for a new restaurant', async () => {
    const managerRepo = { create: jest.fn((d: unknown) => d), save: jest.fn() };
    const manager = { getRepository: jest.fn(() => managerRepo) };

    await service.createDefaults(manager as never, 'resto-new');

    expect(managerRepo.save).toHaveBeenCalledWith(
      DEFAULT_DEPARTMENTS.map((department) => ({ ...department, restaurantId: 'resto-new' })),
    );
    expect(DEFAULT_DEPARTMENTS.find((d) => d.name === 'Cuisine')?.printsTicket).toBe(true);
  });
});
