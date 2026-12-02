import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getInitialApplicationRole,
  resolveApplicationRole,
  roleHasPermission,
  type ApplicationRole,
  type RolePermission,
  type RoleSubject,
} from "../../../src/identity/roles";

const activeStudent: RoleSubject = {
  userType: "EXTERNAL",
  applicationRole: null,
  approvalStatus: "APPROVED",
  registrationComplete: true,
  isActive: true,
};

const staff = (
  applicationRole: RoleSubject["applicationRole"],
): RoleSubject => ({
  userType: "INTERNAL",
  applicationRole,
  approvalStatus: "APPROVED",
  registrationComplete: true,
  isActive: true,
});

test("new internal accounts start as ADMIN, while external accounts have no application role", () => {
  assert.equal(getInitialApplicationRole("INTERNAL"), "ADMIN");
  assert.equal(getInitialApplicationRole("EXTERNAL"), null);
});

test("student identity is derived only for active, approved, complete external accounts", () => {
  assert.equal(resolveApplicationRole(activeStudent), "STUDENT");
  assert.equal(
    resolveApplicationRole({ ...activeStudent, approvalStatus: "PENDING" }),
    null,
  );
  assert.equal(
    resolveApplicationRole({ ...activeStudent, registrationComplete: false }),
    null,
  );
  assert.equal(
    resolveApplicationRole({ ...activeStudent, isActive: false }),
    null,
  );
  assert.equal(
    resolveApplicationRole({
      ...activeStudent,
      userType: "INTERNAL",
      applicationRole: null,
    }),
    null,
  );
});

const expectedPermissions: Record<ApplicationRole, RolePermission[]> = {
  STUDENT: [
    "community:social",
    "profile:self",
    "members:lookup",
    "events:read",
    "opportunities:read",
  ],
  ADMIN: [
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
  ],
  SUPER_ADMIN: [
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
  ],
  OPERATOR: ["profile:self", "community:manage", "events:read", "events:manage"],
  REVIEWER: ["profile:self", "registrations:read", "registrations:review"],
  SUPPORT: ["profile:self", "members:lookup", "support:cases"],
};

const allPermissions = new Set<RolePermission>([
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
]);

test("each application role receives only its assigned permissions", () => {
  for (const [role, allowed] of Object.entries(expectedPermissions) as [
    ApplicationRole,
    RolePermission[],
  ][]) {
    for (const permission of allPermissions) {
      assert.equal(
        roleHasPermission(role, permission),
        allowed.includes(permission),
        `${role} should ${allowed.includes(permission) ? "have" : "not have"} ${permission}`,
      );
    }
  }
});
