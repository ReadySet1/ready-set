import { assignableRoles, parseRole, type Role } from "@/lib/auth/role-assignment";

export interface RoleOption {
  /** Lowercase role, as the user forms store it. */
  value: string;
  label: string;
}

const ROLE_LABELS: Record<Role, string> = {
  VENDOR: "Vendor",
  CLIENT: "Client",
  DRIVER: "Driver",
  HELPDESK: "Helpdesk",
  ADMIN: "Admin",
  SUPER_ADMIN: "Super Admin",
};

/** Order the roles are listed in the dropdown. */
const DISPLAY_ORDER: readonly Role[] = [
  "VENDOR",
  "CLIENT",
  "DRIVER",
  "HELPDESK",
  "ADMIN",
  "SUPER_ADMIN",
];

/** Display label for a stored role; empty for an unknown one. */
export function roleLabel(role: unknown): string {
  const parsed = parseRole(role);
  return parsed ? ROLE_LABELS[parsed] : "";
}

/**
 * Options for the Role dropdown on an existing account: the current role plus
 * every role the signed-in user may move the account to. Empty when they may
 * not change it, in which case the role is shown read-only.
 */
export function roleOptionsFor(request: {
  actorId: string | null | undefined;
  actorRole: unknown;
  targetId: string | null | undefined;
  currentRole: unknown;
}): RoleOption[] {
  const current = parseRole(request.currentRole);
  if (!current || !request.actorId || !request.targetId) return [];

  const assignable = assignableRoles({
    actorId: request.actorId,
    actorRole: request.actorRole,
    targetId: request.targetId,
    currentRole: current,
  });
  if (assignable.length === 0) return [];

  return DISPLAY_ORDER.filter(
    (role) => role === current || assignable.includes(role)
  ).map((role) => ({ value: role.toLowerCase(), label: ROLE_LABELS[role] }));
}
