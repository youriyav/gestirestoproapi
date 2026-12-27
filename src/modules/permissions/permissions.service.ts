import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { USER_ROLES } from '@shared/enums/user-roles';
import { TenantScopedBaseService } from '@shared/services/tenant-scoped-base.service';
import { TenantContextService } from '@shared/tenant-context/tenant-context.service';
import { PermissionGrid, normalizePermissions } from '@shared/permissions/permissions';
import { RolePermission } from './entities/role-permission.entity';

@Injectable()
export class PermissionsService extends TenantScopedBaseService<RolePermission> {
  constructor(
    @InjectRepository(RolePermission)
    private readonly rolePermissionRepository: Repository<RolePermission>,
    tenantContext: TenantContextService,
  ) {
    super(rolePermissionRepository, tenantContext);
  }

  /**
   * Used by RolesGuard and at login, where the restaurant comes from the user
   * row rather than from the tenant context.
   */
  async getGrid(restaurantId: string | null, role: USER_ROLES): Promise<PermissionGrid> {
    if (!restaurantId) return {};
    const row = await this.rolePermissionRepository.findOne({ where: { restaurantId, role } });
    return normalizePermissions(row?.permissions);
  }

  async getSupervisorPermissions(): Promise<PermissionGrid> {
    const [row] = await this.findAllScoped({ role: USER_ROLES.SUPERVISOR });
    return normalizePermissions(row?.permissions);
  }

  async setSupervisorPermissions(input: unknown): Promise<PermissionGrid> {
    const permissions = normalizePermissions(input);
    const [row] = await this.findAllScoped({ role: USER_ROLES.SUPERVISOR });

    if (row) {
      await this.updateScoped(row.id, { permissions });
    } else {
      await this.saveScoped({ role: USER_ROLES.SUPERVISOR, permissions });
    }

    return permissions;
  }
}
