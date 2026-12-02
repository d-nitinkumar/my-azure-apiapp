import type { Request, Response } from "express";
import { GetAuthMeResponse, LogoutAuthSessionResponse } from "../../contracts";
import type { AuthConfig } from "../../config/auth";
import { getAuthProviderForIdentity, readAuthConfig } from "../../config/auth";
import { decryptTokenBundle } from "../../identity/crypto";
import { createProviderLogoutUrl } from "../../identity/oidc";
import { AUTH_COOKIE_NAME, type RequestAuth } from "../../middleware/auth";
import type { AuthService } from "./auth.service";

export class AuthController {
  constructor(
    private readonly service: AuthService,
    private readonly getConfig: () => AuthConfig = readAuthConfig,
  ) {}

  getCurrentUser = (_req: Request, res: Response): void => {
    const auth = res.locals.auth as RequestAuth;
    res.json(
      GetAuthMeResponse.parse({
        id: auth.user.id,
        userType: auth.user.userType,
        applicationRole: auth.user.applicationRole,
        approvalStatus: auth.user.approvalStatus,
        email: auth.user.email,
        firstName: auth.user.firstName,
        lastName: auth.user.lastName,
        mobileNumber: auth.user.mobileNumber,
        organizationName: auth.user.organizationName,
        registrationComplete: auth.user.registrationComplete,
        isActive: auth.user.isActive,
      }),
    );
  };

  logout = async (_req: Request, res: Response): Promise<void> => {
    const config = this.getConfig();
    const auth = res.locals.auth as RequestAuth;
    const session = await this.service.getSession(config, auth.sessionIdHash);
    let providerLogoutUrl: string | null = null;
    if (session) {
      try {
        const bundle = decryptTokenBundle<{ idToken?: string | null }>(
          {
            ciphertext: session.ciphertext,
            nonce: session.nonce,
            authTag: session.authTag,
          },
          config.sessionSecret,
        );
        const provider = getAuthProviderForIdentity(config, auth.user.identityProvider);
        if (provider) {
          providerLogoutUrl = await createProviderLogoutUrl(provider, bundle.idToken ?? null);
        }
      } catch {
        // Local session revocation must still complete if provider logout metadata
        // is unavailable.
      }
    }
    await this.service.deleteSession(config, auth.sessionIdHash);
    res.clearCookie(AUTH_COOKIE_NAME, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
    });
    res.json(LogoutAuthSessionResponse.parse({ providerLogoutUrl }));
  };
}
