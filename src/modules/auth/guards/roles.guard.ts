import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { PERMISSIONS_KEY } from '@modules/permissions/decorators/require-permission.decorator';
import { PermissionsService } from '@modules/permissions/permissions.service';
import { Permission } from '@shared/permissions/permissions';
import { USER_ROLES } from '@shared/enums/user-roles';

interface RequestUser {
  role?: USER_ROLES;
  isAdmin?: boolean;
  restaurantId?: string | null;
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private permissionsService: PermissionsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    const requiredRoles = this.reflector.getAllAndOverride<USER_ROLES[]>(ROLES_KEY, targets);
    const requiredPermissions = this.reflector.getAllAndOverride<Permission[]>(
      PERMISSIONS_KEY,
      targets,
    );

    if (!requiredRoles && !requiredPermissions) {
      return true;
    }

    const user = context.switchToHttp().getRequest<{ user?: RequestUser }>().user;

    if (!user) {
      throw new ForbiddenException('User not authenticated');
    }

    if (user.isAdmin) {
      return true;
    }

    if (!user.role) {
      throw new ForbiddenException('User does not have an assigned  role.');
    }

    // A supervisor's access comes from the restaurant's grid, not from a
    // fixed role list: a @Roles route without @RequirePermission stays closed.
    if (user.role === USER_ROLES.SUPERVISOR && requiredPermissions) {
      const grid = await this.permissionsService.getGrid(user.restaurantId ?? null, user.role);
      if (requiredPermissions.some(([module, action]) => grid[module]?.includes(action))) {
        return true;
      }
      throw new ForbiddenException("Vous n'avez pas l'autorisation d'effectuer cette action.");
    }

    // A route carrying only @RequirePermission stays open to the other roles.
    if (!requiredRoles) {
      return true;
    }

    if (!requiredRoles.includes(user.role)) {
      throw new ForbiddenException(`Access denied. Required role(s): ${requiredRoles.join(', ')}`);
    }

    return true;
  }
}
