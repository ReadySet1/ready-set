import { canGrantRole } from "@/lib/auth/role-assignment";

export type UserType = "driver" | "helpdesk";

export interface UserTypeOption {
  value: UserType;
  label: string;
}

/** Account types the admin new-user form can create. */
export const USER_TYPE_OPTIONS: readonly UserTypeOption[] = [
  { value: "driver", label: "Driver" },
  { value: "helpdesk", label: "Helpdesk" },
];

const DESCRIPTION_NOUNS: Record<UserType, string> = {
  driver: "driver",
  helpdesk: "helpdesk staff member",
};

/**
 * The account types `actorRole` may create, by the same rule the API applies.
 * Empty while the role is unknown.
 */
export function grantableUserTypes(actorRole: unknown): UserTypeOption[] {
  return USER_TYPE_OPTIONS.filter((option) =>
    canGrantRole(actorRole, option.value),
  );
}

/** One-line description of what the given options let the user register. */
export function describeUserTypes(options: readonly UserTypeOption[]): string {
  if (options.length === 0) return "Register a new user";
  return `Register a new ${options
    .map((option) => DESCRIPTION_NOUNS[option.value])
    .join(" or ")}`;
}
