import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard';
import { Roles } from '../decorators/roles.decorator';
import { RequirePermission } from '@modules/permissions/decorators/require-permission.decorator';
import { PermissionsService } from '@modules/permissions/permissions.service';
import { USER_ROLES } from '@shared/enums/user-roles';

class Routes {
  @Roles(USER_ROLES.OWNER)
  @RequirePermission(['menu', 'create'], ['table', 'create'])
  granted() {}

  @Roles(USER_ROLES.OWNER)
  ownerOnly() {}

  @RequirePermission(['personnel', 'view'])
  openToOthers() {}
}

describe('RolesGuard', () => {
  const getGrid = jest.fn();
  const guard = new RolesGuard(new Reflector(), { getGrid } as unknown as PermissionsService);

  const run = (handler: keyof Routes, role: USER_ROLES) =>
    guard.canActivate({
      getHandler: () => Routes.prototype[handler],
      getClass: () => Routes,
      switchToHttp: () => ({ getRequest: () => ({ user: { role, restaurantId: 'r1' } }) }),
    } as unknown as ExecutionContext);

  beforeEach(() => getGrid.mockReset().mockResolvedValue({}));

  it('lets a supervisor through with one of the required permissions', async () => {
    getGrid.mockResolvedValue({ table: ['view', 'create'] });

    await expect(run('granted', USER_ROLES.SUPERVISOR)).resolves.toBe(true);
    expect(getGrid).toHaveBeenCalledWith('r1', USER_ROLES.SUPERVISOR);
  });

  it('refuses a supervisor without the permission', async () => {
    getGrid.mockResolvedValue({ menu: ['view'] });

    await expect(run('granted', USER_ROLES.SUPERVISOR)).rejects.toThrow(ForbiddenException);
    await expect(run('openToOthers', USER_ROLES.SUPERVISOR)).rejects.toThrow(ForbiddenException);
  });

  it('keeps @Roles routes without a declared permission closed to supervisors', async () => {
    await expect(run('ownerOnly', USER_ROLES.SUPERVISOR)).rejects.toThrow(ForbiddenException);
  });

  it('leaves the other roles unchanged', async () => {
    await expect(run('granted', USER_ROLES.OWNER)).resolves.toBe(true);
    await expect(run('granted', USER_ROLES.CASHIER)).rejects.toThrow(ForbiddenException);
    await expect(run('openToOthers', USER_ROLES.CASHIER)).resolves.toBe(true);
    expect(getGrid).not.toHaveBeenCalled();
  });
});
