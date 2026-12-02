import {
  authorizationCodeGrant,
  buildAuthorizationUrl,
  buildEndSessionUrl,
  calculatePKCECodeChallenge,
  discovery,
  randomNonce,
  randomPKCECodeVerifier,
  randomState,
  refreshTokenGrant,
  type Configuration,
} from "openid-client";
import { createRemoteJWKSet, decodeJwt, jwtVerify, type JWTPayload } from "jose";
import {
  getAuthProviderForFlow,
  type AuthConfig,
  type AuthFlow,
  type EntraProviderConfig,
} from "../config/auth";

export type TokenBundle = {
  accessToken: string;
  refreshToken: string | null;
  idToken: string | null;
  expiresAt: number;
};

export type LoginTransaction = {
  state: string;
  nonce: string;
  codeVerifier: string;
  authorizationUrl: URL;
};

const oidcConfigurations = new Map<string, Promise<Configuration>>();
const remoteJwks = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

export function getExternalDiscoveryDocumentUrl(authority: string, clientId: string): URL {
  const url = new URL(authority);
  if (!url.pathname.endsWith("/.well-known/openid-configuration")) {
    url.pathname = `${url.pathname.replace(/\/+$/, "")}/.well-known/openid-configuration`;
  }
  if (url.hostname.toLowerCase().endsWith(".ciamlogin.com")) {
    url.searchParams.set("appid", clientId);
  }
  return url;
}

export async function getOidcConfiguration(
  provider: EntraProviderConfig,
): Promise<Configuration> {
  const cacheKey = `${provider.key}:${provider.authority}:${provider.clientId}`;
  let configurationPromise = oidcConfigurations.get(cacheKey);
  if (!configurationPromise) {
    // External ID authorities can be user-flow authorities whose URL differs
    // from the issuer in their metadata. Fetch metadata directly, then enforce
    // the configured issuer below instead of letting discovery equate both URLs.
    const discoveryUrl = provider.key === "external"
      ? getExternalDiscoveryDocumentUrl(provider.authority, provider.clientId)
      : new URL(provider.authority);
    configurationPromise = discovery(
      discoveryUrl,
      provider.clientId,
      provider.clientSecret,
    ).then((configuration) => {
      const metadata = configuration.serverMetadata();
      if (!metadata.issuer || metadata.issuer !== provider.issuer) {
        throw new Error(`Discovered Entra issuer does not match the configured ${provider.key} issuer.`);
      }
      if (
        !metadata.jwks_uri ||
        new URL(metadata.jwks_uri).toString() !== new URL(provider.jwksUri).toString()
      ) {
        throw new Error(`Discovered Entra signing keys do not match the configured ${provider.key} JWKS URI.`);
      }
      return configuration;
    }).catch((error) => {
      oidcConfigurations.delete(cacheKey);
      throw error;
    });
    oidcConfigurations.set(cacheKey, configurationPromise);
  }
  return configurationPromise;
}

export async function createLoginTransaction(
  config: AuthConfig,
  flow: AuthFlow,
  loginHint: string,
): Promise<LoginTransaction> {
  const provider = getAuthProviderForFlow(config, flow);
  if (!provider) {
    throw new Error("Direct Workforce Entra sign-in is not configured.");
  }
  const configuration = await getOidcConfiguration(provider);
  const state = randomState();
  const nonce = randomNonce();
  const codeVerifier = randomPKCECodeVerifier();
  const codeChallenge = await calculatePKCECodeChallenge(codeVerifier);
  const authorizationUrl = buildAuthorizationUrl(configuration, {
    redirect_uri: provider.redirectUri,
    response_type: "code",
    scope: `openid profile email offline_access ${provider.apiScope}`,
    login_hint: loginHint.trim(),
    state,
    nonce,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  });
  return { state, nonce, codeVerifier, authorizationUrl };
}

export async function exchangeAuthorizationCode(
  config: AuthConfig,
  flow: AuthFlow,
  callbackUrl: URL,
  checks: { state: string; nonce: string; codeVerifier: string },
): Promise<{ claims: JWTPayload; tokenBundle: TokenBundle }> {
  const provider = getAuthProviderForFlow(config, flow);
  if (!provider) {
    throw new Error("Direct Workforce Entra sign-in is not configured.");
  }
  const configuration = await getOidcConfiguration(provider);
  let tokens: Awaited<ReturnType<typeof authorizationCodeGrant>>;
  try {
    tokens = await authorizationCodeGrant(configuration, callbackUrl, {
      expectedState: checks.state,
      expectedNonce: checks.nonce,
      pkceCodeVerifier: checks.codeVerifier,
    });
  } catch (error) {
    if (error && typeof error === "object") {
      Object.assign(error, { validationStage: "authorization_code_exchange" });
    }
    throw error;
  }
  const claims = tokens.claims();
  if (!claims?.sub || !tokens.access_token || !tokens.id_token) {
    throw new Error("Entra did not return the required ID and API access tokens.");
  }

  const accessToken = String(tokens.access_token);
  const verifiedAccess = await verifyAccessToken(provider, accessToken);
  if (
    !tokensIdentifySameAccount(claims, verifiedAccess) ||
    String(verifiedAccess.tid ?? "").toLowerCase() !== provider.tenantId.toLowerCase()
  ) {
    throw new Error("The Entra ID token and API access token identify different accounts.");
  }

  return {
    claims,
    tokenBundle: {
      accessToken,
      refreshToken: tokens.refresh_token ? String(tokens.refresh_token) : null,
      idToken: String(tokens.id_token),
      expiresAt: Date.now() + Math.max(0, Number(tokens.expires_in ?? 0)) * 1000,
    },
  };
}

export async function verifyAccessToken(
  provider: EntraProviderConfig,
  token: string,
): Promise<JWTPayload> {
  let keySet = remoteJwks.get(provider.jwksUri);
  if (!keySet) {
    keySet = createRemoteJWKSet(new URL(provider.jwksUri));
    remoteJwks.set(provider.jwksUri, keySet);
  }
  try {
    const acceptedIssuers = getAcceptedAccessTokenIssuers(provider);
    const { payload } = await jwtVerify(token, keySet, {
      issuer: acceptedIssuers,
      audience: provider.apiAudience,
      algorithms: ["RS256"],
      clockTolerance: 5,
    });
    return payload;
  } catch (error) {
    const diagnostic = error as Error & { claim?: unknown };
    if (diagnostic.claim === "aud") {
      try {
        const observedAudience = decodeJwt(token).aud;
        Object.assign(diagnostic, {
          validationStage: "api_access_token",
          observedAudience,
          expectedAudience: provider.apiAudience,
        });
      } catch {
        Object.assign(diagnostic, { validationStage: "api_access_token" });
      }
    }
    throw error;
  }
}

export function getAcceptedAccessTokenIssuers(provider: EntraProviderConfig): string[] {
  const issuers = [provider.issuer];
  if (provider.key === "workforce") {
    const workforceV1Issuer = `https://sts.windows.net/${provider.tenantId}/`;
    if (!issuers.includes(workforceV1Issuer)) issuers.push(workforceV1Issuer);
  }
  return issuers;
}

export async function refreshAccessToken(
  provider: EntraProviderConfig,
  current: TokenBundle,
): Promise<TokenBundle> {
  const configuration = await getOidcConfiguration(provider);
  if (!current.refreshToken) throw new Error("No Entra refresh token is available.");
  const tokens = await refreshTokenGrant(configuration, current.refreshToken, {
    scope: `openid profile email offline_access ${provider.apiScope}`,
  });
  if (!tokens.access_token) {
    throw new Error("Entra refresh did not return an API access token.");
  }
  return {
    accessToken: String(tokens.access_token),
    refreshToken: tokens.refresh_token ? String(tokens.refresh_token) : current.refreshToken,
    idToken: tokens.id_token ? String(tokens.id_token) : current.idToken,
    expiresAt: Date.now() + Math.max(0, Number(tokens.expires_in ?? 0)) * 1000,
  };
}

export async function createProviderLogoutUrl(
  provider: EntraProviderConfig,
  idToken: string | null,
): Promise<string | null> {
  if (!idToken || !provider.postLogoutRedirectUri) return null;
  const configuration = await getOidcConfiguration(provider);
  if (!configuration.serverMetadata().end_session_endpoint) return null;
  return buildEndSessionUrl(configuration, {
    post_logout_redirect_uri: provider.postLogoutRedirectUri,
    id_token_hint: idToken,
  }).toString();
}

export function getVerifiedIdentityType(flow: AuthFlow): "EXTERNAL" | "INTERNAL" {
  return flow === "workforce" ? "INTERNAL" : "EXTERNAL";
}

export function tokensIdentifySameAccount(
  idTokenClaims: JWTPayload,
  accessTokenClaims: JWTPayload,
): boolean {
  if (
    typeof idTokenClaims.oid === "string" &&
    typeof accessTokenClaims.oid === "string"
  ) {
    return idTokenClaims.oid === accessTokenClaims.oid;
  }
  return Boolean(idTokenClaims.sub && idTokenClaims.sub === accessTokenClaims.sub);
}

export function accessTokenMatchesUser(
  claims: JWTPayload,
  user: { objectId: string | null; subjectId: string },
): boolean {
  if (user.objectId && typeof claims.oid === "string") {
    return claims.oid === user.objectId;
  }
  return Boolean(claims.sub && claims.sub === user.subjectId);
}

export function getConfiguredStringClaim(claims: JWTPayload, claimPath: string): string {
  const value = readClaim(claims, claimPath);
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`The verified Entra token is missing the configured claim "${claimPath}".`);
  }
  return value.trim();
}

function readClaim(claims: JWTPayload, path: string): unknown {
  return path.split(".").reduce<unknown>((value, segment) => {
    if (value && typeof value === "object") {
      return (value as Record<string, unknown>)[segment];
    }
    return undefined;
  }, claims);
}
