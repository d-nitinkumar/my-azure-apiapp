import assert from "node:assert/strict";
import { test } from "node:test";
import {
  authReadiness,
  getAuthProviderForFlow,
  getAuthProviderForIdentity,
  getInvalidAuthEnvironment,
  getInvalidWorkforceAuthEnvironment,
  getMissingExternalProvisioningEnvironment,
  getMissingExternalFlowSetupEnvironment,
  readExternalFlowReadConfig,
  getMissingWorkforceAuthEnvironment,
  getMissingAuthEnvironment,
  isWorkforceDirectAuthConfigured,
  isExternalProvisioningConfigured,
  readAuthConfig,
  readExternalFlowSetupConfig,
  type AuthEnvironment,
} from "../../../src/config/auth";
import {
  createSessionId,
  decryptTokenBundle,
  encryptTokenBundle,
  hashSessionId,
  hashState,
  createApplicantResponseToken,
  hashApplicantResponseToken,
} from "../../../src/identity/crypto";
import {
  accessTokenMatchesUser,
  getExternalDiscoveryDocumentUrl,
  getAcceptedAccessTokenIssuers,
  getConfiguredStringClaim,
  getVerifiedIdentityType,
  tokensIdentifySameAccount,
} from "../../../src/identity/oidc";

const validEnvironment: AuthEnvironment = {
  MSSQL_CONNECTION_STRING: "Server=localhost;Database=portal_test;User Id=test;Password=not-a-secret;",
  MSSQL_SCHEMA: "b2c",
  SESSION_SECRET: "example-only-secret-for-auth-tests-not-a-production-value",
  APPLICATION_BASE_URL: "https://portal.example.test",
  API_PUBLIC_URL: "https://api.example.test",
  EXTERNAL_TENANT_ID: "11111111-1111-4111-8111-111111111111",
  EXTERNAL_CLIENT_ID: "22222222-2222-4222-8222-222222222222",
  EXTERNAL_CLIENT_SECRET: "example-only-client-secret",
  EXTERNAL_AUTHORITY: "https://identity.example.test/tenant/policy",
  EXTERNAL_ISSUER: "https://identity.example.test/tenant/v2.0",
  EXTERNAL_JWKS_URI: "https://identity.example.test/tenant/discovery/v2.0/keys",
  EXTERNAL_REDIRECT_URI: "https://api.example.test/api/v1/auth/callback",
  EXTERNAL_API_AUDIENCE: "api://example-api-id",
  EXTERNAL_API_SCOPE: "api://example-api-id/access_as_user",
  EXTERNAL_EMAIL_CLAIM: "email",
  EXTERNAL_FIRST_NAME_CLAIM: "given_name",
  EXTERNAL_LAST_NAME_CLAIM: "family_name",
};

const validWorkforceEnvironment: AuthEnvironment = {
  ...validEnvironment,
  WORKFORCE_TENANT_ID: "33333333-3333-4333-8333-333333333333",
  WORKFORCE_CLIENT_ID: "44444444-4444-4444-8444-444444444444",
  WORKFORCE_CLIENT_SECRET: "example-only-workforce-secret",
  WORKFORCE_AUTHORITY: "https://login.example.test/tenant/v2.0",
  WORKFORCE_ISSUER: "https://login.example.test/tenant/v2.0",
  WORKFORCE_JWKS_URI: "https://login.example.test/tenant/discovery/v2.0/keys",
  WORKFORCE_REDIRECT_URI: "https://api.example.test/api/v1/auth/workforce/callback",
  WORKFORCE_API_AUDIENCE: "api://workforce-api-id",
  WORKFORCE_API_SCOPE: "api://workforce-api-id/access_as_user",
  WORKFORCE_EMAIL_CLAIM: "preferred_username",
  WORKFORCE_FIRST_NAME_CLAIM: "given_name",
  WORKFORCE_LAST_NAME_CLAIM: "family_name",
  WORKFORCE_EMAIL_DOMAINS: "company.example.test",
};

test("auth readiness fails closed when required configuration is absent", () => {
  assert.ok(getMissingAuthEnvironment({}).includes("EXTERNAL_CLIENT_SECRET"));
  const readiness = authReadiness({});
  assert.equal(readiness.configurationReady, false);
  assert.equal(readiness.customerReady, false);
  assert.equal(readiness.workforceReady, false);
  assert.equal(readiness.workforceDirectConfigured, false);
  assert.equal(readiness.databaseConfigured, false);
  assert.equal(readiness.databaseStatus, "not_configured");
  assert.ok(readiness.missingSettings.includes("EXTERNAL_CLIENT_SECRET"));
  assert.deepEqual(readiness.invalidSettings, []);
});

test("External ID provisioning requires a separate Microsoft Graph app", () => {
  assert.deepEqual(
    getMissingExternalProvisioningEnvironment(validEnvironment),
    ["EXTERNAL_GRAPH_CLIENT_ID", "EXTERNAL_GRAPH_CLIENT_SECRET", "EXTERNAL_TENANT_DOMAIN"],
  );
  const environment = {
    ...validEnvironment,
    EXTERNAL_GRAPH_CLIENT_ID: "33333333-3333-4333-8333-333333333333",
    EXTERNAL_GRAPH_CLIENT_SECRET: "example-only-graph-secret",
    EXTERNAL_TENANT_DOMAIN: "sample.onmicrosoft.com",
  };
  const config = readAuthConfig(environment);
  assert.equal(authReadiness(environment).externalProvisioningReady, true);
  assert.deepEqual(config.externalProvisioning, {
    clientId: environment.EXTERNAL_GRAPH_CLIENT_ID,
    clientSecret: environment.EXTERNAL_GRAPH_CLIENT_SECRET,
    tenantDomain: environment.EXTERNAL_TENANT_DOMAIN,
  });
  assert.equal(
    isExternalProvisioningConfigured({ ...environment, EXTERNAL_TENANT_DOMAIN: "https://invalid.test" }),
    false,
  );
});

test("External ID sign-up setup uses a separate, temporary Graph admin app", () => {
  assert.deepEqual(getMissingExternalFlowSetupEnvironment({}), [
    "EXTERNAL_TENANT_ID",
    "EXTERNAL_CLIENT_ID",
    "EXTERNAL_FLOW_ADMIN_CLIENT_ID",
    "EXTERNAL_FLOW_ADMIN_CLIENT_SECRET",
  ]);
  const environment = {
    ...validEnvironment,
    EXTERNAL_FLOW_ADMIN_CLIENT_ID: "33333333-3333-4333-8333-333333333333",
    EXTERNAL_FLOW_ADMIN_CLIENT_SECRET: "example-only-flow-admin-secret",
    EXTERNAL_USER_FLOW_ID: "55555555-5555-4555-8555-555555555555",
  };
  assert.deepEqual(readExternalFlowSetupConfig(environment), {
    tenantId: "11111111-1111-4111-8111-111111111111",
    externalClientId: "22222222-2222-4222-8222-222222222222",
    userFlowId: environment.EXTERNAL_USER_FLOW_ID,
    adminClientId: environment.EXTERNAL_FLOW_ADMIN_CLIENT_ID,
    adminClientSecret: environment.EXTERNAL_FLOW_ADMIN_CLIENT_SECRET,
  });
  assert.throws(
    () => readExternalFlowSetupConfig({
      ...environment,
      EXTERNAL_USER_FLOW_ID: "not-a-guid",
    }),
    /EXTERNAL_USER_FLOW_ID must be a user-flow GUID/,
  );
});

test("External ID sign-up status uses a separately configured read-only Graph app", () => {
  assert.equal(readExternalFlowReadConfig(validEnvironment), null);
  const readClientId = "66666666-6666-4666-8666-666666666666";
  const environment = {
    ...validEnvironment,
    EXTERNAL_GRAPH_CLIENT_ID: "77777777-7777-4777-8777-777777777777",
    EXTERNAL_GRAPH_CLIENT_SECRET: "example-only-provision-secret",
    EXTERNAL_FLOW_ADMIN_CLIENT_ID: "88888888-8888-4888-8888-888888888888",
    EXTERNAL_FLOW_ADMIN_CLIENT_SECRET: "example-only-flow-admin-secret",
    EXTERNAL_FLOW_READ_CLIENT_ID: readClientId,
    EXTERNAL_FLOW_READ_CLIENT_SECRET: "example-only-flow-read-secret",
  };
  assert.deepEqual(readExternalFlowReadConfig(environment), {
    tenantId: validEnvironment.EXTERNAL_TENANT_ID,
    externalClientId: validEnvironment.EXTERNAL_CLIENT_ID,
    userFlowId: null,
    readClientId,
    readClientSecret: environment.EXTERNAL_FLOW_READ_CLIENT_SECRET,
  });
  assert.throws(
    () => readExternalFlowReadConfig({
      ...environment,
      EXTERNAL_FLOW_READ_CLIENT_ID: "not-a-guid",
    }),
    /EXTERNAL_FLOW_READ_CLIENT_ID must be an application GUID/,
  );
  assert.throws(
    () => readExternalFlowReadConfig({
      ...environment,
      EXTERNAL_FLOW_READ_CLIENT_ID: environment.EXTERNAL_FLOW_ADMIN_CLIENT_ID,
    }),
    /app registration separate from provisioning and flow administration/,
  );
});

test("readiness separates configuration from SQL Server connectivity", () => {
  const configured = authReadiness(validEnvironment, "connected");
  assert.equal(configured.configurationReady, true);
  assert.equal(configured.databaseStatus, "connected");
  assert.equal(configured.customerReady, true);
  assert.equal(configured.workforceReady, false);
  assert.equal(configured.workforceDirectConfigured, false);

  const notChecked = authReadiness(
    { ...validEnvironment, EXTERNAL_TENANT_ID: undefined },
    "not_checked",
  );
  assert.equal(notChecked.configurationReady, false);
  assert.equal(notChecked.databaseStatus, "not_checked");
  assert.equal(notChecked.customerReady, false);

  const databaseUnavailable = authReadiness(validWorkforceEnvironment, "unavailable");
  assert.equal(databaseUnavailable.configurationReady, true);
  assert.equal(databaseUnavailable.customerReady, false);
  assert.equal(databaseUnavailable.workforceReady, false);
});

test("direct Workforce tenant readiness is independent from External ID readiness", () => {
  assert.equal(getMissingWorkforceAuthEnvironment(validEnvironment).includes("WORKFORCE_CLIENT_SECRET"), true);
  assert.deepEqual(getInvalidWorkforceAuthEnvironment(validEnvironment), []);
  assert.equal(isWorkforceDirectAuthConfigured(validEnvironment), false);

  const workforceReady = authReadiness(validWorkforceEnvironment, "connected");
  assert.equal(workforceReady.configurationReady, true);
  assert.equal(workforceReady.customerReady, true);
  assert.equal(workforceReady.workforceDirectConfigured, true);
  assert.equal(workforceReady.workforceReady, true);
  assert.deepEqual(workforceReady.workforceMissingSettings, []);
  assert.deepEqual(workforceReady.workforceInvalidSettings, []);
  assert.deepEqual(readAuthConfig(validWorkforceEnvironment).workforceEmailDomains, [
    "company.example.test",
  ]);

  const missingDomains = { ...validWorkforceEnvironment, WORKFORCE_EMAIL_DOMAINS: "" };
  assert.equal(isWorkforceDirectAuthConfigured(missingDomains), false);
  assert.ok(
    getMissingWorkforceAuthEnvironment(missingDomains).includes("WORKFORCE_EMAIL_DOMAINS"),
  );

  const invalidDomains = {
    ...validWorkforceEnvironment,
    WORKFORCE_EMAIL_DOMAINS: "company.example.test, *.example.test",
  };
  assert.deepEqual(getInvalidWorkforceAuthEnvironment(invalidDomains), [
    "WORKFORCE_EMAIL_DOMAINS",
  ]);
  assert.equal(authReadiness(invalidDomains, "connected").workforceReady, false);

  const legacyCallback = {
    ...validWorkforceEnvironment,
    WORKFORCE_REDIRECT_URI: "https://api.example.test/api/auth/workforce/callback",
  };
  assert.deepEqual(
    getInvalidWorkforceAuthEnvironment(legacyCallback),
    ["WORKFORCE_REDIRECT_URI"],
  );

  const duplicateCallback = {
    ...validWorkforceEnvironment,
    WORKFORCE_REDIRECT_URI: "https://api.example.test/api/v1/auth/callback",
  };
  assert.deepEqual(
    getInvalidWorkforceAuthEnvironment(duplicateCallback),
    ["WORKFORCE_REDIRECT_URI"],
  );
  assert.equal(authReadiness(duplicateCallback, "connected").workforceReady, false);
});

test("invalid configuration diagnostics expose setting names, never values", () => {
  const privateValue = "password-that-must-not-be-returned";
  const invalid = getInvalidAuthEnvironment({
    ...validEnvironment,
    MSSQL_CONNECTION_STRING: `Database=community;Password=${privateValue}`,
    MSSQL_SCHEMA: "b2c;DROP",
    SESSION_SECRET: "short",
  });
  assert.deepEqual(invalid, ["MSSQL_CONNECTION_STRING", "MSSQL_SCHEMA", "SESSION_SECRET"]);
  assert.equal(invalid.join(" ").includes(privateValue), false);
  assert.deepEqual(
    getInvalidAuthEnvironment({
      ...validEnvironment,
      EXTERNAL_REDIRECT_URI: "https://api.example.test/api/auth/callback",
    }),
    ["EXTERNAL_REDIRECT_URI"],
  );
});

test("local API public URL must not target the HTTP API listener with HTTPS", () => {
  const invalidLocalApiUrl: AuthEnvironment = {
    ...validWorkforceEnvironment,
    PORT: "8080",
    API_PUBLIC_URL: "https://localhost:8080",
    EXTERNAL_REDIRECT_URI: "https://localhost:8080/api/v1/auth/callback",
    WORKFORCE_REDIRECT_URI: "https://localhost:8080/api/v1/auth/workforce/callback",
  };
  assert.deepEqual(getInvalidAuthEnvironment(invalidLocalApiUrl), ["API_PUBLIC_URL"]);
  assert.deepEqual(authReadiness(invalidLocalApiUrl).invalidSettings, ["API_PUBLIC_URL"]);

  const httpsWebProxyUrl: AuthEnvironment = {
    ...validWorkforceEnvironment,
    PORT: "8080",
    API_PUBLIC_URL: "https://localhost:5173",
    EXTERNAL_REDIRECT_URI: "https://localhost:5173/api/v1/auth/callback",
    WORKFORCE_REDIRECT_URI: "https://localhost:5173/api/v1/auth/workforce/callback",
  };
  assert.deepEqual(getInvalidAuthEnvironment(httpsWebProxyUrl), []);
});

test("auth config validates the configured schema, tenant, and logout origin", () => {
  const config = readAuthConfig(validEnvironment);
  assert.equal(config.schema, "b2c");
  assert.equal(config.external.postLogoutRedirectUri, null);
  assert.equal(config.workforce, null);

  assert.throws(
    () => readAuthConfig({ ...validEnvironment, MSSQL_SCHEMA: "b2c; DROP TABLE users" }),
    /MSSQL_SCHEMA/,
  );
  assert.throws(
    () => readAuthConfig({ ...validEnvironment, EXTERNAL_TENANT_ID: "common" }),
    /EXTERNAL_TENANT_ID/,
  );
  assert.throws(
    () =>
      readAuthConfig({
        ...validEnvironment,
        EXTERNAL_POST_LOGOUT_REDIRECT_URI: "https://different.example.test/",
      }),
    /EXTERNAL_POST_LOGOUT_REDIRECT_URI/,
  );
});

test("direct Workforce configuration selects its own tenant, callback, and app identity", () => {
  const config = readAuthConfig(validWorkforceEnvironment);
  assert.equal(config.external.identityProvider, "MICROSOFT_ENTRA_EXTERNAL");
  assert.equal(config.workforce?.identityProvider, "MICROSOFT_ENTRA_WORKFORCE");
  assert.equal(config.workforce?.tenantId, validWorkforceEnvironment.WORKFORCE_TENANT_ID);
  assert.equal(
    config.workforce?.redirectUri,
    validWorkforceEnvironment.WORKFORCE_REDIRECT_URI,
  );
  assert.equal(getAuthProviderForFlow(config, "customer"), config.external);
  assert.equal(getAuthProviderForFlow(config, "register"), config.external);
  assert.equal(getAuthProviderForFlow(config, "workforce"), config.workforce);
  assert.equal(
    getAuthProviderForIdentity(config, "MICROSOFT_ENTRA_WORKFORCE"),
    config.workforce,
  );
  assert.equal(getAuthProviderForIdentity(config, "UNKNOWN_PROVIDER"), null);
});

test("only the direct Workforce login flow creates an internal identity", () => {
  assert.equal(getVerifiedIdentityType("workforce"), "INTERNAL");
  assert.equal(getVerifiedIdentityType("customer"), "EXTERNAL");
  assert.equal(getVerifiedIdentityType("register"), "EXTERNAL");
  assert.equal(
    getConfiguredStringClaim({ preferred_username: "person@example.test" }, "preferred_username"),
    "person@example.test",
  );
});

test("OIDC tokens are matched by tenant object ID across different audiences", () => {
  assert.equal(
    tokensIdentifySameAccount(
      { sub: "client-subject", oid: "workforce-object", tid: validWorkforceEnvironment.WORKFORCE_TENANT_ID },
      { sub: "api-subject", oid: "workforce-object", tid: validWorkforceEnvironment.WORKFORCE_TENANT_ID },
    ),
    true,
  );
  assert.equal(
    tokensIdentifySameAccount(
      { sub: "client-subject", oid: "one-object" },
      { sub: "api-subject", oid: "another-object" },
    ),
    false,
  );
  assert.equal(
    accessTokenMatchesUser(
      { sub: "api-subject", oid: "workforce-object" },
      { objectId: "workforce-object", subjectId: "client-subject" },
    ),
    true,
  );
  assert.equal(
    accessTokenMatchesUser(
      { sub: "api-subject" },
      { objectId: null, subjectId: "client-subject" },
    ),
    false,
  );
});

test("access-token issuer compatibility is limited to the configured Workforce tenant", () => {
  const config = readAuthConfig(validWorkforceEnvironment);
  assert.deepEqual(getAcceptedAccessTokenIssuers(config.workforce!), [
    validWorkforceEnvironment.WORKFORCE_ISSUER,
    `https://sts.windows.net/${validWorkforceEnvironment.WORKFORCE_TENANT_ID}/`,
  ]);
  assert.deepEqual(getAcceptedAccessTokenIssuers(config.external), [
    validEnvironment.EXTERNAL_ISSUER,
  ]);
});

test("External ID discovery uses the configured authority metadata endpoint", () => {
  assert.equal(
    getExternalDiscoveryDocumentUrl("https://identity.example.test/tenant/policy", "client-id").href,
    "https://identity.example.test/tenant/policy/.well-known/openid-configuration",
  );
  assert.equal(
    getExternalDiscoveryDocumentUrl(
      "https://identity.example.test/tenant/.well-known/openid-configuration",
      "client-id",
    ).href,
    "https://identity.example.test/tenant/.well-known/openid-configuration",
  );
  assert.equal(
    getExternalDiscoveryDocumentUrl(
      "https://member-tenant.ciamlogin.com/member-tenant.onmicrosoft.com/v2.0",
      "external-app-id",
    ).href,
    "https://member-tenant.ciamlogin.com/member-tenant.onmicrosoft.com/v2.0/.well-known/openid-configuration?appid=external-app-id",
  );
});

test("local account email verification is delegated to the configured External ID user flow", () => {
  const localFlowEnvironment = {
    ...validEnvironment,
    EXTERNAL_EMAIL_VERIFIED_CLAIM: undefined,
    EXTERNAL_EMAIL_VERIFIED_VALUE: undefined,
  };
  const readiness = authReadiness(localFlowEnvironment, "connected");
  assert.equal(readiness.configurationReady, true);
  assert.equal(readiness.customerReady, true);
  assert.ok(!getMissingAuthEnvironment(localFlowEnvironment).includes("EXTERNAL_EMAIL_VERIFIED_CLAIM"));
});

test("session identifiers are opaque and token bundles are authenticated-encrypted", () => {
  const sessionId = createSessionId();
  assert.equal(sessionId.length, 43);
  assert.equal(hashSessionId(sessionId), hashSessionId(sessionId));
  assert.notEqual(hashState("state-a"), hashState("state-b"));

  const tokenBundle = {
    accessToken: "access-token-example",
    refreshToken: "refresh-token-example",
    idToken: "id-token-example",
  };
  const encrypted = encryptTokenBundle(tokenBundle, validEnvironment.SESSION_SECRET!);
  assert.deepEqual(
    decryptTokenBundle<typeof tokenBundle>(encrypted, validEnvironment.SESSION_SECRET!),
    tokenBundle,
  );
  assert.throws(
    () => decryptTokenBundle(encrypted, "a-different-session-secret-that-is-long-enough"),
  );
  assert.equal(encrypted.ciphertext.includes(Buffer.from(tokenBundle.accessToken)), false);
});

test("applicant response tokens are random capabilities stored as one-way hashes", () => {
  const first = createApplicantResponseToken();
  const second = createApplicantResponseToken();
  assert.equal(first.length, 43);
  assert.notEqual(first, second);
  assert.equal(hashApplicantResponseToken(first).length, 64);
  assert.notEqual(hashApplicantResponseToken(first), first);
  assert.equal(hashApplicantResponseToken(first), hashApplicantResponseToken(first));
});
