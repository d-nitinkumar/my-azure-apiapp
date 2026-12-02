type RegistrationFields = {
  firstName?: string;
  lastName?: string;
  email?: string;
  mobileNumber: string;
  organizationName: string;
};

const textFields = ["firstName", "lastName", "email", "mobileNumber", "organizationName"] as const;
const phoneCharactersPattern = /^\+?[0-9\s().-]+$/;

export function normalizeRegistrationBody(body: unknown): unknown {
  if (!body || typeof body !== "object" || Array.isArray(body)) return body;

  const normalized = { ...body } as Record<string, unknown>;
  for (const field of textFields) {
    if (typeof normalized[field] === "string") {
      normalized[field] = normalized[field].trim();
    }
  }
  return normalized;
}

export function validateRegistrationFields(
  input: RegistrationFields,
  { includeIdentityFields = true }: { includeIdentityFields?: boolean } = {},
): string | null {
  if (includeIdentityFields) {
    for (const [label, value] of [
      ["First name", input.firstName],
      ["Last name", input.lastName],
    ] as const) {
      if (!value?.trim()) return `${label} is required.`;
      if (value.length > 120) return `${label} must be 120 characters or fewer.`;
    }
    if (!input.email?.trim()) return "Email address is required.";
    if (input.email.length > 320) return "Email address must be 320 characters or fewer.";
  }

  const mobileNumber = input.mobileNumber.trim();
  const digitCount = mobileNumber.replace(/\D/g, "").length;
  if (!mobileNumber) return "Mobile number is required.";
  if (!phoneCharactersPattern.test(mobileNumber) || digitCount < 7 || digitCount > 15) {
    return "Enter a valid phone number with 7 to 15 digits.";
  }
  if (mobileNumber.length > 40) return "Mobile number must be 40 characters or fewer.";

  const organizationName = input.organizationName.trim();
  if (organizationName.length < 2) return "School or organization must be at least 2 characters.";
  if (organizationName.length > 200) return "School or organization must be 200 characters or fewer.";

  return null;
}
