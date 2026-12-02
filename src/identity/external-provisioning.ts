import { randomBytes } from "node:crypto";
import type { AuthConfig } from "../config/auth";
import type { MemberApplication } from "./store";

export class ExternalProvisioningError extends Error {
  constructor(readonly code: string) {
    super("External ID account provisioning or profile synchronization failed.");
    this.name = "ExternalProvisioningError";
  }
}

type GraphUser = {
  id?: unknown;
  identities?: unknown;
};

export type ExistingExternalAccountMatch =
  | { kind: "none" }
  | { kind: "match"; externalObjectId: string }
  | { kind: "ambiguous" };

function safeGraphErrorCode(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "UNKNOWN";
  const error = (payload as { error?: unknown }).error;
  if (!error || typeof error !== "object") return "UNKNOWN";
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" && /^[A-Za-z0-9_.-]{1,80}$/.test(code)
    ? code
    : "UNKNOWN";
}

async function getGraphAccessToken(
  config: AuthConfig,
  fetcher: typeof fetch = fetch,
): Promise<string> {
  const provisioning = config.externalProvisioning;
  if (!provisioning) throw new ExternalProvisioningError("NOT_CONFIGURED");
  const tokenUrl = `https://login.microsoftonline.com/${encodeURIComponent(config.external.tenantId)}/oauth2/v2.0/token`;
  const tokenResponse = await fetcher(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: provisioning.clientId,
      client_secret: provisioning.clientSecret,
      scope: "https://graph.microsoft.com/.default",
      grant_type: "client_credentials",
    }),
  }).catch(() => {
    throw new ExternalProvisioningError("TOKEN_REQUEST_FAILED");
  });

  if (!tokenResponse.ok) {
    throw new ExternalProvisioningError("TOKEN_REJECTED");
  }
  const tokenPayload = await tokenResponse.json().catch(() => null) as
    | { access_token?: unknown }
    | null;
  if (!tokenPayload || typeof tokenPayload.access_token !== "string") {
    throw new ExternalProvisioningError("TOKEN_RESPONSE_INVALID");
  }
  return tokenPayload.access_token;
}

function externalProfile(application: MemberApplication) {
  return {
    displayName: `${application.firstName} ${application.lastName}`.trim(),
    givenName: application.firstName,
    surname: application.lastName,
    mobilePhone: application.mobileNumber,
    companyName: application.organizationName,
  };
}

function normalizeIdentityValue(value: string): string {
  return value.trim().toLowerCase();
}

function isExactEmailIdentity(
  identity: unknown,
  email: string,
  tenantDomain: string,
): boolean {
  if (!identity || typeof identity !== "object") return false;
  const candidate = identity as {
    signInType?: unknown;
    issuer?: unknown;
    issuerAssignedId?: unknown;
  };
  return candidate.signInType === "emailAddress" &&
    typeof candidate.issuer === "string" &&
    normalizeIdentityValue(candidate.issuer) === normalizeIdentityValue(tenantDomain) &&
    typeof candidate.issuerAssignedId === "string" &&
    normalizeIdentityValue(candidate.issuerAssignedId) === normalizeIdentityValue(email);
}

/**
 * Finds only users carrying the submitted email as an External ID email identity
 * issued by this tenant. A two-result cap is enough to fail closed on ambiguity.
 */
export async function findExistingExternalCustomerAccount(
  config: AuthConfig,
  application: Pick<MemberApplication, "email">,
  fetcher: typeof fetch = fetch,
): Promise<ExistingExternalAccountMatch> {
  const provisioning = config.externalProvisioning;
  if (!provisioning) throw new ExternalProvisioningError("NOT_CONFIGURED");
  const email = application.email.trim();
  const accessToken = await getGraphAccessToken(config, fetcher);
  const quoteOData = (value: string) => value.replaceAll("'", "''");
  const graphUrl = new URL("https://graph.microsoft.com/v1.0/users");
  graphUrl.searchParams.set(
    "$filter",
    `identities/any(c:c/issuerAssignedId eq '${quoteOData(email)}' and c/issuer eq '${quoteOData(provisioning.tenantDomain)}')`,
  );
  graphUrl.searchParams.set("$select", "id,identities");
  graphUrl.searchParams.set("$top", "2");

  const graphResponse = await fetcher(graphUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  }).catch(() => {
    throw new ExternalProvisioningError("GRAPH_LOOKUP_FAILED");
  });
  if (!graphResponse.ok) {
    const payload = await graphResponse.json().catch(() => null);
    throw new ExternalProvisioningError(safeGraphErrorCode(payload));
  }

  const payload = await graphResponse.json().catch(() => null) as
    | { value?: unknown }
    | null;
  if (!payload || !Array.isArray(payload.value)) {
    throw new ExternalProvisioningError("GRAPH_RESPONSE_INVALID");
  }

  if (payload.value.length === 0) return { kind: "none" };
  if (payload.value.length > 1) return { kind: "ambiguous" };

  const user = payload.value[0] as GraphUser;
  if (
    typeof user.id !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(user.id) ||
    !Array.isArray(user.identities) ||
    !user.identities.some((identity) =>
      isExactEmailIdentity(identity, email, provisioning.tenantDomain),
    )
  ) {
    throw new ExternalProvisioningError("GRAPH_RESPONSE_INVALID");
  }
  return { kind: "match", externalObjectId: user.id };
}

export async function provisionExternalCustomerAccount(
  config: AuthConfig,
  application: MemberApplication,
  fetcher: typeof fetch = fetch,
): Promise<string> {
  const provisioning = config.externalProvisioning;
  if (!provisioning) throw new ExternalProvisioningError("NOT_CONFIGURED");
  const accessToken = await getGraphAccessToken(config, fetcher);

  const email = application.email.trim();
  const graphResponse = await fetcher("https://graph.microsoft.com/v1.0/users", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      accountEnabled: true,
      ...externalProfile(application),
      mail: email,
      passwordProfile: {
        password: `${randomBytes(48).toString("base64url")}Aa1!`,
        forceChangePasswordNextSignIn: true,
      },
      passwordPolicies: "DisablePasswordExpiration",
      identities: [
        {
          signInType: "emailAddress",
          issuer: provisioning.tenantDomain,
          issuerAssignedId: email,
        },
      ],
    }),
  }).catch(() => {
    throw new ExternalProvisioningError("GRAPH_REQUEST_FAILED");
  });

  if (!graphResponse.ok) {
    const payload = await graphResponse.json().catch(() => null);
    throw new ExternalProvisioningError(safeGraphErrorCode(payload));
  }
  const graphUser = await graphResponse.json().catch(() => null) as GraphUser | null;
  if (
    !graphUser ||
    typeof graphUser.id !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(graphUser.id)
  ) {
    throw new ExternalProvisioningError("GRAPH_RESPONSE_INVALID");
  }
  return graphUser.id;
}

export async function updateExternalCustomerAccount(
  config: AuthConfig,
  application: MemberApplication,
  externalObjectId: string,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  const accessToken = await getGraphAccessToken(config, fetcher);
  const graphResponse = await fetcher(
    `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(externalObjectId)}`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        accountEnabled: true,
        ...externalProfile(application),
      }),
    },
  ).catch(() => {
    throw new ExternalProvisioningError("GRAPH_REQUEST_FAILED");
  });

  if (!graphResponse.ok) {
    const payload = await graphResponse.json().catch(() => null);
    const graphCode = safeGraphErrorCode(payload);
    if (graphResponse.status === 403 || graphCode === "Authorization_RequestDenied") {
      throw new ExternalProvisioningError("USER_UPDATE_FORBIDDEN");
    }
    if (graphResponse.status === 404) {
      throw new ExternalProvisioningError("EXTERNAL_USER_NOT_FOUND");
    }
    throw new ExternalProvisioningError(graphCode);
  }
}
