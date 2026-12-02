import { ReplitConnectors } from "@replit/connectors-sdk";

const resend = new ReplitConnectors();
const sender = "Cooke Scholar Community <community@jkcf.org>";

export class ApplicantEmailError extends Error {
  constructor(readonly code: string) {
    super("Applicant email notification could not be delivered.");
    this.name = "ApplicantEmailError";
  }
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export async function sendApplicantInformationRequestEmail({
  email,
  firstName,
  requestMessage,
  responseUrl,
  idempotencyKey,
}: {
  email: string;
  firstName: string;
  requestMessage: string;
  responseUrl: string;
  idempotencyKey: string;
}, proxy: ReplitConnectors["proxy"] = resend.proxy.bind(resend)): Promise<void> {
  let response: Response;
  try {
    response = await proxy("resend", "/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": `application-response-${idempotencyKey}`,
      },
      body: JSON.stringify({
        from: sender,
        to: email,
        reply_to: "community@jkcf.org",
        subject: "The Cooke Foundation needs more information about your application",
        text: [
          `Hello ${firstName},`,
          "",
          "The Cooke Foundation team has a question about your membership application:",
          "",
          requestMessage,
          "",
          "Use this secure link to respond. It expires in seven days and can only be used once:",
          responseUrl,
          "",
          "If you did not submit an application, you can ignore this email.",
          "",
          "Cooke Scholar Community",
        ].join("\n"),
        html: `
          <p>Hello ${escapeHtml(firstName)},</p>
          <p>The Cooke Foundation team has a question about your membership application:</p>
          <blockquote style="margin:20px 0;padding:12px 16px;border-left:3px solid #0873a3;color:#173c58;white-space:pre-wrap">${escapeHtml(requestMessage)}</blockquote>
          <p><a href="${escapeHtml(responseUrl)}">Respond securely</a></p>
          <p>This link expires in seven days and can only be used once.</p>
          <p>If you did not submit an application, you can ignore this email.</p>
          <p>Cooke Scholar Community</p>
        `,
      }),
    });
  } catch {
    throw new ApplicantEmailError("RESEND_UNAVAILABLE");
  }

  if (!response.ok) {
    throw new ApplicantEmailError(`RESEND_HTTP_${response.status}`);
  }
}
