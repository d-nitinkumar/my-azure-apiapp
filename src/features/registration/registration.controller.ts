import type { Request, Response } from "express";
import {
  CompleteExistingRegistrationBody,
  GetRegistrationResponseRequestQueryParams,
  GetRegistrationResponseRequestResponse,
  GetRegistrationStatusResponse,
  SubmitRegistrationBody,
  SubmitRegistrationResponse,
  SubmitRegistrationResponseBody,
  SubmitRegistrationResponseResponse,
  VerifyRegistrationCaptchaBody,
} from "../../contracts";
import type { AuthConfig } from "../../config/auth";
import { readAuthConfig } from "../../config/auth";
import { hashApplicantResponseToken } from "../../identity/crypto";
import type { RequestAuth } from "../../middleware/auth";
import type { RegistrationService } from "./registration.service";
import { TextCaptchaService } from "./text-captcha.service";
import { normalizeRegistrationBody, validateRegistrationFields } from "./registration.validation";

export class RegistrationController {
  constructor(
    private readonly service: RegistrationService,
    private readonly getConfig: () => AuthConfig = readAuthConfig,
    private readonly captchaService: TextCaptchaService = new TextCaptchaService(),
  ) {}

  getStatus = (_req: Request, res: Response): void => {
    const auth = res.locals.auth as RequestAuth;
    res.json(
      GetRegistrationStatusResponse.parse({
        ...auth.user,
        id: auth.user.id,
        provisioningStatus: "NOT_APPLICABLE",
      }),
    );
  };

  submit = async (req: Request, res: Response): Promise<void> => {
    const parsed = SubmitRegistrationBody.safeParse(normalizeRegistrationBody(req.body));
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const { captchaVerificationToken, ...applicationInput } = parsed.data;
    const validationError = validateRegistrationFields(applicationInput);
    if (validationError) {
      res.status(400).json({ error: validationError });
      return;
    }
    if (!this.captchaService.consumeVerificationToken(captchaVerificationToken, req.ip || "unknown")) {
      res.status(400).json({ error: "Complete the CAPTCHA verification again before submitting." });
      return;
    }
    const application = await this.service.submitApplication(this.getConfig(), applicationInput);
    if (!application) {
      res.status(409).json({
        error: "This email is already associated with an account or application. Please sign in, or contact member support if you need help.",
      });
      return;
    }
    res.status(201).json(SubmitRegistrationResponse.parse(application));
  };

  getCaptcha = (req: Request, res: Response): void => {
    res.setHeader("Cache-Control", "no-store, max-age=0");
    res.json(this.captchaService.createChallenge(req.ip || "unknown"));
  };

  verifyCaptcha = (req: Request, res: Response): void => {
    res.setHeader("Cache-Control", "no-store, max-age=0");
    const body = VerifyRegistrationCaptchaBody.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: "Enter the six characters shown in the verification image." });
      return;
    }

    const captchaVerificationToken = this.captchaService.verifyChallenge(
      body.data.challengeId,
      body.data.answer,
      req.ip || "unknown",
    );
    if (!captchaVerificationToken) {
      res.status(400).json({ error: "The text did not match or has expired. Load a new image and try again." });
      return;
    }
    res.json({ captchaVerificationToken });
  };

  completeExisting = async (req: Request, res: Response): Promise<void> => {
    const parsed = CompleteExistingRegistrationBody.safeParse(normalizeRegistrationBody(req.body));
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const validationError = validateRegistrationFields(parsed.data, { includeIdentityFields: false });
    if (validationError) {
      res.status(400).json({ error: validationError });
      return;
    }
    const auth = res.locals.auth as RequestAuth;
    const updated = await this.service.completeExistingMember(
      this.getConfig(),
      auth.user.id,
      parsed.data,
    );
    if (!updated) {
      res.status(409).json({
        error: "This account cannot complete registration. Refresh the page and try again.",
      });
      return;
    }
    res.json(
      SubmitRegistrationResponse.parse({
        ...updated,
        provisioningStatus: "NOT_APPLICABLE",
      }),
    );
  };

  getResponseRequest = async (req: Request, res: Response): Promise<void> => {
    res.setHeader("Cache-Control", "no-store, max-age=0");
    const query = GetRegistrationResponseRequestQueryParams.safeParse(req.query);
    if (!query.success) {
      res.status(404).json({
        error: "This response link is invalid, expired, or has already been used.",
      });
      return;
    }
    const request = await this.service.getResponseRequest(
      this.getConfig(),
      hashApplicantResponseToken(query.data.token),
    );
    if (!request) {
      res.status(404).json({
        error: "This response link is invalid, expired, or has already been used.",
      });
      return;
    }
    res.setHeader("Referrer-Policy", "no-referrer");
    res.json(GetRegistrationResponseRequestResponse.parse(request));
  };

  submitResponse = async (req: Request, res: Response): Promise<void> => {
    res.setHeader("Cache-Control", "no-store, max-age=0");
    const body = SubmitRegistrationResponseBody.safeParse(req.body);
    if (!body.success || !body.data.response.trim()) {
      res.status(400).json({ error: "Enter a response before submitting." });
      return;
    }
    const submitted = await this.service.submitResponse(
      this.getConfig(),
      hashApplicantResponseToken(body.data.token),
      body.data.response.trim(),
    );
    if (!submitted) {
      res.status(404).json({
        error: "This response link is invalid, expired, or has already been used.",
      });
      return;
    }
    res.json(SubmitRegistrationResponseResponse.parse({ submitted: true }));
  };
}
