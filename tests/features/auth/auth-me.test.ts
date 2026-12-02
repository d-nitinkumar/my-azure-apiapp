import assert from "node:assert/strict";
import { test } from "node:test";
import type { Request, Response } from "express";
import { AuthController } from "../../../src/features/auth/auth.controller";
import type { AuthService } from "../../../src/features/auth/auth.service";
import type { RequestAuth } from "../../../src/middleware/auth";

test("current-user response includes the signed-in member profile fields", () => {
  let responseBody: unknown;
  const controller = new AuthController({} as AuthService);
  const response = {
    locals: {
      auth: {
        user: {
          id: "member-42",
          identityProvider: "MICROSOFT_ENTRA_EXTERNAL",
          objectId: "entra-object-42",
          userType: "EXTERNAL",
          applicationRole: null,
          approvalStatus: "APPROVED",
          email: "member@example.test",
          firstName: "Jordan",
          lastName: "Rivera",
          mobileNumber: "+1 555 010 0199",
          organizationName: "JKCF",
          registrationComplete: true,
          isActive: true,
          issuer: "https://issuer.example.test",
          tenantId: "tenant-42",
          subjectId: "subject-42",
        },
      } satisfies RequestAuth,
    },
    json: (body: unknown) => {
      responseBody = body;
      return response;
    },
  } as unknown as Response;

  controller.getCurrentUser({} as Request, response);

  assert.deepEqual(responseBody, {
    id: "member-42",
    userType: "EXTERNAL",
    applicationRole: null,
    approvalStatus: "APPROVED",
    email: "member@example.test",
    firstName: "Jordan",
    lastName: "Rivera",
    mobileNumber: "+1 555 010 0199",
    organizationName: "JKCF",
    registrationComplete: true,
    isActive: true,
  });
});
