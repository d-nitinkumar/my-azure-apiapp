import assert from "node:assert/strict";
import test from "node:test";
import type { ExternalFlowSetupConfig } from "../../../src/config/auth";
import {
  checkExternalSelfServiceSignup,
  disableExternalSelfServiceSignup,
  ExternalSignupFlowError,
} from "../../../src/identity/external-signup-flow";

const setupConfig: ExternalFlowSetupConfig = {
  tenantId: "11111111-1111-4111-8111-111111111111",
  externalClientId: "22222222-2222-4222-8222-222222222222",
  userFlowId: null,
  adminClientId: "33333333-3333-4333-8333-333333333333",
  adminClientSecret: "example-only-temporary-secret",
};

const flowId = "44444444-4444-4444-8444-444444444444";
const externalClientId = setupConfig.externalClientId;
const readConfig = {
  tenantId: setupConfig.tenantId,
  externalClientId: setupConfig.externalClientId,
  userFlowId: flowId,
  readClientId: "55555555-5555-4555-8555-555555555555",
  readClientSecret: "example-only-read-secret",
};

test("locks sign-up for the External ID flow linked to the member app and verifies it", async () => {
  let signUpAllowed = true;
  let patchCount = 0;
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    requests.push({ url, init });
    if (url.endsWith("/oauth2/v2.0/token")) {
      return new Response(JSON.stringify({ access_token: "flow-admin-token" }), { status: 200 });
    }
    if (url.includes("/identity/authenticationEventsFlows?$filter=")) {
      return new Response(JSON.stringify({
        value: [{
          id: flowId,
          displayName: "Member sign-in",
          "@odata.type": "#microsoft.graph.externalUsersSelfServiceSignUpEventsFlow",
          conditions: {
            applications: {
              includeAllApplications: false,
              includeApplications: [{ appId: externalClientId }],
            },
          },
          onInteractiveAuthFlowStart: { isSignUpAllowed: signUpAllowed },
        }],
      }), { status: 200 });
    }
    if (String(init?.method).toUpperCase() === "PATCH") {
      patchCount += 1;
      const body = JSON.parse(String(init?.body)) as {
        onInteractiveAuthFlowStart: { isSignUpAllowed: boolean };
      };
      signUpAllowed = body.onInteractiveAuthFlowStart.isSignUpAllowed;
      return new Response(null, { status: 204 });
    }
    if (url.includes(`/identity/authenticationEventsFlows/${flowId}`)) {
      return new Response(JSON.stringify({
        id: flowId,
        displayName: "Member sign-in",
        "@odata.type": "#microsoft.graph.externalUsersSelfServiceSignUpEventsFlow",
        onInteractiveAuthFlowStart: { isSignUpAllowed: signUpAllowed },
      }), { status: 200 });
    }
    return new Response("", { status: 404 });
  };

  const result = await disableExternalSelfServiceSignup(setupConfig, fetcher);
  assert.deepEqual(result, {
    flowId,
    displayName: "Member sign-in",
    changed: true,
  });
  assert.equal(signUpAllowed, false);
  assert.equal(patchCount, 1);
  assert.ok(requests.some(({ url }) => decodeURIComponent(url).includes(externalClientId)));
  const patch = requests.find(({ init }) => String(init?.method).toUpperCase() === "PATCH");
  assert.equal(new Headers(patch?.init?.headers).get("authorization"), "Bearer flow-admin-token");
});

test("does not patch a flow that is already sign-in-only", async () => {
  let patchCount = 0;
  const fetcher: typeof fetch = async (input) => {
    const url = String(input);
    if (url.endsWith("/oauth2/v2.0/token")) {
      return new Response(JSON.stringify({ access_token: "flow-admin-token" }), { status: 200 });
    }
    if (url.includes("/identity/authenticationEventsFlows?$filter=")) {
      return new Response(JSON.stringify({
        value: [{
          id: flowId,
          displayName: "Member sign-in",
          "@odata.type": "#microsoft.graph.externalUsersSelfServiceSignUpEventsFlow",
          conditions: {
            applications: {
              includeAllApplications: false,
              includeApplications: [{ appId: externalClientId }],
            },
          },
          onInteractiveAuthFlowStart: { isSignUpAllowed: false },
        }],
      }), { status: 200 });
    }
    if (url.includes(`/identity/authenticationEventsFlows/${flowId}`)) {
      return new Response(JSON.stringify({
        id: flowId,
        displayName: "Member sign-in",
        "@odata.type": "#microsoft.graph.externalUsersSelfServiceSignUpEventsFlow",
        onInteractiveAuthFlowStart: { isSignUpAllowed: false },
      }), { status: 200 });
    }
    patchCount += 1;
    return new Response(null, { status: 204 });
  };

  const result = await disableExternalSelfServiceSignup(setupConfig, fetcher);
  assert.equal(result.changed, false);
  assert.equal(patchCount, 0);
});

test("fails closed when the member app has no matching sign-up flow", async () => {
  const fetcher: typeof fetch = async (input) => {
    if (String(input).endsWith("/oauth2/v2.0/token")) {
      return new Response(JSON.stringify({ access_token: "flow-admin-token" }), { status: 200 });
    }
    return new Response(JSON.stringify({ value: [] }), { status: 200 });
  };
  await assert.rejects(
    disableExternalSelfServiceSignup(setupConfig, fetcher),
    (error: unknown) => error instanceof ExternalSignupFlowError && error.code === "FLOW_NOT_FOUND",
  );
});

test("refuses to change an explicitly named flow not linked to the member app", async () => {
  const fetcher: typeof fetch = async (input) => {
    const url = String(input);
    if (url.endsWith("/oauth2/v2.0/token")) {
      return new Response(JSON.stringify({ access_token: "flow-admin-token" }), { status: 200 });
    }
    return new Response(JSON.stringify({
      id: flowId,
      displayName: "Other app flow",
      "@odata.type": "#microsoft.graph.externalUsersSelfServiceSignUpEventsFlow",
      conditions: {
        applications: {
          includeAllApplications: false,
          includeApplications: [{ appId: "99999999-9999-4999-8999-999999999999" }],
        },
      },
      onInteractiveAuthFlowStart: { isSignUpAllowed: true },
    }), { status: 200 });
  };

  await assert.rejects(
    disableExternalSelfServiceSignup({ ...setupConfig, userFlowId: flowId }, fetcher),
    (error: unknown) =>
      error instanceof ExternalSignupFlowError &&
      error.code === "FLOW_NOT_LINKED_TO_EXTERNAL_APP",
  );
});

test("read-only check reports enabled and disabled states without changing the flow", async () => {
  for (const [signUpAllowed, expected] of [[true, "enabled"], [false, "disabled"]] as const) {
    let patchCount = 0;
    let flowReadCount = 0;
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    const fetcher: typeof fetch = async (input, init) => {
      const url = String(input);
      requests.push({ url, init });
      if (url.endsWith("/oauth2/v2.0/token")) {
        return new Response(JSON.stringify({ access_token: "flow-read-token" }), { status: 200 });
      }
      if (String(init?.method).toUpperCase() === "PATCH") {
        patchCount += 1;
        return new Response(null, { status: 204 });
      }
      if (url.includes(`/identity/authenticationEventsFlows/${flowId}`)) {
        flowReadCount += 1;
        return new Response(JSON.stringify({
          id: flowId,
          displayName: "Member sign-in",
          "@odata.type": "#microsoft.graph.externalUsersSelfServiceSignUpEventsFlow",
          conditions: {
            applications: {
              includeAllApplications: false,
              includeApplications: [{ appId: externalClientId }],
            },
          },
          onInteractiveAuthFlowStart: { isSignUpAllowed: signUpAllowed },
        }), { status: 200 });
      }
      return new Response("", { status: 404 });
    };

    assert.equal(await checkExternalSelfServiceSignup(readConfig, fetcher), expected);
    assert.equal(flowReadCount, 2);
    assert.equal(patchCount, 0);
    const tokenRequest = requests.find(({ url }) => url.endsWith("/oauth2/v2.0/token"));
    const tokenBody = new URLSearchParams(String(tokenRequest?.init?.body));
    assert.equal(tokenBody.get("client_id"), readConfig.readClientId);
    assert.equal(tokenBody.get("client_secret"), readConfig.readClientSecret);
    assert.equal(tokenBody.get("scope"), "https://graph.microsoft.com/.default");
    assert.ok(requests.every(({ init }) => String(init?.method ?? "GET").toUpperCase() === "GET" ||
      String(init?.method).toUpperCase() === "POST"));
  }
});

test("read-only check fails safely when the sign-up setting is missing", async () => {
  const fetcher: typeof fetch = async (input) => {
    const url = String(input);
    if (url.endsWith("/oauth2/v2.0/token")) {
      return new Response(JSON.stringify({ access_token: "flow-read-token" }), { status: 200 });
    }
    return new Response(JSON.stringify({
      id: flowId,
      displayName: "Member sign-in",
      "@odata.type": "#microsoft.graph.externalUsersSelfServiceSignUpEventsFlow",
      conditions: {
        applications: {
          includeApplications: [{ appId: externalClientId }],
        },
      },
      onInteractiveAuthFlowStart: {},
    }), { status: 200 });
  };

  await assert.rejects(
    checkExternalSelfServiceSignup(readConfig, fetcher),
    (error: unknown) =>
      error instanceof ExternalSignupFlowError &&
      error.code === "SIGN_UP_SETTING_INVALID",
  );
});
