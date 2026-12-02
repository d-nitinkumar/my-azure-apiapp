import assert from "node:assert/strict";
import { test } from "node:test";
import { validateLoginEmail } from "../../../src/features/auth/auth.validation";

test("rejects malformed sign-in email addresses", () => {
  assert.equal(validateLoginEmail("nitesh.example.com"), "Enter a valid email address.");
});

test("suggests the correct common provider domain for a likely typo", () => {
  assert.equal(
    validateLoginEmail("niteshsingla@gmail.comm"),
    "Check the email domain spelling. Did you mean niteshsingla@gmail.com?",
  );
});

test("accepts a syntactically valid address with a non-common domain", () => {
  assert.equal(validateLoginEmail("person@mail.example.org"), null);
});
