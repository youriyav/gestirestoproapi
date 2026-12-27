import { SetMetadata } from '@nestjs/common';
import { Permission } from '@shared/permissions/permissions';

export const PERMISSIONS_KEY = 'permissions';

/**
 * Opens a route to SUPERVISOR accounts granted at least one of these pairs.
 * Other roles are unaffected: they keep being checked against @Roles only.
 */
export const RequirePermission = (...permissions: Permission[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);
