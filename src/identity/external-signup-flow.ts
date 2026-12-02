import type {
  ExternalFlowReadConfig,
  ExternalFlowSetupConfig,
} from "../config/auth";

const GRAPH_URL = "https://graph.microsoft.com/v1.0";
const FLOW_TYPE = "#microsoft.graph.externalUsersSelfServiceSignUpEventsFlow";
const INTERACTIVE_FLOW_TYPE =
  "#microsoft.graph.onInteractiveAuthFlowStartExternalUsersSelfServiceSignUp";

type FlowRecord = {
  id?: unknown;
  displayName?: unknown;
  "@odata.type"?: unknown;
  conditions?: {
    applications?: {
      includeAllApplications?: unknown;
      includeApplications?: unknown;
    };
  };
  onInteractiveAuthFlowStart?: {
    isSignUpAllowed?: unknown;
  };
};

type GraphCollection = {
  value?: unknown;
};

type ExternalFlowTargetConfig = {
  tenantId: string;
  externalClientId: string;
  userFlowId: string | null;
};

export class ExternalSignupFlowError extends Error {
  constructor(readonly code: string) {
    super("External ID sign-up flow could not be checked or changed safely.");
    this.name = "ExternalSignupFlowError";
  }
}

function safeErrorCode(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "UNKNOWN";
  const error = (payload as { error?: unknown }).error;
  if (!error || typeof error !== "object") return "UNKNOWN";
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" && /^[A-Za-z0-9_.-]{1,80}$/.test(code)
    ? code
    : "UNKNOWN";
}

function linkedApplication(flow: FlowRecord, appId: string): boolean {
  const applications = flow.conditions?.applications;
  if (applications?.includeAllApplications === true) return true;
  if (!Array.isArray(applications?.includeApplications)) return false;
  return applications.includeApplications.some((entry) =>
    Boolean(entry && typeof entry === "object" &&
      String((entry as { appId?: unknown }).appId ?? "").toLowerCase() === appId.toLowerCase()),
  );
}

async function getAccessToken(
  config: { tenantId: string; clientId: string; clientSecret: string },
  fetcher: typeof fetch,
): Promise<string> {
  const url = `https://login.microsoftonline.com/${encodeURIComponent(config.tenantId)}/oauth2/v2.0/token`;
  const response = await fetcher(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      scope: "https://graph.microsoft.com/.default",
      grant_type: "client_credentials",
    }),
    signal: AbortSignal.timeout(20_000),
  }).catch(() => {
    throw new ExternalSignupFlowError("TOKEN_REQUEST_FAILED");
  });
  if (!response.ok) throw new ExternalSignupFlowError("TOKEN_REJECTED");
  const payload = await response.json().catch(() => null) as
    | { access_token?: unknown }
    | null;
  if (!payload || typeof payload.access_token !== "string") {
    throw new ExternalSignupFlowError("TOKEN_RESPONSE_INVALID");
  }
  return payload.access_token;
}

async function graphRequest(
  url: string,
  token: string,
  fetcher: typeof fetch,
  init?: RequestInit,
): Promise<Response> {
  return fetcher(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.headers ?? {}),
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
    },
    signal: AbortSignal.timeout(20_000),
  }).catch(() => {
    throw new ExternalSignupFlowError("GRAPH_REQUEST_FAILED");
  });
}

async function readFlow(
  flowId: string,
  token: string,
  fetcher: typeof fetch,
): Promise<FlowRecord> {
  const url = `${GRAPH_URL}/identity/authenticationEventsFlows/${encodeURIComponent(flowId)}`;
  const response = await graphRequest(url, token, fetcher);
  if (!response.ok) throw new ExternalSignupFlowError(`FLOW_READ_${response.status}`);
  const flow = await response.json().catch(() => null) as FlowRecord | null;
  if (!flow || flow.id !== flowId || flow["@odata.type"] !== FLOW_TYPE) {
    throw new ExternalSignupFlowError("FLOW_TYPE_OR_ID_MISMATCH");
  }
  return flow;
}

async function findFlow(
  config: ExternalFlowTargetConfig,
  token: string,
  fetcher: typeof fetch,
): Promise<FlowRecord> {
  if (config.userFlowId) {
    const flow = await readFlow(config.userFlowId, token, fetcher);
    if (!linkedApplication(flow, config.externalClientId)) {
      throw new ExternalSignupFlowError("FLOW_NOT_LINKED_TO_EXTERNAL_APP");
    }
    return flow;
  }

  const filter =
    "microsoft.graph.externalUsersSelfServiceSignUpEventsFlow/conditions/applications/includeApplications/any(appId:appId/appId eq '" +
    config.externalClientId +
    "')";
  const url = `${GRAPH_URL}/identity/authenticationEventsFlows?$filter=${encodeURIComponent(filter)}`;
  const response = await graphRequest(url, token, fetcher);
  if (!response.ok) throw new ExternalSignupFlowError(`FLOW_LIST_${response.status}`);
  const payload = await response.json().catch(() => null) as GraphCollection | null;
  const values = payload && Array.isArray(payload.value)
    ? payload.value as FlowRecord[]
    : [];
  if (values.length !== 1) {
    throw new ExternalSignupFlowError(values.length ? "FLOW_AMBIGUOUS" : "FLOW_NOT_FOUND");
  }
  const flow = values[0];
  if (!flow.id || flow["@odata.type"] !== FLOW_TYPE) {
    throw new ExternalSignupFlowError("FLOW_TYPE_OR_ID_MISMATCH");
  }
  if (!linkedApplication(flow, config.externalClientId)) {
    throw new ExternalSignupFlowError("FLOW_NOT_LINKED_TO_EXTERNAL_APP");
  }
  return flow;
}

export async function disableExternalSelfServiceSignup(
  config: ExternalFlowSetupConfig,
  fetcher: typeof fetch = fetch,
): Promise<{ flowId: string; displayName: string; changed: boolean }> {
  const token = await getAccessToken({
    tenantId: config.tenantId,
    clientId: config.adminClientId,
    clientSecret: config.adminClientSecret,
  }, fetcher);
  const flow = await findFlow(config, token, fetcher);
  if (typeof flow.id !== "string") {
    throw new ExternalSignupFlowError("FLOW_ID_INVALID");
  }
  const flowId = flow.id;
  const currentSignUpAllowed = flow.onInteractiveAuthFlowStart?.isSignUpAllowed;
  if (currentSignUpAllowed !== false) {
    const response = await graphRequest(
      `${GRAPH_URL}/identity/authenticationEventsFlows/${encodeURIComponent(flowId)}`,
      token,
      fetcher,
      {
        method: "PATCH",
        body: JSON.stringify({
          "@odata.type": FLOW_TYPE,
          onInteractiveAuthFlowStart: {
            "@odata.type": INTERACTIVE_FLOW_TYPE,
            isSignUpAllowed: false,
          },
        }),
      },
    );
    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      throw new ExternalSignupFlowError(safeErrorCode(payload) || `FLOW_UPDATE_${response.status}`);
    }
  }

  const verified = await readFlow(flowId, token, fetcher);
  if (verified.onInteractiveAuthFlowStart?.isSignUpAllowed !== false) {
    throw new ExternalSignupFlowError("SIGN_UP_STILL_ALLOWED");
  }
  return {
    flowId,
    displayName: typeof verified.displayName === "string" ? verified.displayName : flowId,
    changed: currentSignUpAllowed !== false,
  };
}

export async function checkExternalSelfServiceSignup(
  config: ExternalFlowReadConfig,
  fetcher: typeof fetch = fetch,
): Promise<"disabled" | "enabled"> {
  const token = await getAccessToken({
    tenantId: config.tenantId,
    clientId: config.readClientId,
    clientSecret: config.readClientSecret,
  }, fetcher);
  const flow = await findFlow(config, token, fetcher);
  if (typeof flow.id !== "string") {
    throw new ExternalSignupFlowError("FLOW_ID_INVALID");
  }
  const verified = await readFlow(flow.id, token, fetcher);
  const isSignUpAllowed = verified.onInteractiveAuthFlowStart?.isSignUpAllowed;
  if (isSignUpAllowed === true) return "enabled";
  if (isSignUpAllowed === false) return "disabled";
  throw new ExternalSignupFlowError("SIGN_UP_SETTING_INVALID");
}
