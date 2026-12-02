import assert from "node:assert/strict";
import test from "node:test";
import type { Request, Response } from "express";
import type { AuthConfig } from "../../../src/config/auth";
import { ReviewController } from "../../../src/features/reviews/review.controller";
import type { ReviewService } from "../../../src/features/reviews/review.service";

function createResponse() {
  let statusCode = 200;
  let body: unknown;
  const response = {
    locals: {
      auth: {
        user: {
          applicationRole: "ADMIN",
        },
      },
    },
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(value: unknown) {
      body = value;
      return this;
    },
  };
  return {
    response: response as unknown as Response,
    getStatus: () => statusCode,
    getBody: () => body,
  };
}

test("registration list forwards trimmed search and status to the existing service", async () => {
  const calls: Array<{ status?: string; search?: string }> = [];
  const service = {
    list: async (_config: AuthConfig, status?: string, search?: string) => {
      calls.push({ status, search });
      return [];
    },
  } as unknown as ReviewService;
  const controller = new ReviewController(service, () => ({} as AuthConfig));
  const res = createResponse();

  await controller.list(
    { query: { status: "APPROVED", search: "  Nitesh Singla  " } } as Request,
    res.response,
  );

  assert.equal(res.getStatus(), 200);
  assert.deepEqual(calls, [{ status: "APPROVED", search: "Nitesh Singla" }]);
  assert.deepEqual(res.getBody(), []);
});

test("registration list rejects search values longer than the API contract", async () => {
  let listCalls = 0;
  const service = {
    list: async () => {
      listCalls += 1;
      return [];
    },
  } as unknown as ReviewService;
  const controller = new ReviewController(service, () => ({} as AuthConfig));
  const res = createResponse();

  await controller.list(
    { query: { search: "x".repeat(201) } } as Request,
    res.response,
  );

  assert.equal(res.getStatus(), 400);
  assert.equal(listCalls, 0);
});

test("registration list treats whitespace-only search as no search", async () => {
  const calls: Array<{ status?: string; search?: string }> = [];
  const service = {
    list: async (_config: AuthConfig, status?: string, search?: string) => {
      calls.push({ status, search });
      return [];
    },
  } as unknown as ReviewService;
  const controller = new ReviewController(service, () => ({} as AuthConfig));
  const res = createResponse();

  await controller.list(
    { query: { search: "   " } } as Request,
    res.response,
  );

  assert.equal(res.getStatus(), 200);
  assert.deepEqual(calls, [{ status: "PENDING", search: undefined }]);
});
