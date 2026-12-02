import assert from "node:assert/strict";
import { test } from "node:test";
import type { AuthConfig, EntraProviderConfig } from "../../../src/config/auth";
import type { AuthRepository } from "../../../src/features/auth/auth.repository";
import {
  AuthService,
  LoginEmailMismatchError,
} from "../../../src/features/auth/auth.service";
import type { LoginTransaction } from "../../../src/identity/oidc";
import type { AuthTransaction } from "../../../src/identity/store";

const workforceProvider = {
  key: "workforce",
  identityProvider: "MICROSOFT_ENTRA_WORKFORCE",
  tenantId: "workforce-tenant",
  issuer: "https://login.microsoftonline.com/workforce-tenant/v2.0",
  emailClaim: "email",
  firstNameClaim: "given_name",
  lastNameClaim: "family_name",
} as EntraProviderConfig;

const externalProvider = {
  ...workforceProvider,
  key: "external",
  identityProvider: "MICROSOFT_ENTRA_EXTERNAL",
  tenantId: "external-tenant",
  issuer: "https://external.example.test/external-tenant/v2.0",
} as EntraProviderConfig;

const config = {
  workforce: workforceProvider,
  external: {} as EntraProviderConfig,
  sessionSecret: "test-session-secret",
} as AuthConfig;

const checks = {
  state: "state",
  nonce: "nonce",
  codeVerifier: "verifier",
};

function makeService(
  email: string,
  counts: { upserts: number; sessions: number },
  saveTransaction?: (transaction: AuthTransaction) => void,
  provider: EntraProviderConfig = workforceProvider,
) {
  const repository = {
    createTransaction: async (_config: AuthConfig, transaction: AuthTransaction) => {
      saveTransaction?.(transaction);
    },
    upsertUser: async () => {
      counts.upserts += 1;
      return { id: "application-user-1" };
    },
    createSession: async () => {
      counts.sessions += 1;
    },
  } as unknown as AuthRepository;
  const service = new AuthService(repository, async () => ({
    claims: {
      iss: provider.issuer,
      tid: provider.tenantId,
      sub: "subject-1",
      email,
      given_name: "Test",
      family_name: "Employee",
    },
    tokenBundle: {
      accessToken: "access-token",
      refreshToken: null,
      idToken: "id-token",
      expiresAt: Date.now() + 60_000,
    },
  }));
  return service;
}

test("stores a normalized email with the login transaction", async () => {
  let saved: AuthTransaction | undefined;
  const service = makeService("employee@example.test", { upserts: 0, sessions: 0 }, (transaction) => {
    saved = transaction;
  });
  const transaction: LoginTransaction = {
    state: "oidc-state",
    nonce: "oidc-nonce",
    codeVerifier: "pkce-verifier",
    authorizationUrl: new URL("https://login.example.test/authorize"),
  };

  await service.saveLoginTransaction(
    config,
    "workforce",
    transaction,
    "https://api.example.test/api/v1/auth/callback",
    "  Employee@Example.Test ",
  );

  assert.equal(saved?.expectedEmail, "employee@example.test");
});

test("rejects a different authenticated account before creating a user or session", async () => {
  const counts = { upserts: 0, sessions: 0 };
  const service = makeService("other.employee@example.test", counts);

  await assert.rejects(
    service.completeLogin(
      config,
      "workforce",
      new URL("https://api.example.test/api/v1/auth/callback?code=code&state=state"),
      checks,
      "employee@example.test",
    ),
    LoginEmailMismatchError,
  );
  assert.deepEqual(counts, { upserts: 0, sessions: 0 });
});

test("rejects a different External ID account before creating a user or session", async () => {
  const counts = { upserts: 0, sessions: 0 };
  const service = makeService("another.member@example.test", counts, undefined, externalProvider);

  await assert.rejects(
    service.completeLogin(
      { ...config, external: externalProvider },
      "customer",
      new URL("https://api.example.test/api/v1/auth/callback?code=code&state=state"),
      checks,
      "member@example.test",
    ),
    LoginEmailMismatchError,
  );
  assert.deepEqual(counts, { upserts: 0, sessions: 0 });
});

test("allows a matching account regardless of email case or surrounding whitespace", async () => {
  const counts = { upserts: 0, sessions: 0 };
  const service = makeService(" Employee@Example.Test ", counts);

  await service.completeLogin(
    config,
    "workforce",
    new URL("https://api.example.test/api/v1/auth/callback?code=code&state=state"),
    checks,
    "employee@example.test",
  );

  assert.deepEqual(counts, { upserts: 1, sessions: 1 });
});
