import assert from "node:assert/strict";
import { test } from "node:test";
import type { AuthConfig } from "../../../src/config/auth";
import type { AuthRepository } from "../../../src/features/auth/auth.repository";
import { AuthService } from "../../../src/features/auth/auth.service";

let externalLookupCount = 0;
const repository = {
  findExternalUserEmail: async () => {
    externalLookupCount += 1;
    return { kind: "match" as const };
  },
} as unknown as AuthRepository;
const service = new AuthService(repository);

const config = {
  workforce: {} as NonNullable<AuthConfig["workforce"]>,
  workforceEmailDomains: ["company.example.test"],
} as AuthConfig;

test("single sign-in routes an exact internal email domain to Workforce", async () => {
  assert.equal(await service.resolveLoginFlow(config, "employee@company.example.test"), "workforce");
});

test("single sign-in normalizes email case before matching the internal domain", async () => {
  assert.equal(await service.resolveLoginFlow(config, " Employee@COMPANY.EXAMPLE.TEST "), "workforce");
});

test("single sign-in routes all non-internal domains to External ID", async () => {
  assert.equal(await service.resolveLoginFlow(config, "member@gmail.com"), "customer");
});

test("a lookalike domain does not match the internal domain allowlist", async () => {
  assert.equal(await service.resolveLoginFlow(config, "employee@notcompany.example.test"), "customer");
});

test("provider routing uses the domain allowlist without looking up account records", async () => {
  externalLookupCount = 0;
  await service.resolveLoginFlow(config, "member@gmail.com");
  assert.equal(externalLookupCount, 0);
});

test("an internal domain cannot silently fall back when Workforce is unavailable", async () => {
  await assert.rejects(
    service.resolveLoginFlow(
      { ...config, workforce: null } as AuthConfig,
      "employee@company.example.test",
    ),
    /Workforce sign-in is not configured/,
  );
});

test("single sign-in fails closed when no internal domains are configured", async () => {
  await assert.rejects(
    service.resolveLoginFlow(
      { ...config, workforceEmailDomains: [] } as AuthConfig,
      "member@gmail.com",
    ),
    /domain allowlist is not configured/,
  );
});
