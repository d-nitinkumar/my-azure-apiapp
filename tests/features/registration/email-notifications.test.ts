import assert from "node:assert/strict";
import { test } from "node:test";
import type { ProxyOptions } from "@replit/connectors-sdk";
import {
  ApplicantEmailError,
  sendApplicantInformationRequestEmail,
} from "../../../src/identity/email-notifications";

test("information request email uses the registered address and safely renders reviewer text", async () => {
  let captured: { connectorName: string; path: string; options?: ProxyOptions } | undefined;
  const proxy = async (connectorName: string, path: string, options?: ProxyOptions) => {
    captured = { connectorName, path, options };
    return new Response(null, { status: 200 });
  };

  await sendApplicantInformationRequestEmail({
    email: "applicant@example.test",
    firstName: "<Taylor>",
    requestMessage: "Please clarify <script>alert('x')</script> & dates.",
    responseUrl: "https://portal.example.test/registration-response?token=private-token",
    idempotencyKey: "a".repeat(64),
  }, proxy);

  assert.equal(captured?.connectorName, "resend");
  assert.equal(captured?.path, "/emails");
  assert.equal(captured?.options?.method, "POST");
  assert.equal(captured?.options?.headers?.["Idempotency-Key"], `application-response-${"a".repeat(64)}`);
  const body = JSON.parse(captured?.options?.body as string) as {
    to: string;
    subject: string;
    text: string;
    html: string;
    reply_to: string;
  };
  assert.equal(body.to, "applicant@example.test");
  assert.equal(body.reply_to, "community@jkcf.org");
  assert.match(body.text, /Please clarify <script>alert\('x'\)<\/script> & dates\./);
  assert.match(body.html, /&lt;script&gt;alert\(&#39;x&#39;\)&lt;\/script&gt; &amp; dates\./);
  assert.match(body.text, /private-token/);
  assert.match(body.html, /private-token/);
  assert.match(body.subject, /application/);
});

test("information request email reports delivery errors without exposing provider response content", async () => {
  const proxy = async () => new Response("private provider diagnostic", { status: 403 });
  await assert.rejects(
    sendApplicantInformationRequestEmail({
      email: "applicant@example.test",
      firstName: "Taylor",
      requestMessage: "Please provide a missing detail.",
      responseUrl: "https://portal.example.test/registration-response?token=private-token",
      idempotencyKey: "b".repeat(64),
    }, proxy),
    (error: unknown) => {
      assert.ok(error instanceof ApplicantEmailError);
      assert.equal(error.code, "RESEND_HTTP_403");
      assert.equal(error.message.includes("private provider diagnostic"), false);
      return true;
    },
  );
});
