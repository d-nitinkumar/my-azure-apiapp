import assert from "node:assert/strict";
import { test } from "node:test";
import type { Request, Response } from "express";
import type { AuthConfig } from "../../../src/config/auth";
import { ReviewController } from "../../../src/features/reviews/review.controller";
import type { ReviewService } from "../../../src/features/reviews/review.service";

function createResponse() {
  return {
    statusCode: 200,
    body: undefined as unknown,
    ended: false,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(body: unknown) {
      this.body = body;
      return this;
    },
    end() {
      this.ended = true;
      return this;
    },
  };
}

async function deleteResponse(result: string) {
  const service = {
    deleteMemberApplication: async () => result,
  } as unknown as ReviewService;
  const controller = new ReviewController(service, () => ({} as AuthConfig));
  const response = createResponse();
  await controller.deleteById(
    { params: { id: "application:42" } } as Request,
    response as unknown as Response,
  );
  return response;
}

test("registration deletion returns 204 after the transaction succeeds", async () => {
  const response = await deleteResponse("deleted");
  assert.equal(response.statusCode, 204);
  assert.equal(response.ended, true);
});

test("registration deletion reports a missing application", async () => {
  const response = await deleteResponse("not_found");
  assert.equal(response.statusCode, 404);
  assert.deepEqual(response.body, { error: "Registration not found." });
});

test("registration deletion refuses unsafe account relationships", async () => {
  const provisioning = await deleteResponse("provisioning_in_progress");
  assert.equal(provisioning.statusCode, 409);

  const inconsistent = await deleteResponse("inconsistent_links");
  assert.equal(inconsistent.statusCode, 409);
  assert.match(String((inconsistent.body as { error: string }).error), /Nothing was deleted/);
});
