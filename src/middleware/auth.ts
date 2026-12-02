import type { NextFunction, Request, Response } from "express";
import {
  authReadiness,
  getAuthProviderForIdentity,
  readAuthConfig,
} from "../config/auth";
import { decryptTokenBundle, encryptTokenBundle, hashSessionId } from "../identity/crypto";
import type { ApplicationUser } from "../identity/store";
import { authService } from "../features/container";
import {
  refreshAccessToken,
  accessTokenMatchesUser,
  verifyAccessToken,
  type TokenBundle,
} from "../identity/oidc";
import { logger } from "../lib/logger";
import {
  resolveApplicationRole,
  roleHasPermission,
  type InternalApplicationRole,
  type RolePermission,
} from "../identity/roles";

export type RequestAuth = {
  user: ApplicationUser;
  sessionIdHash: string;
};

type CookieRequest = Request & { cookies?: Record<string, string> };

export const AUTH_COOKIE_NAME =
  process.env.NODE_ENV === "production" ? "__Host-jkcf_session" : "jkcf_session";
export const OIDC_STATE_COOKIE_NAME =
  process.env.NODE_ENV === "production" ? "__Host-jkcf_oidc_state" : "jkcf_oidc_state";

function clearSessionCookie(res: Response): void {
  res.clearCookie(AUTH_COOKIE_NAME, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  });
}

function unauthorized(res: Response): void {
  clearSessionCookie(res);
  res.status(401).json({ error: "Authentication is required." });
}

export function requireSession(req: Request, res: Response, next: NextFunction): void {
  void resolveSession(req, res)
    .then((auth) => {
      if (!auth) {
        if (!res.headersSent) unauthorized(res);
        return;
      }
      res.locals.auth = auth;
      next();
    })
    .catch((error: unknown) => {
      const requestLogger = req.log ?? logger;
      requestLogger.error({ err: error }, "Unable to validate Entra session");
      res.status(503).json({ error: "Authentication services are temporarily unavailable." });
    });
}

async function resolveSession(req: Request, res: Response): Promise<RequestAuth | null> {
  const sessionId = (req as CookieRequest).cookies?.[AUTH_COOKIE_NAME];
  if (!sessionId) return null;

  const readiness = authReadiness();
  if (!readiness.configurationReady) {
    res.status(503).json({ error: "Microsoft Entra authentication is not configured." });
    return null;
  }

  const config = readAuthConfig();
  const sessionIdHash = hashSessionId(sessionId);
  const session = await authService.getSession(config, sessionIdHash);
  if (!session) return null;
  const provider = getAuthProviderForIdentity(config, session.user.identityProvider);
  if (!provider) {
    await authService.revokeSession(config, sessionIdHash);
    return null;
  }

  let tokenBundle = decryptTokenBundle<TokenBundle>(
    {
      ciphertext: session.ciphertext,
      nonce: session.nonce,
      authTag: session.authTag,
    },
    config.sessionSecret,
  );
  if (!tokenBundle.accessToken || !Number.isFinite(tokenBundle.expiresAt)) {
    await authService.revokeSession(config, sessionIdHash);
    return null;
  }

  if (tokenBundle.expiresAt <= Date.now() + 60_000) {
    if (!tokenBundle.refreshToken) {
      await authService.revokeSession(config, sessionIdHash);
      return null;
    }
    try {
      tokenBundle = await refreshAccessToken(provider, tokenBundle);
      const encrypted = encryptBundle(tokenBundle, config.sessionSecret);
      await authService.updateSessionTokens(config, sessionIdHash, encrypted);
    } catch {
      await authService.revokeSession(config, sessionIdHash);
      return null;
    }
  }

  try {
    const verified = await verifyAccessToken(provider, tokenBundle.accessToken);
    if (
      !accessTokenMatchesUser(verified, session.user) ||
      String(verified.tid ?? "").toLowerCase() !== provider.tenantId.toLowerCase()
    ) {
      await authService.revokeSession(config, sessionIdHash);
      return null;
    }
  } catch {
    await authService.revokeSession(config, sessionIdHash);
    return null;
  }
  return { user: session.user, sessionIdHash };
}

function encryptBundle(bundle: TokenBundle, secret: string) {
  return encryptTokenBundle(bundle, secret);
}

export function requireApprovedCustomer(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  requireSession(req, res, () => {
    const auth = res.locals.auth as RequestAuth;
    if (
      auth.user.userType !== "EXTERNAL" ||
      auth.user.approvalStatus !== "APPROVED" ||
      !auth.user.registrationComplete ||
      !auth.user.isActive
    ) {
      res.status(403).json({ error: "An approved and complete member registration is required." });
      return;
    }
    next();
  });
}

export function requireInternalRoles(
  roles: readonly InternalApplicationRole[],
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    requireSession(req, res, () => {
      const auth = res.locals.auth as RequestAuth;
      if (
        auth.user.userType !== "INTERNAL" ||
        auth.user.approvalStatus !== "APPROVED" ||
        !auth.user.isActive ||
        !auth.user.applicationRole ||
        !roles.includes(auth.user.applicationRole)
      ) {
        res.status(403).json({ error: "This internal role is not authorized for the requested action." });
        return;
      }
      next();
    });
  };
}

export function requireRolePermission(permission: RolePermission) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const authorize = (): void => {
      const auth = res.locals.auth as RequestAuth;
      const role = resolveApplicationRole(auth.user);
      if (!roleHasPermission(role, permission)) {
        res.status(403).json({ error: "This role is not authorized for the requested action." });
        return;
      }
      res.locals.userId = auth.user.id;
      next();
    };
    if (res.locals.auth) {
      authorize();
    } else {
      requireSession(req, res, authorize);
    }
  };
}
