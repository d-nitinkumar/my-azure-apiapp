import assert from "node:assert/strict";
import test from "node:test";
import type { Request, Response } from "express";
import type { AuthConfig } from "../../../src/config/auth";
import { RegistrationController } from "../../../src/features/registration/registration.controller";
import type { RegistrationService } from "../../../src/features/registration/registration.service";
import { TextCaptchaService } from "../../../src/features/registration/text-captcha.service";

test("returns a readable conflict when the email already belongs to an account or application", async () => {
  const controller = new RegistrationController(
    { submitApplication: async () => null } as unknown as RegistrationService,
    () => ({} as AuthConfig),
    { consumeVerificationToken: () => true } as unknown as TextCaptchaService,
  );
  const req = {
    ip: "127.0.0.1",
    body: {
      firstName: "Asha",
      lastName: "Rao",
      email: "asha@example.test",
      mobileNumber: "+1 (555) 123-4567",
      organizationName: "Example School",
      termsAccepted: true,
      captchaVerificationToken: "123e4567-e89b-12d3-a456-426614174000",
    },
  } as unknown as Request;
  let statusCode = 200;
  let responseBody: unknown;
  const res = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(body: unknown) {
      responseBody = body;
      return this;
    },
  } as unknown as Response;

  await controller.submit(req, res);

  assert.equal(statusCode, 409);
  assert.deepEqual(responseBody, {
    error: "This email is already associated with an account or application. Please sign in, or contact member support if you need help.",
  });
});
