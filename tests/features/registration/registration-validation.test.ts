import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizeRegistrationBody,
  validateRegistrationFields,
} from "../../../src/features/registration/registration.validation";

const validApplication = {
  firstName: " Asha ",
  lastName: " Rao ",
  email: " asha@example.test ",
  mobileNumber: "+1 (555) 123-4567",
  organizationName: " Example School ",
};

test("normalizes surrounding whitespace before validating application fields", () => {
  const normalized = normalizeRegistrationBody(validApplication) as typeof validApplication;
  assert.deepEqual(normalized, {
    firstName: "Asha",
    lastName: "Rao",
    email: "asha@example.test",
    mobileNumber: "+1 (555) 123-4567",
    organizationName: "Example School",
  });
  assert.equal(validateRegistrationFields(normalized), null);
});

test("rejects blank names, too-short organizations, and malformed phone numbers", () => {
  assert.equal(
    validateRegistrationFields({ ...validApplication, firstName: "   " }),
    "First name is required.",
  );
  assert.equal(
    validateRegistrationFields({ ...validApplication, organizationName: " X " }),
    "School or organization must be at least 2 characters.",
  );
  assert.equal(
    validateRegistrationFields({ ...validApplication, mobileNumber: "call me" }),
    "Enter a valid phone number with 7 to 15 digits.",
  );
  assert.equal(
    validateRegistrationFields({ ...validApplication, mobileNumber: "123456" }),
    "Enter a valid phone number with 7 to 15 digits.",
  );
});

test("validates existing member profile completion without requiring identity fields", () => {
  assert.equal(
    validateRegistrationFields(
      { mobileNumber: "555-123-4567", organizationName: "JKCF" },
      { includeIdentityFields: false },
    ),
    null,
  );
});
