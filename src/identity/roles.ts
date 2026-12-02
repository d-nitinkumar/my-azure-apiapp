export const INTERNAL_APPLICATION_ROLES = [
  "SUPER_ADMIN",
  "ADMIN",
  "OPERATOR",
  "REVIEWER",
  "SUPPORT",
] as const;

export type InternalApplicationRole =
  (typeof INTERNAL_APPLICATION_ROLES)[number];
export type ApplicationRole = "STUDENT" | InternalApplicationRole;

export function getInitialApplicationRole(
  userType: "EXTERNAL" | "INTERNAL",
): InternalApplicationRole | null {
  return userType === "INTERNAL" ? "ADMIN" : null;
}

const ADMINISTRATOR_PERMISSIONS = [
  "community:social",
  "community:manage",
  "events:read",
  "events:manage",
  "opportunities:read",
  "opportunities:manage",
  "opportunities:delete",
  "profile:self",
  "members:lookup",
  "support:cases",
  "registrations:read",
  "registrations:review",
  "registrations:decide",
  "users:manage",
] as const;

export const ROLE_PERMISSIONS = {
  STUDENT: [
    "community:social",
    "profile:self",
    "members:lookup",
    "events:read",
    "opportunities:read",
  ],
  SUPER_ADMIN: ADMINISTRATOR_PERMISSIONS,
  ADMIN: ADMINISTRATOR_PERMISSIONS,
  OPERATOR: ["profile:self", "community:manage", "events:read", "events:manage"],
  REVIEWER: ["profile:self", "registrations:read", "registrations:review"],
  SUPPORT: ["profile:self", "members:lookup", "support:cases"],
} as const;

export type RolePermission =
  (typeof ROLE_PERMISSIONS)[keyof typeof ROLE_PERMISSIONS][number];

export type RoleSubject = {
  userType: "EXTERNAL" | "INTERNAL";
  applicationRole: InternalApplicationRole | null;
  approvalStatus: "PENDING" | "APPROVED" | "REJECTED" | "SUSPENDED";
  registrationComplete: boolean;
  isActive: boolean;
};

export function resolveApplicationRole(
  user: RoleSubject,
): ApplicationRole | null {
  if (!user.isActive) return null;

  if (user.userType === "EXTERNAL") {
    return user.registrationComplete && user.approvalStatus === "APPROVED"
      ? "STUDENT"
      : null;
  }

  if (user.approvalStatus !== "APPROVED") return null;
  return user.applicationRole;
}

export function roleHasPermission(
  role: ApplicationRole | null,
  permission: RolePermission,
): boolean {
  if (role === null) return false;
  const permissions: readonly string[] = ROLE_PERMISSIONS[role];
  return permissions.includes(permission);
}

export function canAssignInternalRole(
  actorRole: InternalApplicationRole | null,
  targetRole: InternalApplicationRole | null,
): boolean {
  if (actorRole === "SUPER_ADMIN") return true;
  return actorRole === "ADMIN" && targetRole !== "SUPER_ADMIN";
}
