import assert from "node:assert/strict";
import test from "node:test";
import {
  SubmitRegistrationBody,
  VerifyRegistrationCaptchaBody,
} from "../../../src/contracts";
import { TextCaptchaService } from "../../../src/features/registration/text-captcha.service";

const application = {
  firstName: "Asha",
  lastName: "Rao",
  email: "asha@example.test",
  mobileNumber: "1234567890",
  organizationName: "Example School",
  termsAccepted: true,
};

test("new applications require a CAPTCHA verification token", () => {
  assert.equal(
    SubmitRegistrationBody.safeParse({
      ...application,
      captchaVerificationToken: "11111111-1111-4111-8111-111111111111",
    }).success,
    true,
  );
  assert.equal(SubmitRegistrationBody.safeParse(application).success, false);
});

test("CAPTCHA verification requires a challenge ID and six-character answer", () => {
  assert.equal(
    VerifyRegistrationCaptchaBody.safeParse({
      challengeId: "11111111-1111-4111-8111-111111111111",
      answer: "A2B3C4",
    }).success,
    true,
  );
  assert.equal(
    VerifyRegistrationCaptchaBody.safeParse({
      challengeId: "invalid",
      answer: "short",
    }).success,
    false,
  );
});

test("creates a text image and issues a one-time registration token after a correct answer", () => {
  const service = new TextCaptchaService(() => 1_000, () => 0);
  const challenge = service.createChallenge("127.0.0.1");

  assert.match(challenge.imageDataUrl, /^data:image\/svg\+xml;base64,/);
  assert.equal(challenge.altText, "A distorted six-character verification code");

  const token = service.verifyChallenge(challenge.challengeId, "aaaaaa", "127.0.0.1");
  assert.ok(token);
  assert.equal(service.consumeVerificationToken(token, "127.0.0.1"), true);
  assert.equal(service.consumeVerificationToken(token, "127.0.0.1"), false);
});

test("rejects wrong answers and challenges from a different requester", () => {
  const service = new TextCaptchaService(() => 1_000, () => 0);
  const wrongAnswerChallenge = service.createChallenge("127.0.0.1");
  assert.equal(
    service.verifyChallenge(wrongAnswerChallenge.challengeId, "BBBBBB", "127.0.0.1"),
    null,
  );
  assert.equal(
    service.verifyChallenge(wrongAnswerChallenge.challengeId, "AAAAAA", "127.0.0.1"),
    null,
  );

  const wrongIpChallenge = service.createChallenge("127.0.0.1");
  assert.equal(
    service.verifyChallenge(wrongIpChallenge.challengeId, "AAAAAA", "127.0.0.2"),
    null,
  );
});

test("expires both CAPTCHA challenges and verified registration tokens", () => {
  let now = 1_000;
  const service = new TextCaptchaService(() => now, () => 0);
  const challenge = service.createChallenge("127.0.0.1");
  const token = service.verifyChallenge(challenge.challengeId, "AAAAAA", "127.0.0.1");
  assert.ok(token);

  now += 10 * 60 * 1000;
  assert.equal(service.consumeVerificationToken(token, "127.0.0.1"), false);

  const expiredChallenge = service.createChallenge("127.0.0.1");
  now += 5 * 60 * 1000;
  assert.equal(
    service.verifyChallenge(expiredChallenge.challengeId, "AAAAAA", "127.0.0.1"),
    null,
  );
});
