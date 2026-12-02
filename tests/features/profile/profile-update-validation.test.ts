import assert from "node:assert/strict";
import { test } from "node:test";
import { UpdateProfileBody } from "../../../src/contracts";

test("profile update accepts empty text fields while preserving the request shape", () => {
  const result = UpdateProfileBody.safeParse({
    name: "",
    role: "",
    location: "",
    bio: "",
    interests: [],
    graduationYear: null,
  });

  assert.equal(result.success, true);
});

test("profile update still validates graduation year values", () => {
  const result = UpdateProfileBody.safeParse({
    name: "",
    role: "",
    location: "",
    bio: "",
    interests: [],
    graduationYear: 1800,
  });

  assert.equal(result.success, false);
});
