import assert from "node:assert/strict";
import { test } from "node:test";
import type { Request, Response } from "express";
import { requireRolePermission, type RequestAuth } from "../../../src/middleware/auth";
import {
  canAssignInternalRole,
  type ApplicationRole,
  type InternalApplicationRole,
  type RolePermission,
} from "../../../src/identity/roles";

function authFor(role: ApplicationRole): RequestAuth {
  const userType = role === "STUDENT" ? "EXTERNAL" : "INTERNAL";
  const applicationRole: InternalApplicationRole | null =
    role === "STUDENT" ? null : role;
  return {
    sessionIdHash: "test-session",
    user: {
      id: "1",
      identityProvider:
        role === "STUDENT"
          ? "MICROSOFT_ENTRA_EXTERNAL"
          : "MICROSOFT_ENTRA_WORKFORCE",
      objectId: null,
      userType,
      applicationRole,
      approvalStatus: "APPROVED",
      email: "user@example.invalid",
      firstName: "Test",
      lastName: "Account",
      mobileNumber: null,
      organizationName: null,
      registrationComplete: true,
      isActive: true,
      issuer: "https://identity.example.invalid",
      tenantId: "test",
      subjectId: "test-subject",
    },
  };
}

function authorize(role: ApplicationRole, permission: RolePermission) {
  let statusCode = 200;
  let body: unknown;
  const res = {
    locals: { auth: authFor(role) },
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(responseBody: unknown) {
      body = responseBody;
      return this;
    },
  } as unknown as Response;
  let nextCalled = false;
  requireRolePermission(permission)({} as Request, res, () => {
    nextCalled = true;
  });
  return { nextCalled, statusCode, body };
}

test("API role middleware permits each role's assigned workspace and denies out-of-scope access", () => {
  const cases: [ApplicationRole, RolePermission, boolean][] = [
    ["STUDENT", "community:social", true],
    ["STUDENT", "profile:self", true],
    ["STUDENT", "events:read", true],
    ["STUDENT", "registrations:read", false],
    ["STUDENT", "members:lookup", true],
    ["STUDENT", "events:manage", false],
    ["ADMIN", "registrations:decide", true],
    ["ADMIN", "users:manage", true],
    ["ADMIN", "community:social", true],
    ["ADMIN", "community:manage", true],
    ["ADMIN", "events:read", true],
    ["ADMIN", "events:manage", true],
    ["ADMIN", "opportunities:read", true],
    ["ADMIN", "members:lookup", true],
    ["ADMIN", "support:cases", true],
    ["REVIEWER", "registrations:review", true],
    ["REVIEWER", "registrations:decide", false],
    ["REVIEWER", "users:manage", false],
    ["OPERATOR", "events:manage", true],
    ["OPERATOR", "events:read", true],
    ["OPERATOR", "community:manage", true],
    ["OPERATOR", "registrations:read", false],
    ["SUPPORT", "members:lookup", true],
    ["SUPPORT", "support:cases", true],
    ["SUPPORT", "registrations:read", false],
    ["SUPER_ADMIN", "users:manage", true],
  ];

  for (const [role, permission, allowed] of cases) {
    const result = authorize(role, permission);
    assert.equal(result.nextCalled, allowed, `${role} -> ${permission}`);
    assert.equal(result.statusCode, allowed ? 200 : 403, `${role} -> ${permission}`);
  }
});

test("Admin can assign internal roles except SUPER_ADMIN", () => {
  assert.equal(canAssignInternalRole("ADMIN", "OPERATOR"), true);
  assert.equal(canAssignInternalRole("ADMIN", null), true);
  assert.equal(canAssignInternalRole("ADMIN", "SUPER_ADMIN"), false);
  assert.equal(canAssignInternalRole("SUPER_ADMIN", "SUPER_ADMIN"), true);
  assert.equal(canAssignInternalRole("REVIEWER", "SUPPORT"), false);
});
