import { USER_ROLES } from '@shared/enums/user-roles';

export const PERMISSION_ACTIONS = ['view', 'create', 'update', 'delete'] as const;
export type PermissionAction = (typeof PERMISSION_ACTIONS)[number];

/**
 * Modules a SUPERVISOR can be granted, with the actions that actually exist
 * for each one. A box that maps to no endpoint is never stored.
 */
export const PERMISSION_MODULES = {
  personnel: ['view', 'create', 'update', 'delete'],
  inventory: ['view', 'create', 'update', 'delete'],
  allocation: ['view', 'create', 'update', 'delete'],
  bill: ['view', 'create'],
  expense: ['view', 'create', 'delete'],
  menu: ['view', 'create', 'update', 'delete'],
  table: ['view', 'create', 'update', 'delete'],
} as const satisfies Record<string, readonly PermissionAction[]>;

export type PermissionModule = keyof typeof PERMISSION_MODULES;
export type PermissionGrid = Partial<Record<PermissionModule, PermissionAction[]>>;
/** One required (module, action) pair. */
export type Permission = [PermissionModule, PermissionAction];

/** Staff roles a supervisor holding the `personnel` permission may manage. */
export const SUPERVISOR_MANAGEABLE_ROLES: USER_ROLES[] = [
  USER_ROLES.SERVER,
  USER_ROLES.CASHIER,
  USER_ROLES.STOCK_MANAGER,
];

/**
 * Drops unknown modules/actions and adds `view` whenever another action is
 * granted (nobody can edit a list they cannot open).
 */
export function normalizePermissions(input: unknown): PermissionGrid {
  const grid: PermissionGrid = {};
  const source = (input ?? {}) as Record<string, unknown>;

  for (const [module, allowed] of Object.entries(PERMISSION_MODULES) as [
    PermissionModule,
    readonly PermissionAction[],
  ][]) {
    const requested = Array.isArray(source[module]) ? (source[module] as unknown[]) : [];
    const granted = allowed.filter((action) => requested.includes(action));
    if (granted.length === 0) continue;
    grid[module] = granted.includes('view') ? granted : ['view', ...granted];
  }

  return grid;
}
