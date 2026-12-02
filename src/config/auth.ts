import { API_V1_PREFIX } from "./api";

export type AuthFlow = "customer" | "workforce" | "register";
export type EntraProviderKey = "external" | "workforce";
export type EntraIdentityProvider =
  | "MICROSOFT_ENTRA_EXTERNAL"
  | "MICROSOFT_ENTRA_WORKFORCE";

export type EntraProviderConfig = {
  key: EntraProviderKey;
  identityProvider: EntraIdentityProvider;
  tenantId: string;
  clientId: string;
  clientSecret: string;
  authority: string;
  issuer: string;
  jwksUri: string;
  redirectUri: string;
  apiAudience: string;
  apiScope: string;
  postLogoutRedirectUri: string | null;
  emailClaim: string;
  firstNameClaim: string;
  lastNameClaim: string;
};

export type AuthConfig = {
  connectionString: string;
  schema: string;
  sessionSecret: string;
  applicationBaseUrl: string;
  apiPublicUrl: string;
  external: EntraProviderConfig;
  externalProvisioning: {
    clientId: string;
    clientSecret: string;
    tenantDomain: string;
  } | null;
  workforce: EntraProviderConfig | null;
  workforceEmailDomains: string[];
};

export const AUTH_REQUIRED_ENV = [
  "MSSQL_CONNECTION_STRING",
  "MSSQL_SCHEMA",
  "SESSION_SECRET",
  "APPLICATION_BASE_URL",
  "API_PUBLIC_URL",
  "EXTERNAL_TENANT_ID",
  "EXTERNAL_CLIENT_ID",
  "EXTERNAL_CLIENT_SECRET",
  "EXTERNAL_AUTHORITY",
  "EXTERNAL_ISSUER",
  "EXTERNAL_JWKS_URI",
  "EXTERNAL_REDIRECT_URI",
  "EXTERNAL_API_AUDIENCE",
  "EXTERNAL_API_SCOPE",
  "EXTERNAL_EMAIL_CLAIM",
  "EXTERNAL_FIRST_NAME_CLAIM",
  "EXTERNAL_LAST_NAME_CLAIM",
] as const;

export const WORKFORCE_REQUIRED_ENV = [
  "WORKFORCE_TENANT_ID",
  "WORKFORCE_CLIENT_ID",
  "WORKFORCE_CLIENT_SECRET",
  "WORKFORCE_AUTHORITY",
  "WORKFORCE_ISSUER",
  "WORKFORCE_JWKS_URI",
  "WORKFORCE_REDIRECT_URI",
  "WORKFORCE_API_AUDIENCE",
  "WORKFORCE_API_SCOPE",
  "WORKFORCE_EMAIL_CLAIM",
  "WORKFORCE_FIRST_NAME_CLAIM",
  "WORKFORCE_LAST_NAME_CLAIM",
  "WORKFORCE_EMAIL_DOMAINS",
] as const;

export const EXTERNAL_PROVISIONING_REQUIRED_ENV = [
  "EXTERNAL_GRAPH_CLIENT_ID",
  "EXTERNAL_GRAPH_CLIENT_SECRET",
  "EXTERNAL_TENANT_DOMAIN",
] as const;

export type ExternalFlowSetupConfig = {
  tenantId: string;
  externalClientId: string;
  userFlowId: string | null;
  adminClientId: string;
  adminClientSecret: string;
};

export type ExternalFlowReadConfig = {
  tenantId: string;
  externalClientId: string;
  userFlowId: string | null;
  readClientId: string;
  readClientSecret: string;
};

export type AuthEnvironment = Record<string, string | undefined>;
export type DatabaseStatus = "not_configured" | "not_checked" | "connected" | "unavailable";

function required(env: AuthEnvironment, key: string): string {
  return env[key]?.trim() ?? "";
}

function parseWorkforceEmailDomains(env: AuthEnvironment): string[] {
  const value = required(env, "WORKFORCE_EMAIL_DOMAINS");
  return value ? value.split(",").map((domain) => domain.trim().toLowerCase()) : [];
}

function parseHttpsUrl(value: string, key: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${key} must be a valid HTTPS URL.`);
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.hash) {
    throw new Error(`${key} must be an HTTPS URL without credentials or a fragment.`);
  }
  return parsed;
}

function parseOrigin(value: string, key: string): string {
  const parsed = parseHttpsUrl(value, key);
  if (parsed.pathname !== "/" || parsed.search) {
    throw new Error(`${key} must be a bare HTTPS origin without a path or query.`);
  }
  return parsed.origin;
}

function pointsAtLocalHttpApiListener(value: string, env: AuthEnvironment): boolean {
  const configuredPort = Number(required(env, "PORT"));
  if (!Number.isInteger(configuredPort) || configuredPort < 1 || configuredPort > 65535) {
    return false;
  }

  const url = new URL(value);
  const hostname = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const isLoopback =
    hostname === "localhost" ||
    hostname === "::1" ||
    hostname === "127.0.0.1" ||
    /^127\./.test(hostname);
  const publicPort = Number(url.port || "443");

  return url.protocol === "https:" && isLoopback && publicPort === configuredPort;
}

export function getMissingAuthEnvironment(env: AuthEnvironment = process.env): string[] {
  return AUTH_REQUIRED_ENV.filter((key) => !required(env, key));
}

export function getMissingWorkforceAuthEnvironment(env: AuthEnvironment = process.env): string[] {
  return WORKFORCE_REQUIRED_ENV.filter((key) => !required(env, key));
}

export function isWorkforceDirectAuthConfigured(env: AuthEnvironment = process.env): boolean {
  return getMissingWorkforceAuthEnvironment(env).length === 0 &&
    getInvalidWorkforceAuthEnvironment(env).length === 0;
}

export function getMissingExternalProvisioningEnvironment(
  env: AuthEnvironment = process.env,
): string[] {
  const missing = EXTERNAL_PROVISIONING_REQUIRED_ENV.filter((key) => !required(env, key));
  const tenantDomain = required(env, "EXTERNAL_TENANT_DOMAIN");
  if (tenantDomain && !/^[A-Za-z0-9.-]+$/.test(tenantDomain)) {
    missing.push("EXTERNAL_TENANT_DOMAIN");
  }
  return missing;
}

export function isExternalProvisioningConfigured(
  env: AuthEnvironment = process.env,
): boolean {
  if (getMissingExternalProvisioningEnvironment(env).length) return false;
  return /^[A-Za-z0-9.-]+$/.test(required(env, "EXTERNAL_TENANT_DOMAIN"));
}

export function getMissingExternalFlowSetupEnvironment(
  env: AuthEnvironment = process.env,
): string[] {
  return [
    "EXTERNAL_TENANT_ID",
    "EXTERNAL_CLIENT_ID",
    "EXTERNAL_FLOW_ADMIN_CLIENT_ID",
    "EXTERNAL_FLOW_ADMIN_CLIENT_SECRET",
  ].filter((key) => !required(env, key));
}

export function readExternalFlowSetupConfig(
  env: AuthEnvironment = process.env,
): ExternalFlowSetupConfig {
  const missing = getMissingExternalFlowSetupEnvironment(env);
  if (missing.length) {
    throw new Error(`External ID sign-up setup is missing: ${missing.join(", ")}.`);
  }
  const isGuid = (value: string) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
  const tenantId = required(env, "EXTERNAL_TENANT_ID");
  const externalClientId = required(env, "EXTERNAL_CLIENT_ID");
  const userFlowId = required(env, "EXTERNAL_USER_FLOW_ID") || null;
  const adminClientId = required(env, "EXTERNAL_FLOW_ADMIN_CLIENT_ID");
  if (!isGuid(tenantId)) throw new Error("EXTERNAL_TENANT_ID must be a tenant GUID.");
  if (!isGuid(externalClientId)) throw new Error("EXTERNAL_CLIENT_ID must be an application GUID.");
  if (!isGuid(adminClientId)) {
    throw new Error("EXTERNAL_FLOW_ADMIN_CLIENT_ID must be an application GUID.");
  }
  if (userFlowId && !isGuid(userFlowId)) {
    throw new Error("EXTERNAL_USER_FLOW_ID must be a user-flow GUID.");
  }
  return {
    tenantId,
    externalClientId,
    userFlowId,
    adminClientId,
    adminClientSecret: required(env, "EXTERNAL_FLOW_ADMIN_CLIENT_SECRET"),
  };
}

export function readExternalFlowReadConfig(
  env: AuthEnvironment = process.env,
): ExternalFlowReadConfig | null {
  const readClientId = required(env, "EXTERNAL_FLOW_READ_CLIENT_ID");
  const readClientSecret = required(env, "EXTERNAL_FLOW_READ_CLIENT_SECRET");
  if (!readClientId || !readClientSecret) return null;

  const isGuid = (value: string) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
  const tenantId = required(env, "EXTERNAL_TENANT_ID");
  const externalClientId = required(env, "EXTERNAL_CLIENT_ID");
  const userFlowId = required(env, "EXTERNAL_USER_FLOW_ID") || null;
  if (!isGuid(tenantId)) throw new Error("EXTERNAL_TENANT_ID must be a tenant GUID.");
  if (!isGuid(externalClientId)) throw new Error("EXTERNAL_CLIENT_ID must be an application GUID.");
  if (!isGuid(readClientId)) {
    throw new Error("EXTERNAL_FLOW_READ_CLIENT_ID must be an application GUID.");
  }
  const otherGraphAppIds = [
    required(env, "EXTERNAL_GRAPH_CLIENT_ID"),
    required(env, "EXTERNAL_FLOW_ADMIN_CLIENT_ID"),
  ].filter(Boolean);
  if (otherGraphAppIds.some((clientId) => clientId.toLowerCase() === readClientId.toLowerCase())) {
    throw new Error(
      "EXTERNAL_FLOW_READ_CLIENT_ID must use an app registration separate from provisioning and flow administration.",
    );
  }
  if (userFlowId && !isGuid(userFlowId)) {
    throw new Error("EXTERNAL_USER_FLOW_ID must be a user-flow GUID.");
  }
  return { tenantId, externalClientId, userFlowId, readClientId, readClientSecret };
}

export function getInvalidAuthEnvironment(env: AuthEnvironment = process.env): string[] {
  const invalid = new Set<string>();
  const check = (key: string, validate: () => unknown) => {
    try {
      validate();
    } catch {
      invalid.add(key);
    }
  };

  if (required(env, "MSSQL_CONNECTION_STRING")) {
    check("MSSQL_CONNECTION_STRING", () => {
      const value = required(env, "MSSQL_CONNECTION_STRING");
      if (!/(^|;)\s*(server|data source|address|addr|network address)\s*=\s*[^;]+/i.test(value)) {
        throw new Error("Invalid SQL Server connection string.");
      }
    });
  }
  if (required(env, "MSSQL_SCHEMA")) {
    check("MSSQL_SCHEMA", () => {
      if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(required(env, "MSSQL_SCHEMA"))) {
        throw new Error("Invalid SQL Server schema.");
      }
    });
  }
  if (required(env, "SESSION_SECRET")) {
    check("SESSION_SECRET", () => {
      if (required(env, "SESSION_SECRET").length < 32) {
        throw new Error("Invalid session secret.");
      }
    });
  }
  for (const key of ["APPLICATION_BASE_URL", "API_PUBLIC_URL"] as const) {
    if (required(env, key)) {
      check(key, () => parseOrigin(required(env, key), key));
    }
  }
  if (required(env, "API_PUBLIC_URL")) {
    check("API_PUBLIC_URL", () => {
      if (pointsAtLocalHttpApiListener(required(env, "API_PUBLIC_URL"), env)) {
        throw new Error(
          "Local API_PUBLIC_URL must use the HTTPS web origin; the API listener serves HTTP.",
        );
      }
    });
  }
  if (required(env, "EXTERNAL_REDIRECT_URI")) {
    check("EXTERNAL_REDIRECT_URI", () => {
      const redirect = parseHttpsUrl(required(env, "EXTERNAL_REDIRECT_URI"), "EXTERNAL_REDIRECT_URI");
      if (redirect.search) throw new Error("Invalid callback URI.");
      if (redirect.pathname !== `${API_V1_PREFIX}/auth/callback`) {
        throw new Error(`EXTERNAL_REDIRECT_URI must use the ${API_V1_PREFIX}/auth/callback path.`);
      }
      if (required(env, "API_PUBLIC_URL")) {
        const apiOrigin = parseOrigin(required(env, "API_PUBLIC_URL"), "API_PUBLIC_URL");
        if (redirect.origin !== apiOrigin) throw new Error("Invalid callback origin.");
      }
    });
  }
  if (required(env, "EXTERNAL_POST_LOGOUT_REDIRECT_URI")) {
    check("EXTERNAL_POST_LOGOUT_REDIRECT_URI", () => {
      const redirect = parseHttpsUrl(
        required(env, "EXTERNAL_POST_LOGOUT_REDIRECT_URI"),
        "EXTERNAL_POST_LOGOUT_REDIRECT_URI",
      );
      if (required(env, "APPLICATION_BASE_URL")) {
        const appOrigin = parseOrigin(required(env, "APPLICATION_BASE_URL"), "APPLICATION_BASE_URL");
        if (redirect.origin !== appOrigin) throw new Error("Invalid logout origin.");
      }
    });
  }
  for (const key of ["EXTERNAL_AUTHORITY", "EXTERNAL_ISSUER", "EXTERNAL_JWKS_URI"] as const) {
    if (required(env, key)) {
      check(key, () => parseHttpsUrl(required(env, key), key));
    }
  }
  if (required(env, "EXTERNAL_TENANT_ID")) {
    check("EXTERNAL_TENANT_ID", () => {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(required(env, "EXTERNAL_TENANT_ID"))) {
        throw new Error("Invalid External ID tenant GUID.");
      }
    });
  }

  return [...invalid];
}

export function getInvalidWorkforceAuthEnvironment(
  env: AuthEnvironment = process.env,
): string[] {
  const invalid = new Set<string>();
  const check = (key: string, validate: () => unknown) => {
    try {
      validate();
    } catch {
      invalid.add(key);
    }
  };

  if (required(env, "WORKFORCE_TENANT_ID")) {
    check("WORKFORCE_TENANT_ID", () => {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(required(env, "WORKFORCE_TENANT_ID"))) {
        throw new Error("Invalid Workforce tenant GUID.");
      }
    });
  }
  for (const key of ["WORKFORCE_AUTHORITY", "WORKFORCE_ISSUER", "WORKFORCE_JWKS_URI"] as const) {
    if (required(env, key)) {
      check(key, () => parseHttpsUrl(required(env, key), key));
    }
  }
  if (required(env, "WORKFORCE_EMAIL_DOMAINS")) {
    check("WORKFORCE_EMAIL_DOMAINS", () => {
      const domains = parseWorkforceEmailDomains(env);
      const domainPattern =
        /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
      if (
        domains.length === 0 ||
        domains.some((domain) => !domainPattern.test(domain)) ||
        new Set(domains).size !== domains.length
      ) {
        throw new Error("WORKFORCE_EMAIL_DOMAINS must be a comma-separated list of unique exact domains.");
      }
    });
  }
  if (required(env, "WORKFORCE_REDIRECT_URI")) {
    check("WORKFORCE_REDIRECT_URI", () => {
      const redirect = parseHttpsUrl(required(env, "WORKFORCE_REDIRECT_URI"), "WORKFORCE_REDIRECT_URI");
      if (redirect.search) throw new Error("Invalid callback URI.");
      if (redirect.pathname !== `${API_V1_PREFIX}/auth/workforce/callback`) {
        throw new Error(`WORKFORCE_REDIRECT_URI must use the ${API_V1_PREFIX}/auth/workforce/callback path.`);
      }
      if (required(env, "API_PUBLIC_URL")) {
        const apiOrigin = parseOrigin(required(env, "API_PUBLIC_URL"), "API_PUBLIC_URL");
        if (redirect.origin !== apiOrigin) throw new Error("Invalid callback origin.");
      }
      if (required(env, "EXTERNAL_REDIRECT_URI")) {
        const externalRedirect = new URL(required(env, "EXTERNAL_REDIRECT_URI"));
        if (redirect.pathname === externalRedirect.pathname) {
          throw new Error("Workforce callback must use a separate path from External ID.");
        }
      }
    });
  }
  if (required(env, "WORKFORCE_POST_LOGOUT_REDIRECT_URI")) {
    check("WORKFORCE_POST_LOGOUT_REDIRECT_URI", () => {
      const redirect = parseHttpsUrl(
        required(env, "WORKFORCE_POST_LOGOUT_REDIRECT_URI"),
        "WORKFORCE_POST_LOGOUT_REDIRECT_URI",
      );
      if (required(env, "APPLICATION_BASE_URL")) {
        const appOrigin = parseOrigin(required(env, "APPLICATION_BASE_URL"), "APPLICATION_BASE_URL");
        if (redirect.origin !== appOrigin) throw new Error("Invalid logout origin.");
      }
    });
  }
  return [...invalid];
}

function providerConfig(
  env: AuthEnvironment,
  prefix: "EXTERNAL" | "WORKFORCE",
  key: EntraProviderKey,
  identityProvider: EntraIdentityProvider,
): EntraProviderConfig | null {
  const tenantId = required(env, `${prefix}_TENANT_ID`);
  const clientId = required(env, `${prefix}_CLIENT_ID`);
  const clientSecret = required(env, `${prefix}_CLIENT_SECRET`);
  const authority = required(env, `${prefix}_AUTHORITY`);
  const issuer = required(env, `${prefix}_ISSUER`);
  const jwksUri = required(env, `${prefix}_JWKS_URI`);
  const redirectUri = required(env, `${prefix}_REDIRECT_URI`);
  const apiAudience = required(env, `${prefix}_API_AUDIENCE`);
  const apiScope = required(env, `${prefix}_API_SCOPE`);
  const emailClaim = required(env, `${prefix}_EMAIL_CLAIM`);
  const firstNameClaim = required(env, `${prefix}_FIRST_NAME_CLAIM`);
  const lastNameClaim = required(env, `${prefix}_LAST_NAME_CLAIM`);
  const postLogoutValue = required(env, `${prefix}_POST_LOGOUT_REDIRECT_URI`);

  if (
    !tenantId || !clientId || !clientSecret || !authority || !issuer ||
    !jwksUri || !redirectUri || !apiAudience || !apiScope ||
    !emailClaim || !firstNameClaim || !lastNameClaim
  ) {
    return null;
  }

  return {
    key,
    identityProvider,
    tenantId,
    clientId,
    clientSecret,
    authority: parseHttpsUrl(authority, `${prefix}_AUTHORITY`).toString(),
    issuer: parseHttpsUrl(issuer, `${prefix}_ISSUER`).toString(),
    jwksUri: parseHttpsUrl(jwksUri, `${prefix}_JWKS_URI`).toString(),
    redirectUri: parseHttpsUrl(redirectUri, `${prefix}_REDIRECT_URI`).toString(),
    apiAudience,
    apiScope,
    postLogoutRedirectUri: postLogoutValue
      ? parseHttpsUrl(postLogoutValue, `${prefix}_POST_LOGOUT_REDIRECT_URI`).toString()
      : null,
    emailClaim,
    firstNameClaim,
    lastNameClaim,
  };
}

export function readAuthConfig(env: AuthEnvironment = process.env): AuthConfig {
  const missing = getMissingAuthEnvironment(env);
  if (missing.length) {
    throw new Error(`Microsoft Entra authentication is not configured: ${missing.join(", ")}.`);
  }
  const invalid = getInvalidAuthEnvironment(env);
  if (invalid.length) {
    throw new Error(`Microsoft Entra authentication settings are invalid: ${invalid.join(", ")}.`);
  }

  const schema = required(env, "MSSQL_SCHEMA");
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(schema)) {
    throw new Error("MSSQL_SCHEMA must be a valid SQL Server schema identifier.");
  }

  const apiPublicUrl = parseOrigin(required(env, "API_PUBLIC_URL"), "API_PUBLIC_URL");
  const applicationBaseUrl = parseOrigin(
    required(env, "APPLICATION_BASE_URL"),
    "APPLICATION_BASE_URL",
  );
  const sessionSecret = required(env, "SESSION_SECRET");
  if (sessionSecret.length < 32) {
    throw new Error("SESSION_SECRET must contain at least 32 characters.");
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(required(env, "EXTERNAL_TENANT_ID"))) {
    throw new Error("EXTERNAL_TENANT_ID must be the specific External ID tenant GUID.");
  }

  const external = providerConfig(
    env,
    "EXTERNAL",
    "external",
    "MICROSOFT_ENTRA_EXTERNAL",
  );
  if (!external) {
    throw new Error("External ID configuration is incomplete.");
  }
  const externalProvisioning = isExternalProvisioningConfigured(env)
    ? {
        clientId: required(env, "EXTERNAL_GRAPH_CLIENT_ID"),
        clientSecret: required(env, "EXTERNAL_GRAPH_CLIENT_SECRET"),
        tenantDomain: required(env, "EXTERNAL_TENANT_DOMAIN"),
      }
    : null;
  const workforce = isWorkforceDirectAuthConfigured(env)
    ? providerConfig(
        env,
        "WORKFORCE",
        "workforce",
        "MICROSOFT_ENTRA_WORKFORCE",
      )
    : null;
  const workforceEmailDomains =
    getInvalidWorkforceAuthEnvironment(env).includes("WORKFORCE_EMAIL_DOMAINS")
      ? []
      : parseWorkforceEmailDomains(env);
  return {
    connectionString: required(env, "MSSQL_CONNECTION_STRING"),
    schema,
    sessionSecret,
    applicationBaseUrl,
    apiPublicUrl,
    external,
    externalProvisioning,
    workforce,
    workforceEmailDomains,
  };
}

export function authReadiness(
  env: AuthEnvironment = process.env,
  databaseStatus: DatabaseStatus = required(env, "MSSQL_CONNECTION_STRING")
    ? "not_checked"
    : "not_configured",
) {
  const missing = getMissingAuthEnvironment(env);
  const invalid = getInvalidAuthEnvironment(env);
  const configurationReady = missing.length === 0 && invalid.length === 0;
  const databaseReady = databaseStatus === "connected";
  const baseReady = configurationReady && databaseReady;
  const workforceMissingSettings = getMissingWorkforceAuthEnvironment(env);
  const workforceInvalidSettings = getInvalidWorkforceAuthEnvironment(env);
  const workforceDirectConfigured =
    workforceMissingSettings.length === 0 && workforceInvalidSettings.length === 0;
  const externalProvisioningReady = isExternalProvisioningConfigured(env);
  return {
    configurationReady,
    missingSettings: missing,
    invalidSettings: invalid,
    databaseStatus,
    databaseConfigured: Boolean(required(env, "MSSQL_CONNECTION_STRING")),
    externalProvisioningReady,
    externalProvisioningMissingSettings: getMissingExternalProvisioningEnvironment(env),
    workforceDirectConfigured,
    workforceMissingSettings,
    workforceInvalidSettings,
    customerReady: baseReady,
    workforceReady: baseReady && workforceDirectConfigured,
    singleSignInReady: baseReady && workforceDirectConfigured,
  };
}

export function getAuthProviderForFlow(
  config: AuthConfig,
  flow: AuthFlow,
): EntraProviderConfig | null {
  return flow === "workforce" ? config.workforce : config.external;
}

export function getAuthProviderForIdentity(
  config: AuthConfig,
  identityProvider: string,
): EntraProviderConfig | null {
  if (identityProvider === "MICROSOFT_ENTRA_EXTERNAL") return config.external;
  if (identityProvider === "MICROSOFT_ENTRA_WORKFORCE") return config.workforce;
  return null;
}
