import assert from "node:assert/strict";
import { test } from "node:test";
import type { Request, Response } from "express";
import type { AuthConfig } from "../../../src/config/auth";
import { AuthController } from "../../../src/features/auth/auth.controller";
import type { AuthService } from "../../../src/features/auth/auth.service";
import { AUTH_COOKIE_NAME } from "../../../src/middleware/auth";

test("logout deletes the current session row and clears its browser cookie", async () => {
  const calls: {
    deletedSessionHash?: string;
    clearedCookie?: string;
    responseBody?: unknown;
  } = {};
  const service = {
    getSession: async () => null,
    deleteSession: async (_config: AuthConfig, sessionIdHash: string) => {
      calls.deletedSessionHash = sessionIdHash;
    },
  } as unknown as AuthService;
  const controller = new AuthController(
    service,
    () => ({ sessionSecret: "test-only-secret" }) as AuthConfig,
  );
  const response = {
    locals: {
      auth: {
        sessionIdHash: "hashed-session-id",
        user: { identityProvider: "MICROSOFT_ENTRA_EXTERNAL" },
      },
    },
    clearCookie: (name: string) => {
      calls.clearedCookie = name;
      return response;
    },
    json: (body: unknown) => {
      calls.responseBody = body;
      return response;
    },
  } as unknown as Response;

  await controller.logout({} as Request, response);

  assert.equal(calls.deletedSessionHash, "hashed-session-id");
  assert.equal(calls.clearedCookie, AUTH_COOKIE_NAME);
  assert.deepEqual(calls.responseBody, { providerLogoutUrl: null });
});
