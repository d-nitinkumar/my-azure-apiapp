import assert from "node:assert/strict";
import test from "node:test";
import type { AuthConfig } from "../../../src/config/auth";
import {
  ExternalProvisioningError,
  findExistingExternalCustomerAccount,
  provisionExternalCustomerAccount,
  updateExternalCustomerAccount,
} from "../../../src/identity/external-provisioning";
import type { MemberApplication } from "../../../src/identity/store";

const sampleConfig = {
  external: {
    tenantId: "11111111-1111-4111-8111-111111111111",
  },
  externalProvisioning: {
    clientId: "provisioner-client-id",
    clientSecret: "test-secret",
    tenantDomain: "sample.onmicrosoft.com",
  },
} as AuthConfig;

const sampleApplication = {
  id: "application:1",
  userType: "EXTERNAL",
  applicationRole: null,
  approvalStatus: "PENDING",
  email: "member@example.com",
  firstName: "Jamie",
  lastName: "Cooke",
  mobileNumber: "5551234567",
  organizationName: "Cooke School",
  registrationComplete: true,
  isActive: false,
  provisioningStatus: "IN_PROGRESS",
  createdAt: new Date("2026-01-01T00:00:00Z"),
  externalObjectId: null,
  applicationUserId: null,
} as MemberApplication;

function lookupFetcher(users: unknown[], inspectGraphRequest?: (url: URL) => void): typeof fetch {
  return async (input, init) => {
    if (String(input).endsWith("/oauth2/v2.0/token")) {
      return new Response(JSON.stringify({ access_token: "graph-test-token" }), { status: 200 });
    }
    const url = new URL(String(input));
    inspectGraphRequest?.(url);
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer graph-test-token");
    return new Response(JSON.stringify({ value: users }), { status: 200 });
  };
}

test("External ID account lookup reports no exact verified email identity", async () => {
  const result = await findExistingExternalCustomerAccount(
    sampleConfig,
    sampleApplication,
    lookupFetcher([]),
  );

  assert.deepEqual(result, { kind: "none" });
});

test("External ID account lookup finds one exact email identity in the configured tenant", async () => {
  const externalObjectId = "22222222-2222-4222-8222-222222222222";
  const result = await findExistingExternalCustomerAccount(
    sampleConfig,
    sampleApplication,
    lookupFetcher(
      [{
        id: externalObjectId,
        identities: [{
          signInType: "emailAddress",
          issuer: "sample.onmicrosoft.com",
          issuerAssignedId: "MEMBER@example.com",
        }],
      }],
      (url) => {
        assert.equal(url.origin + url.pathname, "https://graph.microsoft.com/v1.0/users");
        assert.equal(url.searchParams.get("$top"), "2");
        assert.equal(url.searchParams.get("$select"), "id,identities");
        assert.match(url.searchParams.get("$filter") ?? "", /member@example\.com/);
        assert.match(url.searchParams.get("$filter") ?? "", /sample\.onmicrosoft\.com/);
      },
    ),
  );

  assert.deepEqual(result, { kind: "match", externalObjectId });
});

test("External ID account lookup refuses ambiguous exact email identities", async () => {
  const result = await findExistingExternalCustomerAccount(
    sampleConfig,
    sampleApplication,
    lookupFetcher([
      {
        id: "22222222-2222-4222-8222-222222222222",
        identities: [{
          signInType: "emailAddress",
          issuer: "sample.onmicrosoft.com",
          issuerAssignedId: "member@example.com",
        }],
      },
      {
        id: "33333333-3333-4333-8333-333333333333",
        identities: [{
          signInType: "emailAddress",
          issuer: "sample.onmicrosoft.com",
          issuerAssignedId: "member@example.com",
        }],
      },
    ]),
  );

  assert.deepEqual(result, { kind: "ambiguous" });
});

test("External ID provisioning creates an email identity only after an app token is acquired", async () => {
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    requests.push({ url, init });
    if (url.endsWith("/oauth2/v2.0/token")) {
      return new Response(JSON.stringify({ access_token: "graph-test-token" }), { status: 200 });
    }
    return new Response(JSON.stringify({ id: "22222222-2222-4222-8222-222222222222" }), { status: 201 });
  };

  const objectId = await provisionExternalCustomerAccount(sampleConfig, sampleApplication, fetcher);
  assert.equal(objectId, "22222222-2222-4222-8222-222222222222");
  assert.equal(requests.length, 2);
  assert.match(requests[0].url, /11111111-1111-4111-8111-111111111111\/oauth2\/v2\.0\/token$/);
  assert.equal(requests[1].url, "https://graph.microsoft.com/v1.0/users");

  const body = JSON.parse(String(requests[1].init?.body)) as {
    identities: Array<{ signInType: string; issuer: string; issuerAssignedId: string }>;
    givenName: string;
    surname: string;
    passwordProfile: { password: string; forceChangePasswordNextSignIn: boolean };
    passwordPolicies: string;
  };
  assert.equal(body.givenName, "Jamie");
  assert.equal(body.surname, "Cooke");
  assert.ok(body.passwordProfile.password.length >= 50);
  assert.equal(body.passwordProfile.forceChangePasswordNextSignIn, true);
  assert.equal(body.passwordPolicies, "DisablePasswordExpiration");
  assert.deepEqual(body.identities, [{
    signInType: "emailAddress",
    issuer: "sample.onmicrosoft.com",
    issuerAssignedId: "member@example.com",
  }]);
  assert.equal(new Headers(requests[1].init?.headers).get("authorization"), "Bearer graph-test-token");
});

test("Graph provisioning errors expose only a safe error code", async () => {
  const fetcher: typeof fetch = async (input) => {
    if (String(input).endsWith("/oauth2/v2.0/token")) {
      return new Response(JSON.stringify({ access_token: "graph-test-token" }), { status: 200 });
    }
    return new Response(JSON.stringify({
      error: {
        code: "Request_ResourceNotFound",
        message: "private provider diagnostics",
      },
    }), { status: 404 });
  };

  await assert.rejects(
    provisionExternalCustomerAccount(sampleConfig, sampleApplication, fetcher),
    (error: unknown) => {
      assert.ok(error instanceof ExternalProvisioningError);
      assert.equal(error.code, "Request_ResourceNotFound");
      assert.equal(error.message, "External ID account provisioning or profile synchronization failed.");
      assert.equal(error.message.includes("private provider diagnostics"), false);
      return true;
    },
  );
});

test("External ID approval updates the matched account without changing its email identity", async () => {
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    requests.push({ url, init });
    if (url.endsWith("/oauth2/v2.0/token")) {
      return new Response(JSON.stringify({ access_token: "graph-test-token" }), { status: 200 });
    }
    return new Response(null, { status: 204 });
  };

  await updateExternalCustomerAccount(
    sampleConfig,
    { ...sampleApplication, firstName: "Updated", organizationName: "New School" },
    "33333333-3333-4333-8333-333333333333",
    fetcher,
  );

  assert.equal(requests.length, 2);
  assert.equal(
    requests[1].url,
    "https://graph.microsoft.com/v1.0/users/33333333-3333-4333-8333-333333333333",
  );
  assert.equal(requests[1].init?.method, "PATCH");
  const body = JSON.parse(String(requests[1].init?.body)) as Record<string, unknown>;
  assert.equal(body.givenName, "Updated");
  assert.equal(body.companyName, "New School");
  assert.equal(body.mobilePhone, "5551234567");
  assert.equal(body.accountEnabled, true);
  assert.equal("mail" in body, false);
  assert.equal("identities" in body, false);
});

test("External ID profile sync reports missing Graph write permission safely", async () => {
  const fetcher: typeof fetch = async (input) => {
    if (String(input).endsWith("/oauth2/v2.0/token")) {
      return new Response(JSON.stringify({ access_token: "graph-test-token" }), { status: 200 });
    }
    return new Response(JSON.stringify({
      error: {
        code: "Authorization_RequestDenied",
        message: "private provider diagnostics",
      },
    }), { status: 403 });
  };

  await assert.rejects(
    updateExternalCustomerAccount(
      sampleConfig,
      sampleApplication,
      "33333333-3333-4333-8333-333333333333",
      fetcher,
    ),
    (error: unknown) => {
      assert.ok(error instanceof ExternalProvisioningError);
      assert.equal(error.code, "USER_UPDATE_FORBIDDEN");
      assert.equal(error.message.includes("private provider diagnostics"), false);
      return true;
    },
  );
});

test("provisioning fails closed when its separate Graph app is not configured", async () => {
  let called = false;
  const fetcher: typeof fetch = async () => {
    called = true;
    return new Response("", { status: 500 });
  };

  await assert.rejects(
    provisionExternalCustomerAccount(
      { ...sampleConfig, externalProvisioning: null },
      sampleApplication,
      fetcher,
    ),
    (error: unknown) => error instanceof ExternalProvisioningError && error.code === "NOT_CONFIGURED",
  );
  assert.equal(called, false);
});
