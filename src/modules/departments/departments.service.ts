import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Not, Repository } from 'typeorm';
import { Department } from './entities/department.entity';
import { StockItem } from '../stock/entities/stock-item.entity';
import { MenuCategory } from '../menu/entities/menu-category.entity';
import { MenuItem } from '../menu/entities/menu-item.entity';
import { CreateDepartmentDto } from './dto/create-department.dto';
import { UpdateDepartmentDto } from './dto/update-department.dto';
import { TenantScopedBaseService } from '@shared/services/tenant-scoped-base.service';
import { TenantContextService } from '@shared/tenant-context/tenant-context.service';

/** Created with every restaurant (and backfilled by the AddDepartments migration). */
export const DEFAULT_DEPARTMENTS: Pick<Department, 'name' | 'printsTicket' | 'order'>[] = [
  { name: 'Cuisine', printsTicket: true, order: 0 },
  { name: 'Bar', printsTicket: false, order: 1 },
];

@Injectable()
export class DepartmentsService extends TenantScopedBaseService<Department> {
  constructor(
    @InjectRepository(Department)
    private readonly departmentRepository: Repository<Department>,
    tenantContext: TenantContextService,
  ) {
    super(departmentRepository, tenantContext);
  }

  async findAll(): Promise<Department[]> {
    return this.findAllScoped(undefined, { order: { order: 'ASC', name: 'ASC' } });
  }

  async create(dto: CreateDepartmentDto): Promise<Department> {
    await this.assertNameAvailable(dto.name);
    return this.saveScoped(dto);
  }

  async update(id: string, dto: UpdateDepartmentDto): Promise<Department> {
    if (dto.name !== undefined) {
      await this.assertNameAvailable(dto.name, id);
    }
    return this.updateScoped(id, dto);
  }

  /**
   * Soft delete; its categories and dishes become unassigned (the FKs'
   * ON DELETE SET NULL only fires on a hard delete, so it's done here).
   * Past sales keep their snapshotted department name.
   */
  async remove(id: string): Promise<void> {
    await this.findOneScopedOrFail(id);
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();
    await this.departmentRepository.manager.transaction(async (manager) => {
      await manager.update(
        MenuCategory,
        { restaurantId, departmentId: id },
        { departmentId: null },
      );
      await manager.update(MenuItem, { restaurantId, departmentId: id }, { departmentId: null });
      await manager.update(StockItem, { restaurantId, departmentId: id }, { departmentId: null });
      await manager.softDelete(Department, { id, restaurantId });
    });
  }

  /** 404s unless `id` is one of the caller's restaurant's departments. */
  async assertBelongsToRestaurant(id: string): Promise<Department> {
    return this.findOneScopedOrFail(id);
  }

  /**
   * The department if it is one of the caller's restaurant's, else null —
   * for ids sent by the till's offline queue, where a department deleted in
   * the meantime must not make the whole order line fail.
   */
  async findScopedOrNull(id: string | null | undefined): Promise<Department | null> {
    if (!id) return null;
    return this.departmentRepository.findOne({ where: { ...this.scope(), id } });
  }

  /** The caller's restaurant's departments by id — for snapshotting on sale lines. */
  async findMapScoped(): Promise<Map<string, Department>> {
    const departments = await this.findAllScoped();
    return new Map(departments.map((department) => [department.id, department]));
  }

  /** Inside the restaurant-creation transaction (no tenant context yet). */
  async createDefaults(manager: EntityManager, restaurantId: string): Promise<void> {
    const repository = manager.getRepository(Department);
    await repository.save(
      DEFAULT_DEPARTMENTS.map((department) => repository.create({ ...department, restaurantId })),
    );
  }

  private async assertNameAvailable(name: string, exceptId?: string): Promise<void> {
    const existing = await this.departmentRepository.findOne({
      where: {
        ...this.scope(),
        name,
        ...(exceptId ? { id: Not(exceptId) } : {}),
      },
    });
    if (existing) {
      throw new ConflictException(`Un département « ${name} » existe déjà.`);
    }
  }
}
