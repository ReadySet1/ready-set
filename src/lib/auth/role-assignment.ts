/**
 * Role assignment rules.
 *
 * Single source of truth for which roles a sign-up flow may request, which
 * roles each staff role may grant, and who may change the role or status of
 * an existing account. Routes that write `profiles.type` or `profiles.status`
 * must decide through this module instead of inlining role comparisons.
 *
 * Pure functions only: no database or session access.
 */

export const ROLES = [
  'SUPER_ADMIN',
  'ADMIN',
  'HELPDESK',
  'CLIENT',
  'VENDOR',
  'DRIVER',
] as const;

export type Role = (typeof ROLES)[number];

/** Roles a person may request for their own account at sign-up. */
export const SELF_SERVICE_ROLES: readonly Role[] = ['CLIENT', 'VENDOR', 'DRIVER'];

/** Roles each role may grant. Roles not listed here grant nothing. */
const GRANTABLE_ROLES: Partial<Record<Role, readonly Role[]>> = {
  SUPER_ADMIN: ROLES,
  ADMIN: ['HELPDESK', 'CLIENT', 'VENDOR', 'DRIVER'],
  HELPDESK: ['CLIENT', 'VENDOR', 'DRIVER'],
};

/**
 * Resolve a role from user input or a stored value, ignoring case.
 * Returns null for anything that is not exactly one of the known roles;
 * callers must treat null as invalid input, never substitute a default.
 */
export function parseRole(value: unknown): Role | null {
  if (typeof value !== 'string') return null;
  const upper = value.trim().toUpperCase();
  return (ROLES as readonly string[]).includes(upper) ? (upper as Role) : null;
}

/** Resolve a requested sign-up role; null when it is unknown or not self-service. */
export function parseSelfServiceRole(value: unknown): Role | null {
  const role = parseRole(value);
  return role && SELF_SERVICE_ROLES.includes(role) ? role : null;
}

/** True when `actorRole` may create an account with, or assign, `role`. */
export function canGrantRole(actorRole: unknown, role: unknown): boolean {
  const actor = parseRole(actorRole);
  const requested = parseRole(role);
  if (!actor || !requested) return false;
  return GRANTABLE_ROLES[actor]?.includes(requested) ?? false;
}

/**
 * True when `actorRole` may change the status of an account whose current
 * role is `targetRole`: the actor must be allowed to grant that role.
 */
export function canChangeAccountStatus(actorRole: unknown, targetRole: unknown): boolean {
  return canGrantRole(actorRole, targetRole);
}

export type RoleChangeDecision =
  | { allowed: true; changed: boolean; role: Role }
  | { allowed: false; reason: 'invalid_role' | 'own_role' | 'not_permitted' };

export interface RoleChangeRequest {
  actorId: string;
  actorRole: unknown;
  targetId: string;
  currentRole: unknown;
  requestedRole: unknown;
}

/**
 * Decide whether a role change on an existing account may proceed.
 *
 * - A requested role equal to the current one is a no-op and always allowed.
 * - Nobody changes their own role.
 * - Otherwise the actor must be allowed to grant both the current role and
 *   the requested role.
 */
export function evaluateRoleChange(request: RoleChangeRequest): RoleChangeDecision {
  const requested = parseRole(request.requestedRole);
  if (!requested) return { allowed: false, reason: 'invalid_role' };

  if (parseRole(request.currentRole) === requested) {
    return { allowed: true, changed: false, role: requested };
  }

  if (request.actorId === request.targetId) {
    return { allowed: false, reason: 'own_role' };
  }

  if (
    !canGrantRole(request.actorRole, request.currentRole) ||
    !canGrantRole(request.actorRole, requested)
  ) {
    return { allowed: false, reason: 'not_permitted' };
  }

  return { allowed: true, changed: true, role: requested };
}

/**
 * Roles the actor may move an existing account to, in `ROLES` order.
 * The current role is left out. Empty when the actor may not change this
 * account's role at all, including their own.
 */
export function assignableRoles(request: Omit<RoleChangeRequest, 'requestedRole'>): Role[] {
  return ROLES.filter((requestedRole) => {
    const decision = evaluateRoleChange({ ...request, requestedRole });
    return decision.allowed && decision.changed;
  });
}
