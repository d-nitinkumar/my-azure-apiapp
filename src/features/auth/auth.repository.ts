import {
  checkAuthDatabaseConnection,
  consumeAuthTransaction,
  createAuthSession,
  createAuthTransaction,
  deleteAuthSession,
  findExternalUserByEmail,
  getAuthSession,
  revokeAuthSession,
  updateAuthSessionTokens,
  upsertApplicationUser,
  type AuthTransaction,
  type EntraIdentity,
} from "../../identity/store";
import type { AuthConfig } from "../../config/auth";

export class AuthRepository {
  checkDatabaseConnection(config: AuthConfig) {
    return checkAuthDatabaseConnection(config);
  }

  createTransaction(config: AuthConfig, transaction: AuthTransaction) {
    return createAuthTransaction(config, transaction);
  }

  consumeTransaction(config: AuthConfig, stateHash: string) {
    return consumeAuthTransaction(config, stateHash);
  }

  upsertUser(config: AuthConfig, identity: EntraIdentity) {
    return upsertApplicationUser(config, identity);
  }

  findExternalUserEmail(config: AuthConfig, email: string) {
    return findExternalUserByEmail(config, email);
  }

  createSession(
    config: AuthConfig,
    sessionIdHash: string,
    applicationUserId: string,
    tokenBundle: { ciphertext: Buffer; nonce: Buffer; authTag: Buffer },
  ) {
    return createAuthSession(config, sessionIdHash, applicationUserId, tokenBundle);
  }

  getSession(config: AuthConfig, sessionIdHash: string) {
    return getAuthSession(config, sessionIdHash);
  }

  updateSessionTokens(
    config: AuthConfig,
    sessionIdHash: string,
    tokenBundle: { ciphertext: Buffer; nonce: Buffer; authTag: Buffer },
  ) {
    return updateAuthSessionTokens(config, sessionIdHash, tokenBundle);
  }

  revokeSession(config: AuthConfig, sessionIdHash: string) {
    return revokeAuthSession(config, sessionIdHash);
  }

  deleteSession(config: AuthConfig, sessionIdHash: string) {
    return deleteAuthSession(config, sessionIdHash);
  }
}

export const authRepository = new AuthRepository();
