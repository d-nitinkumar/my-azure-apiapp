import {
  getAuthProviderForFlow,
  type AuthConfig,
  type AuthFlow,
} from "../../config/auth";
import {
  createLoginTransaction,
  exchangeAuthorizationCode,
  getConfiguredStringClaim,
  getVerifiedIdentityType,
} from "../../identity/oidc";
import {
  createSessionId,
  encryptTokenBundle,
  hashSessionId,
  hashState,
} from "../../identity/crypto";
import type { LoginTransaction } from "../../identity/oidc";
import type { AuthRepository } from "./auth.repository";

export type AuthorizationChecks = {
  state: string;
  nonce: string;
  codeVerifier: string;
};

export class LoginEmailMismatchError extends Error {
  constructor() {
    super("The Microsoft account does not match the email entered.");
    this.name = "LoginEmailMismatchError";
  }
}

export class AuthService {
  constructor(
    private readonly repository: AuthRepository,
    private readonly exchangeCode: typeof exchangeAuthorizationCode = exchangeAuthorizationCode,
  ) {}

  checkDatabaseConnection(config: AuthConfig) {
    return this.repository.checkDatabaseConnection(config);
  }

  createLoginTransaction(config: AuthConfig, flow: AuthFlow, loginHint: string): Promise<LoginTransaction> {
    return createLoginTransaction(config, flow, loginHint);
  }

  saveLoginTransaction(
    config: AuthConfig,
    flow: AuthFlow,
    transaction: LoginTransaction,
    redirectUri: string,
    expectedEmail: string,
  ): Promise<void> {
    return this.repository.createTransaction(config, {
      stateHash: hashState(transaction.state),
      flow,
      expectedEmail: normalizeLoginEmail(expectedEmail),
      codeVerifier: transaction.codeVerifier,
      nonce: transaction.nonce,
      redirectUri,
    });
  }

  consumeLoginTransaction(config: AuthConfig, state: string) {
    return this.repository.consumeTransaction(config, hashState(state));
  }

  getSession(config: AuthConfig, sessionIdHash: string) {
    return this.repository.getSession(config, sessionIdHash);
  }

  updateSessionTokens(
    config: AuthConfig,
    sessionIdHash: string,
    tokenBundle: { ciphertext: Buffer; nonce: Buffer; authTag: Buffer },
  ) {
    return this.repository.updateSessionTokens(config, sessionIdHash, tokenBundle);
  }

  revokeSession(config: AuthConfig, sessionIdHash: string) {
    return this.repository.revokeSession(config, sessionIdHash);
  }

  deleteSession(config: AuthConfig, sessionIdHash: string) {
    return this.repository.deleteSession(config, sessionIdHash);
  }

  async resolveLoginFlow(
    config: AuthConfig,
    email: string,
  ): Promise<"customer" | "workforce" | null> {
    const normalizedEmail = email.trim().toLowerCase();
    const separator = normalizedEmail.lastIndexOf("@");
    const emailDomain = separator > 0 ? normalizedEmail.slice(separator + 1) : "";
    if (!emailDomain) return null;

    if (!config.workforceEmailDomains.length) {
      throw new Error("Workforce email domain allowlist is not configured.");
    }
    if (!config.workforceEmailDomains.includes(emailDomain)) return "customer";
    if (!config.workforce) throw new Error("Workforce sign-in is not configured.");
    return "workforce";
  }

  async completeLogin(
    config: AuthConfig,
    flow: AuthFlow,
    callbackUrl: URL,
    checks: AuthorizationChecks,
    expectedEmail: string,
  ): Promise<string> {
    const provider = getAuthProviderForFlow(config, flow);
    if (!provider) throw new Error("The selected Microsoft Entra provider is not configured.");
    const { claims, tokenBundle } = await this.exchangeCode(
      config,
      flow,
      callbackUrl,
      checks,
    );
    if (!claims.iss || String(claims.iss) !== provider.issuer) {
      throw new Error("Unexpected Microsoft Entra issuer.");
    }
    if (!claims.tid || String(claims.tid).toLowerCase() !== provider.tenantId.toLowerCase()) {
      throw new Error("Unexpected Microsoft Entra tenant.");
    }

    const email = getConfiguredStringClaim(claims, provider.emailClaim);
    assertLoginEmailMatches(expectedEmail, email);
    const user = await this.repository.upsertUser(config, {
      identityProvider: provider.identityProvider,
      issuer: provider.issuer,
      tenantId: String(claims.tid),
      objectId: claims.oid ? String(claims.oid) : null,
      subjectId: String(claims.sub),
      userType: getVerifiedIdentityType(flow),
      email,
      firstName: optionalClaim(claims, provider.firstNameClaim),
      lastName: optionalClaim(claims, provider.lastNameClaim),
    });

    const sessionId = createSessionId();
    const encrypted = encryptTokenBundle(tokenBundle, config.sessionSecret);
    await this.repository.createSession(
      config,
      hashSessionId(sessionId),
      user.id,
      encrypted,
    );
    return sessionId;
  }
}

export function normalizeLoginEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function assertLoginEmailMatches(expectedEmail: string, authenticatedEmail: string): void {
  const expected = normalizeLoginEmail(expectedEmail);
  const authenticated = normalizeLoginEmail(authenticatedEmail);
  if (!expected || expected !== authenticated) {
    throw new LoginEmailMismatchError();
  }
}

function optionalClaim(claims: Record<string, unknown>, path: string): string | null {
  const value = path.split(".").reduce<unknown>((current, segment) => {
    if (current && typeof current === "object") {
      return (current as Record<string, unknown>)[segment];
    }
    return undefined;
  }, claims);
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
