import { Router, type IRouter, type NextFunction, type Request, type Response } from "express";
import {
  ApproveRegistrationBody,
  ApproveRegistrationParams,
  ApproveRegistrationResponse,
  GetAuthConfigResponse,
  GetAdminExternalSignupStatusResponse,
  GetRegistrationParams,
  GetRegistrationResponse,
  ReactivateRegistrationBody,
  ReactivateRegistrationParams,
  ReactivateRegistrationResponse,
  RejectRegistrationBody,
  RejectRegistrationParams,
  RejectRegistrationResponse,
  ReviewRegistrationBody,
  StartAuthLoginBody,
  StartAuthLoginResponse,
  SuspendRegistrationBody,
  SuspendRegistrationParams,
  SuspendRegistrationResponse,
} from "../contracts";
import {
  authReadiness,
  getAuthProviderForFlow,
  isWorkforceDirectAuthConfigured,
  isExternalProvisioningConfigured,
  readAuthConfig,
  readExternalFlowReadConfig,
  type DatabaseStatus,
} from "../config/auth";
import { API_V1_PREFIX } from "../config/api";
import { AuthController } from "../features/auth/auth.controller";
import { validateLoginEmail } from "../features/auth/auth.validation";
import {
  createApplicantResponseToken,
  hashApplicantResponseToken,
} from "../identity/crypto";
import type { ApprovalProfile } from "../features/reviews/review.repository";
import {
  adminUsersService,
  authService,
  registrationService,
  reviewService,
} from "../features/container";
import { AdminUsersController } from "../features/admin-users/admin-users.controller";
import { RegistrationController } from "../features/registration/registration.controller";
import { ReviewController } from "../features/reviews/review.controller";
import {
  ExternalProvisioningError,
} from "../identity/external-provisioning";
import { LocalRecordMappingError } from "../identity/store";
import {
  checkExternalSelfServiceSignup,
  ExternalSignupFlowError,
} from "../identity/external-signup-flow";
import { ApplicantEmailError } from "../identity/email-notifications";
import {
  AUTH_COOKIE_NAME,
  OIDC_STATE_COOKIE_NAME,
  requireInternalRoles,
  requireSession,
  type RequestAuth,
} from "../middleware/auth";

const router: IRouter = Router();
const authController = new AuthController(authService);
const adminUsersController = new AdminUsersController(adminUsersService);
const registrationController = new RegistrationController(registrationService);
const reviewController = new ReviewController(reviewService);

type CookieRequest = Request & { cookies?: Record<string, string> };

let databaseReadinessCache: { status: DatabaseStatus; expiresAt: number } | undefined;
const registrationAttempts = new Map<string, { count: number; resetAt: number }>();
const registrationCaptchaAttempts = new Map<string, { count: number; resetAt: number }>();
const signInDiscoveryAttempts = new Map<string, { count: number; resetAt: number }>();
const responseLinkAttempts = new Map<string, { count: number; resetAt: number }>();
const signInDiscoveryLimit = process.env.NODE_ENV === "production" ? 10 : 30;
const signInDiscoveryWindowMs = 15 * 60 * 1000;

function limitPublicRegistration(req: Request, res: Response, next: NextFunction): void {
  const now = Date.now();
  const key = req.ip || "unknown";
  const previous = registrationAttempts.get(key);
  if (!previous || previous.resetAt <= now) {
    registrationAttempts.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 });
    next();
    return;
  }
  if (previous.count >= 5) {
    res.status(429).json({ error: "Too many applications were submitted. Please try again later." });
    return;
  }
  previous.count += 1;
  if (registrationAttempts.size > 5000) {
    for (const [ip, entry] of registrationAttempts) {
      if (entry.resetAt <= now) registrationAttempts.delete(ip);
    }
  }
  next();
}

function limitRegistrationCaptcha(req: Request, res: Response, next: NextFunction): void {
  const now = Date.now();
  const key = req.ip || "unknown";
  const previous = registrationCaptchaAttempts.get(key);
  if (!previous || previous.resetAt <= now) {
    if (registrationCaptchaAttempts.size >= 5000) {
      for (const [ip, entry] of registrationCaptchaAttempts) {
        if (entry.resetAt <= now) registrationCaptchaAttempts.delete(ip);
      }
      if (registrationCaptchaAttempts.size >= 5000) {
        const oldestIp = registrationCaptchaAttempts.keys().next().value;
        if (oldestIp) registrationCaptchaAttempts.delete(oldestIp);
      }
    }
    registrationCaptchaAttempts.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 });
    next();
    return;
  }
  if (previous.count >= 30) {
    res.status(429).json({ error: "Too many verification requests. Please try again later." });
    return;
  }
  previous.count += 1;
  if (registrationCaptchaAttempts.size > 5000) {
    for (const [ip, entry] of registrationCaptchaAttempts) {
      if (entry.resetAt <= now) registrationCaptchaAttempts.delete(ip);
    }
  }
  next();
}

function limitSignInDiscovery(req: Request, res: Response, next: NextFunction): void {
  const now = Date.now();
  const key = req.ip || "unknown";
  const previous = signInDiscoveryAttempts.get(key);
  if (!previous || previous.resetAt <= now) {
    if (signInDiscoveryAttempts.size >= 5000) {
      for (const [attemptKey, attempt] of signInDiscoveryAttempts) {
        if (attempt.resetAt <= now) signInDiscoveryAttempts.delete(attemptKey);
      }
      if (signInDiscoveryAttempts.size >= 5000) {
        const oldestKey = signInDiscoveryAttempts.keys().next().value;
        if (oldestKey) signInDiscoveryAttempts.delete(oldestKey);
      }
    }
    signInDiscoveryAttempts.set(key, { count: 1, resetAt: now + signInDiscoveryWindowMs });
    next();
    return;
  }
  if (previous.count >= signInDiscoveryLimit) {
    const retryAfterSeconds = Math.max(1, Math.ceil((previous.resetAt - now) / 1000));
    res.setHeader("Retry-After", String(retryAfterSeconds));
    res.status(429).json({
      error: `Too many sign-in attempts. Try again in ${Math.ceil(retryAfterSeconds / 60)} minutes.`,
    });
    return;
  }
  previous.count += 1;
  if (signInDiscoveryAttempts.size > 5000) {
    for (const [attemptKey, attempt] of signInDiscoveryAttempts) {
      if (attempt.resetAt <= now) signInDiscoveryAttempts.delete(attemptKey);
    }
  }
  next();
}

function limitPublicResponseLinks(req: Request, res: Response, next: NextFunction): void {
  const now = Date.now();
  const key = req.ip || "unknown";
  const previous = responseLinkAttempts.get(key);
  if (!previous || previous.resetAt <= now) {
    responseLinkAttempts.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 });
    next();
    return;
  }
  if (previous.count >= 30) {
    res.status(429).json({ error: "Too many attempts. Please try again later." });
    return;
  }
  previous.count += 1;
  if (responseLinkAttempts.size > 5000) {
    for (const [ip, entry] of responseLinkAttempts) {
      if (entry.resetAt <= now) responseLinkAttempts.delete(ip);
    }
  }
  next();
}

async function getDatabaseReadiness(config: ReturnType<typeof readAuthConfig>): Promise<DatabaseStatus> {
  if (databaseReadinessCache && databaseReadinessCache.expiresAt > Date.now()) {
    return databaseReadinessCache.status;
  }

  let status: DatabaseStatus = "unavailable";
  try {
    await authService.checkDatabaseConnection(config);
    status = "connected";
  } catch {
    // Return only a status. Connection details and driver errors are not public.
  }
  databaseReadinessCache = { status, expiresAt: Date.now() + 10_000 };
  return status;
}

function csrfOriginAllowed(req: Request): boolean {
  const origin = req.get("origin");
  if (!origin) return false;
  const allowed = new Set(
    (process.env.CORS_ORIGINS ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean),
  );
  try {
    allowed.add(readAuthConfig().applicationBaseUrl);
  } catch {
    // Auth routes remain unavailable until the public origins are configured.
  }
  if (process.env.NODE_ENV !== "production") {
    if (process.env.REPLIT_DEV_DOMAIN) allowed.add(`https://${process.env.REPLIT_DEV_DOMAIN}`);
    allowed.add("http://localhost:5173");
    allowed.add("http://127.0.0.1:5173");
  }
  return allowed.has(origin);
}

function requireCsrfOrigin(req: Request, res: Response, next: NextFunction): void {
  if (!csrfOriginAllowed(req)) {
    res.status(403).json({ error: "Request origin is not allowed." });
    return;
  }
  next();
}

function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };
}

function clearStateCookie(res: Response): void {
  res.clearCookie(OIDC_STATE_COOKIE_NAME, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  });
}

function appRedirect(config: ReturnType<typeof readAuthConfig>, path = "/"): string {
  return new URL(path, `${config.applicationBaseUrl}/`).toString();
}

router.get("/auth/config", async (_req, res): Promise<void> => {
  const initial = authReadiness();
  if (!initial.configurationReady) {
    res.json(GetAuthConfigResponse.parse(initial));
    return;
  }

  let databaseStatus: DatabaseStatus;
  try {
    databaseStatus = await getDatabaseReadiness(readAuthConfig());
  } catch {
    databaseStatus = "not_checked";
  }
  res.json(GetAuthConfigResponse.parse(authReadiness(process.env, databaseStatus)));
});

router.get(
  "/admin/external-signup-status",
  requireInternalRoles(["SUPER_ADMIN", "ADMIN"]),
  async (req, res): Promise<void> => {
    res.setHeader("Cache-Control", "no-store, max-age=0");
    try {
      const readConfig = readExternalFlowReadConfig();
      if (!readConfig) {
        res.json(GetAdminExternalSignupStatusResponse.parse({ status: "not_configured" }));
        return;
      }
      const status = await checkExternalSelfServiceSignup(readConfig);
      res.json(GetAdminExternalSignupStatusResponse.parse({ status }));
    } catch (error) {
      req.log?.warn(
        {
          errorCode: error instanceof ExternalSignupFlowError ? error.code : "UNKNOWN",
        },
        "External ID sign-up configuration check failed",
      );
      res.json(GetAdminExternalSignupStatusResponse.parse({ status: "unavailable" }));
    }
  },
);

router.post("/auth/login", requireCsrfOrigin, limitSignInDiscovery, async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  const parsed = StartAuthLoginBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Enter a valid email address." });
    return;
  }
  const emailError = validateLoginEmail(parsed.data.email);
  if (emailError) {
    res.status(400).json({ error: emailError });
    return;
  }
  let config: ReturnType<typeof readAuthConfig>;
  try {
    config = readAuthConfig();
  } catch {
    res.status(503).json({ error: "Sign-in is temporarily unavailable. Please try again later." });
    return;
  }
  let flow: "customer" | "workforce" | null;
  try {
    flow = await authService.resolveLoginFlow(config, parsed.data.email.trim());
  } catch (error) {
    req.log?.warn(
      {
        errorType: error instanceof Error ? error.name : "UnknownError",
      },
      "Single sign-in provider selection failed",
    );
    res.status(503).json({ error: "Sign-in is temporarily unavailable. Please try again later." });
    return;
  }
  if (!flow) {
    res.status(400).json({ error: "Unable to start sign-in. Check your email or contact support." });
    return;
  }
  if (flow === "workforce" && (!config.workforce || !isWorkforceDirectAuthConfigured())) {
    res.status(503).json({ error: "Sign-in is temporarily unavailable. Please try again later." });
    return;
  }
  const provider = getAuthProviderForFlow(config, flow);
  if (!provider) {
    res.status(503).json({ error: "Sign-in is temporarily unavailable. Please try again later." });
    return;
  }

  let transaction: Awaited<ReturnType<typeof authService.createLoginTransaction>>;
  try {
    transaction = await authService.createLoginTransaction(config, flow, parsed.data.email);
  } catch (error) {
    const cause = error instanceof Error && error.cause instanceof Error
      ? error.cause
      : null;
    const errorDetails =
      error && typeof error === "object"
        ? error as { code?: unknown }
        : null;
    req.log?.warn(
      {
        provider: provider.key,
        errorType: error instanceof Error ? error.name : "UnknownError",
        errorCode: typeof errorDetails?.code === "string" ? errorDetails.code : undefined,
        errorMessage: error instanceof Error ? error.message.slice(0, 240) : undefined,
        causeType: cause?.name,
        causeMessage: cause?.message.slice(0, 240),
      },
      "Microsoft Entra discovery or authorization URL construction failed",
    );
    res.status(503).json({ error: "Sign-in is temporarily unavailable. Please try again later." });
    return;
  }

  try {
    await authService.saveLoginTransaction(
      config,
      flow,
      transaction,
      provider.redirectUri,
      parsed.data.email,
    );
    res.cookie(OIDC_STATE_COOKIE_NAME, transaction.state, cookieOptions(10 * 60 * 1000));
    res.json(StartAuthLoginResponse.parse({
      authorizationUrl: transaction.authorizationUrl.toString(),
    }));
  } catch (error) {
    const databaseError =
      error && typeof error === "object"
        ? error as {
            code?: unknown;
            number?: unknown;
            state?: unknown;
            class?: unknown;
          }
        : null;
    req.log?.warn(
      {
        errorType: error instanceof Error ? error.name : "UnknownError",
        errorCode: typeof databaseError?.code === "string" ? databaseError.code : undefined,
        errorNumber: typeof databaseError?.number === "number" ? databaseError.number : undefined,
        errorState: typeof databaseError?.state === "number" ? databaseError.state : undefined,
        errorClass: typeof databaseError?.class === "number" ? databaseError.class : undefined,
        errorMessage: error instanceof Error ? error.message.slice(0, 240) : undefined,
      },
      "Unable to create the sign-in transaction in SQL Server",
    );
    res.status(503).json({ error: "Sign-in is temporarily unavailable. Please try again later." });
  }
});

router.get("/auth/me", requireSession, authController.getCurrentUser);

router.post("/auth/logout", requireCsrfOrigin, requireSession, authController.logout);

router.get("/registration/status", requireSession, registrationController.getStatus);
router.get("/registration/captcha", limitRegistrationCaptcha, registrationController.getCaptcha);
router.post(
  "/registration/captcha/verify",
  requireCsrfOrigin,
  limitRegistrationCaptcha,
  registrationController.verifyCaptcha,
);

router.post(
  "/registration",
  requireCsrfOrigin,
  limitPublicRegistration,
  registrationController.submit,
);

router.post(
  "/registration/complete",
  requireCsrfOrigin,
  requireSession,
  registrationController.completeExisting,
);

router.get(
  "/registration/response",
  limitPublicResponseLinks,
  registrationController.getResponseRequest,
);

router.post(
  "/registration/response",
  requireCsrfOrigin,
  limitPublicResponseLinks,
  registrationController.submitResponse,
);

router.get(
  "/admin/registrations",
  requireInternalRoles(["SUPER_ADMIN", "ADMIN", "REVIEWER"]),
  reviewController.list,
);

router.get(
  "/admin/registrations/:id",
  requireInternalRoles(["SUPER_ADMIN", "ADMIN", "REVIEWER"]),
  reviewController.getById,
);

router.delete(
  "/admin/registrations/:id",
  requireCsrfOrigin,
  requireInternalRoles(["SUPER_ADMIN", "ADMIN"]),
  reviewController.deleteById,
);

router.post(
  "/admin/registrations/:id/review",
  requireCsrfOrigin,
  requireInternalRoles(["SUPER_ADMIN", "ADMIN", "REVIEWER"]),
  async (req, res): Promise<void> => {
    const params = GetRegistrationParams.safeParse(req.params);
    const body = ReviewRegistrationBody.safeParse(req.body);
    if (!params.success || !body.success || !body.data.reason.trim()) {
      res.status(400).json({ error: "Choose a review action and provide a reason." });
      return;
    }
    const config = readAuthConfig();
    const auth = res.locals.auth as RequestAuth;
    let updatedRegistration;
    if (body.data.action === "REQUESTED_INFORMATION") {
      if (!params.data.id.startsWith("application:")) {
        res.status(409).json({ error: "Secure applicant responses are available only for pre-approval applications." });
        return;
      }
      const token = createApplicantResponseToken();
      const tokenHash = hashApplicantResponseToken(token);
      updatedRegistration = await reviewService.requestMemberInformation(
        config,
        auth.user.id,
        params.data.id,
        body.data.reason.trim(),
        tokenHash,
      );
      if (!updatedRegistration) {
        res.status(409).json({ error: "Only pending applications can receive information requests." });
        return;
      }
      const responseUrl = new URL("/registration-response", config.applicationBaseUrl);
      responseUrl.searchParams.set("token", token);
      try {
        await registrationService.sendInformationRequestEmail({
          email: updatedRegistration.email,
          firstName: updatedRegistration.firstName,
          requestMessage: body.data.reason.trim(),
          responseUrl: responseUrl.toString(),
          idempotencyKey: tokenHash,
        });
      } catch (error) {
        await reviewService.invalidateResponseToken(config, tokenHash);
        req.log?.warn(
          { errorCode: error instanceof ApplicantEmailError ? error.code : "UNKNOWN" },
          "Applicant information request email could not be delivered",
        );
        res.status(502).json({ error: "The comment was recorded, but the email could not be sent. Please retry with a new request." });
        return;
      }
    } else if (params.data.id.startsWith("application:")) {
      updatedRegistration = await reviewService.recordMemberReviewAction(
        config,
        auth.user.id,
        params.data.id,
        body.data.action,
        body.data.reason.trim(),
      );
    } else {
      updatedRegistration = await reviewService.recordLegacyReviewAction(
        config,
        auth.user.id,
        params.data.id.replace(/^legacy:/, ""),
        body.data.action,
        body.data.reason.trim(),
      );
    }
    if (!updatedRegistration) {
      res.status(409).json({ error: "Only complete pending registrations can receive review actions." });
      return;
    }
    const registration = await reviewService.getById(config, params.data.id);
    if (!registration) {
      res.status(404).json({ error: "Registration not found." });
      return;
    }
    res.json(
      GetRegistrationResponse.parse({
        registration,
        history: await reviewService.getHistory(config, params.data.id),
      }),
    );
  },
);

router.post(
  "/admin/registrations/:id/approve",
  requireCsrfOrigin,
  requireInternalRoles(["SUPER_ADMIN", "ADMIN"]),
  async (req, res): Promise<void> => {
    const params = ApproveRegistrationParams.safeParse(req.params);
    const body = ApproveRegistrationBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ error: "Invalid approval request." });
      return;
    }
    if (body.data.localRecordId && BigInt(body.data.localRecordId) > 9223372036854775807n) {
      res.status(400).json({ error: "The selected local record ID is invalid." });
      return;
    }
    const approvalProfile = {
      firstName: body.data.firstName.trim(),
      lastName: body.data.lastName.trim(),
      mobileNumber: body.data.mobileNumber.trim(),
      organizationName: body.data.organizationName.trim(),
    };
    if (
      approvalProfile.firstName.length < 1 ||
      approvalProfile.lastName.length < 1 ||
      approvalProfile.mobileNumber.length < 7 ||
      approvalProfile.organizationName.length < 2
    ) {
      res.status(400).json({ error: "Enter valid member profile details before approval." });
      return;
    }
    await transitionRegistration(
      req,
      res,
      params.data.id,
      "APPROVED",
      "APPROVED",
      body.data.reason ?? null,
      ApproveRegistrationResponse,
      approvalProfile,
      body.data.existingExternalObjectId ?? null,
      body.data.localRecordId ?? null,
    );
  },
);

router.post(
  "/admin/registrations/:id/reject",
  requireCsrfOrigin,
  requireInternalRoles(["SUPER_ADMIN", "ADMIN"]),
  async (req, res): Promise<void> => {
    const params = RejectRegistrationParams.safeParse(req.params);
    const body = RejectRegistrationBody.safeParse(req.body);
    if (!params.success || !body.success || !body.data.reason?.trim()) {
      res.status(400).json({ error: "A reason is required to reject a registration." });
      return;
    }
    await transitionRegistration(req, res, params.data.id, "REJECTED", "REJECTED", body.data.reason.trim(), RejectRegistrationResponse);
  },
);

router.post(
  "/admin/registrations/:id/suspend",
  requireCsrfOrigin,
  requireInternalRoles(["SUPER_ADMIN", "ADMIN"]),
  async (req, res): Promise<void> => {
    const params = SuspendRegistrationParams.safeParse(req.params);
    const body = SuspendRegistrationBody.safeParse(req.body);
    if (!params.success || !body.success || !body.data.reason?.trim()) {
      res.status(400).json({ error: "A reason is required to suspend an account." });
      return;
    }
    await transitionRegistration(req, res, params.data.id, "SUSPENDED", "SUSPENDED", body.data.reason.trim(), SuspendRegistrationResponse);
  },
);

router.post(
  "/admin/registrations/:id/reactivate",
  requireCsrfOrigin,
  requireInternalRoles(["SUPER_ADMIN", "ADMIN"]),
  async (req, res): Promise<void> => {
    const params = ReactivateRegistrationParams.safeParse(req.params);
    const body = ReactivateRegistrationBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ error: "Invalid reactivation request." });
      return;
    }
    await transitionRegistration(req, res, params.data.id, "APPROVED", "REACTIVATED", body.data.reason ?? null, ReactivateRegistrationResponse);
  },
);

router.put(
  "/admin/users/:id/role",
  requireCsrfOrigin,
  requireInternalRoles(["SUPER_ADMIN", "ADMIN"]),
  adminUsersController.assignRole,
);

router.get(
  "/admin/users",
  requireInternalRoles(["SUPER_ADMIN", "ADMIN"]),
  adminUsersController.list,
);

async function transitionRegistration(
  req: Request,
  res: Response,
  userId: string,
  status: "APPROVED" | "REJECTED" | "SUSPENDED" | "PENDING",
  action: string,
  reason: string | null,
  responseSchema: { parse(value: unknown): unknown },
  approvalProfile?: ApprovalProfile,
  confirmedExternalObjectId: string | null = null,
  localRecordId: string | null = null,
): Promise<void> {
  const config = readAuthConfig();
  const auth = res.locals.auth as RequestAuth;
  const allowedTransitions: Record<string, string[]> = {
    APPROVED: ["PENDING"],
    REJECTED: ["PENDING"],
    SUSPENDED: ["APPROVED"],
    REACTIVATED: ["SUSPENDED"],
  };
  if (userId.startsWith("application:")) {
    const registration = await reviewService.getById(config, userId);
    if (!registration) {
      res.status(404).json({ error: "Registration not found." });
      return;
    }
    if (!allowedTransitions[action]?.includes(registration.approvalStatus)) {
      res.status(409).json({ error: `Cannot ${action.toLowerCase()} an application in ${registration.approvalStatus} status.` });
      return;
    }

    if (status === "APPROVED" && action === "APPROVED") {
      if (!isExternalProvisioningConfigured()) {
        res.status(503).json({
          error: "External ID provisioning is not configured. Set the API Graph provisioning app settings before approving applications.",
        });
        return;
      }
      let externalObjectIdToLink: string | null = null;
      if (registration.memberMatch?.hasExternalId) {
        if (confirmedExternalObjectId) {
          res.status(409).json({ error: "This member already has a linked External ID account." });
          return;
        }
      } else {
        let externalMatch;
        try {
          externalMatch = await reviewService.findExistingExternalCustomerAccount(config, registration);
        } catch (error) {
          const code = error instanceof ExternalProvisioningError ? error.code : "UNKNOWN";
          req.log?.warn({ code }, "Could not verify the External ID account before approval");
          res.status(503).json({
            code: "EXTERNAL_ACCOUNT_CHECK_UNAVAILABLE",
            error: "The existing External ID account could not be checked. No approval changes were made; try again when account verification is available.",
            externalAccountMatch: {
              status: "UNAVAILABLE",
              email: registration.email,
              externalObjectId: null,
            },
          });
          return;
        }
        if (externalMatch.kind === "ambiguous") {
          res.status(409).json({
            code: "EXTERNAL_ACCOUNT_AMBIGUOUS",
            error: "More than one External ID account has this email identity. Resolve the duplicate accounts before approving this application.",
            externalAccountMatch: {
              status: "AMBIGUOUS",
              email: registration.email,
              externalObjectId: null,
            },
          });
          return;
        }
        if (externalMatch.kind === "match") {
          if (confirmedExternalObjectId !== externalMatch.externalObjectId) {
            res.status(409).json({
              code: "EXTERNAL_ACCOUNT_CONFIRMATION_REQUIRED",
              error: "An existing External ID account matches this registration. Confirm that account, then approve again.",
              externalAccountMatch: {
                status: "MATCH",
                email: registration.email,
                externalObjectId: externalMatch.externalObjectId,
              },
            });
            return;
          }
          externalObjectIdToLink = externalMatch.externalObjectId;
        } else {
          if (confirmedExternalObjectId) {
            res.status(409).json({
              code: "EXTERNAL_ACCOUNT_CONFIRMATION_STALE",
              error: "The confirmed External ID account no longer matches this application. Refresh the application details before approving.",
              externalAccountMatch: {
                status: "NO_MATCH",
                email: registration.email,
                externalObjectId: null,
              },
            });
            return;
          }
          if (registration.externalObjectId) {
            res.status(409).json({
              code: "EXTERNAL_ACCOUNT_UNVERIFIED",
              error: "A previously provisioned External ID account could not be verified. No new account was created; resolve the identity check before retrying.",
              externalAccountMatch: {
                status: "UNAVAILABLE",
                email: registration.email,
                externalObjectId: null,
              },
            });
            return;
          }
        }
      }
      let claimed;
      try {
        claimed = await reviewService.claimProvisioning(
          config,
          auth.user.id,
          userId,
          approvalProfile ?? {
            firstName: registration.firstName,
            lastName: registration.lastName,
            mobileNumber: registration.mobileNumber,
            organizationName: registration.organizationName,
          },
          localRecordId,
          externalObjectIdToLink,
        );
      } catch (error) {
        if (error instanceof LocalRecordMappingError) {
          res.status(409).json({ error: error.message });
          return;
        }
        throw error;
      }
      if (!claimed) {
        res.status(409).json({ error: "This application is already being provisioned or is no longer pending." });
        return;
      }
      try {
        const existingExternalObjectId =
          claimed.externalObjectId ?? claimed.matchedMemberExternalObjectId;
        let externalObjectId: string;
        if (existingExternalObjectId) {
          await reviewService.updateExternalCustomerAccount(config, claimed, existingExternalObjectId);
          externalObjectId = existingExternalObjectId;
        } else {
          externalObjectId = await reviewService.provisionExternalCustomerAccount(config, claimed);
        }
        if (!claimed.externalObjectId) {
          const saved = await reviewService.saveExternalObjectId(config, userId, externalObjectId);
          if (!saved) throw new ExternalProvisioningError("APPLICATION_CHANGED");
        }
        const approved = await reviewService.completeApproval(
          config,
          auth.user.id,
          userId,
          externalObjectId,
          reason,
        );
        if (!approved) {
          throw new ExternalProvisioningError("APPLICATION_CHANGED");
        }
        res.json(responseSchema.parse({
          registration: approved,
          profileSyncReceipt: {
            status: "SYNCED",
            fields: [
              { field: "firstName", value: claimed.firstName },
              { field: "lastName", value: claimed.lastName },
              { field: "mobileNumber", value: claimed.mobileNumber },
              { field: "organizationName", value: claimed.organizationName },
            ],
            emailIdentityStatus: "UNCHANGED",
          },
        }));
      } catch (error) {
        const provisioningErrorCode = error instanceof ExternalProvisioningError
          ? error.code
          : "DATABASE_FINALIZE_FAILED";
        try {
          await reviewService.failProvisioning(
            config,
            auth.user.id,
            userId,
            provisioningErrorCode,
          );
        } catch {
          // Preserve the provisioning failure response if the status update also fails.
        }
        req.log?.error(
          { provisioningErrorCode },
          "External ID member provisioning failed during Admin approval",
        );
        res.status(502).json({
          error: provisioningErrorCode === "USER_UPDATE_FORBIDDEN"
            ? "The existing External ID account could not be updated. Grant Microsoft Graph User.ReadWrite.All with admin consent to the provisioning app, then retry approval."
            : "The External ID account could not be provisioned or updated. The application remains pending; retry approval after resolving the provisioning setup.",
        });
      }
      return;
    }

    const updatedApplication = await reviewService.changeMemberStatus(
      config,
      auth.user.id,
      userId,
      status as "REJECTED" | "SUSPENDED" | "APPROVED",
      action,
      reason,
      registration.approvalStatus as "PENDING" | "APPROVED" | "SUSPENDED",
    );
    if (!updatedApplication) {
      res.status(409).json({ error: "Application status changed or provisioning is in progress; refresh and try again." });
      return;
    }
    res.json(responseSchema.parse(updatedApplication));
    return;
  }

  const legacyUserId = userId.replace(/^legacy:/, "");
  const registration = await reviewService.getLegacyById(config, legacyUserId);
  if (!registration) {
    res.status(404).json({ error: "Registration not found." });
    return;
  }
  if (!registration.registrationComplete) {
    res.status(409).json({ error: "The member must complete required details and accept the terms before review." });
    return;
  }
  if (!allowedTransitions[action]?.includes(registration.approvalStatus)) {
    res.status(409).json({ error: `Cannot ${action.toLowerCase()} an account in ${registration.approvalStatus} status.` });
    return;
  }
  const updated = await reviewService.changeLegacyStatus(
    config,
    auth.user.id,
    legacyUserId,
    status,
    action,
    reason,
    registration.approvalStatus as "PENDING" | "APPROVED" | "SUSPENDED",
  );
  if (!updated) {
    res.status(409).json({ error: "Registration status changed; refresh and try again." });
    return;
  }
  const legacyRegistration = {
    ...updated,
    id: `legacy:${updated.id}`,
    provisioningStatus: "NOT_APPLICABLE",
  };
  res.json(responseSchema.parse(
    action === "APPROVED"
      ? { registration: legacyRegistration, profileSyncReceipt: null }
      : legacyRegistration,
  ));
}

async function handleOidcCallback(req: Request, res: Response): Promise<void> {
  let config: ReturnType<typeof readAuthConfig>;
  try {
    config = readAuthConfig();
  } catch {
    res.status(503).send("Microsoft Entra authentication is not configured.");
    return;
  }

  const stateValue = typeof req.query.state === "string" ? req.query.state : "";
  const cookieState = (req as CookieRequest).cookies?.[OIDC_STATE_COOKIE_NAME] ?? "";
  clearStateCookie(res);
  if (!stateValue || !cookieState || !safeEqual(stateValue, cookieState)) {
    res.status(400).send("The sign-in request expired or could not be verified. Please try again.");
    return;
  }

  const transaction = await authService.consumeLoginTransaction(config, stateValue);
  if (!transaction) {
    res.status(400).send("The sign-in request expired. Please try again.");
    return;
  }

  if (typeof req.query.error === "string") {
    const authPage = transaction.flow === "register" ? "/registration" : "/sign-in";
    const authError = transaction.flow === "workforce" ? "workforce-invalid" : "provider";
    res.redirect(302, appRedirect(config, `${authPage}?authError=${authError}`));
    return;
  }

  try {
    const provider = getAuthProviderForFlow(config, transaction.flow);
    if (!provider || transaction.redirectUri !== provider.redirectUri) {
      res.status(400).send("The sign-in callback does not match its configured Microsoft Entra provider.");
      return;
    }
    const requestCallback = new URL(req.originalUrl, config.apiPublicUrl);
    const configuredCallback = new URL(provider.redirectUri);
    if (
      requestCallback.origin !== configuredCallback.origin ||
      requestCallback.pathname !== configuredCallback.pathname
    ) {
      res.status(400).send("The sign-in callback does not match its configured Microsoft Entra provider.");
      return;
    }
    const callbackUrl = new URL(req.originalUrl, transaction.redirectUri);
    const sessionId = await authService.completeLogin(config, transaction.flow, callbackUrl, {
      state: stateValue,
      nonce: transaction.nonce,
      codeVerifier: transaction.codeVerifier,
    }, transaction.expectedEmail);
    res.cookie(AUTH_COOKIE_NAME, sessionId, cookieOptions(8 * 60 * 60 * 1000));
    res.redirect(302, appRedirect(config, "/continue"));
  } catch (error) {
    const diagnostic = error as Error & {
      code?: unknown;
      claim?: unknown;
      reason?: unknown;
      validationStage?: unknown;
      observedAudience?: unknown;
      expectedAudience?: unknown;
    };
    const failure = classifyAuthFailure(error);
    req.log?.warn({
      errorType: diagnostic.name || "UnknownError",
      failureCode: failure.code,
      ...(failure.claimName ? { configuredClaim: failure.claimName } : {}),
      ...(typeof diagnostic.code === "string" ? { errorCode: diagnostic.code } : {}),
      ...(typeof diagnostic.claim === "string" ? { claim: diagnostic.claim } : {}),
      ...(typeof diagnostic.reason === "string" ? { claimFailureReason: diagnostic.reason } : {}),
      ...(typeof diagnostic.validationStage === "string" ? { validationStage: diagnostic.validationStage } : {}),
      ...(typeof diagnostic.observedAudience === "string" || Array.isArray(diagnostic.observedAudience)
        ? { observedAudience: diagnostic.observedAudience }
        : {}),
      ...(typeof diagnostic.expectedAudience === "string" ? { expectedAudience: diagnostic.expectedAudience } : {}),
    }, "Entra sign-in was rejected");
    const authPage = transaction.flow === "register" ? "/registration" : "/sign-in";
    const authError = authErrorPageCode(failure.code, transaction.flow);
    res.redirect(302, appRedirect(config, `${authPage}?authError=${authError}`));
  }
}

function classifyAuthFailure(error: unknown): { code: string; claimName?: string } {
  const diagnostic = error as Error & {
    claim?: unknown;
    validationStage?: unknown;
  };
  if (
    diagnostic.claim === "aud" &&
    diagnostic.validationStage === "api_access_token"
  ) {
    return { code: "api_audience_mismatch" };
  }

  const message = error instanceof Error ? error.message : "";
  if (message === "Unexpected Microsoft Entra issuer.") {
    return { code: "issuer_mismatch" };
  }
  if (message === "Unexpected Microsoft Entra tenant.") {
    return { code: "tenant_mismatch" };
  }
  if (message === "The Entra ID token and API access token identify different accounts.") {
    return { code: "token_identity_mismatch" };
  }
  if (message === "No approved External ID account is provisioned for this identity.") {
    return { code: "external_account_not_provisioned" };
  }
  if (message.includes("did not present the configured Workforce identity claim")) {
    return { code: "workforce_claim_missing" };
  }
  if (message.includes("changed classification")) {
    return { code: "account_classification_changed" };
  }

  const missingClaim = message.match(/missing the configured claim "([^"]+)"/);
  if (missingClaim) {
    return { code: "configured_claim_missing", claimName: missingClaim[1] };
  }
  const invalidClaim = message.match(/did not satisfy the configured "([^"]+)" claim/);
  if (invalidClaim) {
    return { code: "configured_claim_value_mismatch", claimName: invalidClaim[1] };
  }
  return { code: "verification_failed" };
}

function authErrorPageCode(failureCode: string, flow: "customer" | "workforce" | "register"): string {
  const isWorkforce = flow === "workforce";
  switch (failureCode) {
    case "external_account_not_provisioned":
      return "member-not-approved";
    case "api_audience_mismatch":
      return isWorkforce ? "workforce-audience" : "audience";
    case "issuer_mismatch":
      return isWorkforce ? "workforce-issuer" : "issuer";
    case "tenant_mismatch":
      return isWorkforce ? "workforce-tenant" : "tenant";
    case "configured_claim_missing":
    case "configured_claim_value_mismatch":
      return isWorkforce ? "workforce-claim" : "claim";
    case "workforce_claim_missing":
      return "workforce";
    case "token_identity_mismatch":
      return "identity";
    case "account_classification_changed":
      return "classification";
    default:
      return isWorkforce ? "workforce-verification" : "verification";
  }
}

function safeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) {
    diff |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return diff === 0;
}

function registerCallbackUri(uriValue: string | undefined): void {
  const callbackUri = uriValue?.trim();
  if (!callbackUri) return;
  try {
    const callback = new URL(callbackUri);
    if (!callback.search && !callback.hash) {
      const callbackPath = callback.pathname.startsWith(`${API_V1_PREFIX}/`)
        ? callback.pathname.slice(API_V1_PREFIX.length)
        : callback.pathname;
      if (callbackPath === "/auth/callback" || callbackPath === "/auth/workforce/callback") {
        router.get(callbackPath, handleOidcCallback);
      }
    }
  } catch {
    // /auth/config reports incomplete configuration; invalid callback values
    // are rejected by readAuthConfig when a user attempts sign-in.
  }
}

registerCallbackUri(process.env.EXTERNAL_REDIRECT_URI);
registerCallbackUri(process.env.WORKFORCE_REDIRECT_URI);

export default router;
