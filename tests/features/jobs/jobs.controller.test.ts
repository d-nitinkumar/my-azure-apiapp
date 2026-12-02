import assert from "node:assert/strict";
import test from "node:test";
import type { Request, Response } from "express";
import { JobsController } from "../../../src/features/jobs/jobs.controller";
import { JobsService } from "../../../src/features/jobs/jobs.service";
import {
  OpportunityAlreadyAppliedError,
  type JobsRepositoryPort,
} from "../../../src/features/jobs/jobs.repository";

function createResponse() {
  let statusCode = 200;
  let body: unknown;
  let ended = false;
  const response = {
    locals: { userId: "admin-1" },
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(value: unknown) {
      body = value;
      return this;
    },
    end() {
      ended = true;
      return this;
    },
  };
  return {
    response: response as unknown as Response,
    getStatus: () => statusCode,
    getBody: () => body,
    hasEnded: () => ended,
  };
}

test("public opportunity list validates query values and returns a page", async () => {
  let calls = 0;
  let receivedQuery: Record<string, unknown> | undefined;
  const repository = {
    listPublic: async (query) => {
      calls += 1;
      receivedQuery = query;
      return { items: [], total: 7, page: query.page, pageSize: query.pageSize, totalPages: 2 };
    },
  } as unknown as JobsRepositoryPort;
  const controller = new JobsController(new JobsService(repository));
  const invalid = createResponse();
  await controller.list(
    { query: { page: "0" } } as unknown as Request,
    invalid.response,
    (error) => { throw error; },
  );
  assert.equal(invalid.getStatus(), 400);
  assert.equal(calls, 0);

  const valid = createResponse();
  await controller.list(
    {
      query: {
        page: "2",
        pageSize: "6",
        search: " designer ",
        types: "Full-time,Contract",
        workModes: "ON_SITE,REMOTE",
      },
    } as unknown as Request,
    valid.response,
    (error) => { throw error; },
  );
  assert.equal(valid.getStatus(), 200);
  assert.deepEqual(valid.getBody(), { items: [], total: 7, page: 2, pageSize: 6, totalPages: 2 });
  assert.equal(calls, 1);
  assert.equal(receivedQuery?.types, "Full-time,Contract");
  assert.equal(receivedQuery?.workModes, "ON_SITE,REMOTE");

  const invalidModes = createResponse();
  await controller.list(
    { query: { workModes: "REMOTE,INVALID" } } as unknown as Request,
    invalidModes.response,
    (error) => { throw error; },
  );
  assert.equal(invalidModes.getStatus(), 400);
  assert.equal(calls, 1);
});

test("public opportunity detail does not expose drafts or missing records", async () => {
  const repository = {
    getPublicById: async () => null,
  } as unknown as JobsRepositoryPort;
  const controller = new JobsController(new JobsService(repository));
  const response = createResponse();

  await controller.get(
    { params: { id: "private-draft" } } as unknown as Request,
    response.response,
    (error) => { throw error; },
  );

  assert.equal(response.getStatus(), 404);
  assert.deepEqual(response.getBody(), { error: "Published opportunity not found." });
});

test("published opportunity creation reports deadline validation errors", async () => {
  let createCalls = 0;
  const repository = {
    create: async () => {
      createCalls += 1;
      throw new Error("should not be called");
    },
  } as unknown as JobsRepositoryPort;
  const controller = new JobsController(new JobsService(repository));
  const response = createResponse();

  await controller.create(
    {
      body: {
        title: "Community coordinator",
        company: "Northstar Foundation",
        location: "Chicago, IL",
        type: "Full-time",
        workMode: "HYBRID",
        description: "Coordinate community programs with local partners.",
        status: "PUBLISHED",
        applicationUrl: null,
        applicationDeadline: "2020-01-01",
      },
    } as unknown as Request,
    response.response,
    (error) => { throw error; },
  );

  assert.equal(response.getStatus(), 400);
  assert.match(String((response.getBody() as { error: string }).error), /deadline in the past/i);
  assert.equal(createCalls, 0);
  assert.equal(response.hasEnded(), false);
});

test("member application submission binds the authenticated account and returns a receipt", async () => {
  let received: [string, string] | undefined;
  const repository = {
    apply: async (opportunityId: string, userId: string) => {
      received = [opportunityId, userId];
      return new Date("2026-11-10T12:00:00.000Z");
    },
  } as unknown as JobsRepositoryPort;
  const controller = new JobsController(new JobsService(repository));
  const response = createResponse();

  await controller.apply(
    { params: { id: "opp-1" } } as unknown as Request,
    response.response,
    (error) => { throw error; },
  );

  assert.deepEqual(received, ["opp-1", "admin-1"]);
  assert.equal(response.getStatus(), 201);
  assert.deepEqual(response.getBody(), {
    opportunityId: "opp-1",
    status: "APPLIED",
    appliedAt: new Date("2026-11-10T12:00:00.000Z"),
  });
});

test("duplicate job applications return a readable conflict", async () => {
  const repository = {
    apply: async () => { throw new OpportunityAlreadyAppliedError(); },
  } as unknown as JobsRepositoryPort;
  const controller = new JobsController(new JobsService(repository));
  const response = createResponse();

  await controller.apply(
    { params: { id: "opp-1" } } as unknown as Request,
    response.response,
    (error) => { throw error; },
  );

  assert.equal(response.getStatus(), 409);
  assert.deepEqual(response.getBody(), { error: "You have already applied for this opportunity." });
});

test("admin applicant list validates paging and returns opportunity applicants", async () => {
  const applicantPage = {
    items: [{
      applicationUserId: "42",
      firstName: "Sam",
      lastName: "Member",
      email: "sam@example.org",
      mobileNumber: null,
      organizationName: null,
      appliedAt: new Date("2026-11-10T12:00:00.000Z"),
      status: "APPLIED",
    }],
    total: 1,
    page: 1,
    pageSize: 25,
    totalPages: 1,
  };
  const repository = {
    getAdminById: async () => ({ id: "opp-1" }),
    listApplicants: async () => applicantPage,
  } as unknown as JobsRepositoryPort;
  const controller = new JobsController(new JobsService(repository));
  const response = createResponse();

  await controller.adminApplicants(
    { params: { id: "opp-1" }, query: { page: "1", pageSize: "25" } } as unknown as Request,
    response.response,
    (error) => { throw error; },
  );

  assert.equal(response.getStatus(), 200);
  assert.deepEqual(response.getBody(), applicantPage);

  const invalid = createResponse();
  await controller.adminApplicants(
    { params: { id: "opp-1" }, query: { pageSize: "101" } } as unknown as Request,
    invalid.response,
    (error) => { throw error; },
  );
  assert.equal(invalid.getStatus(), 400);
});

test("admin can change an applicant status and invalid values are rejected", async () => {
  let received: [string, string, string] | undefined;
  const repository = {
    updateApplicantStatus: async (opportunityId: string, userId: string, status: string) => {
      received = [opportunityId, userId, status];
      return true;
    },
  } as unknown as JobsRepositoryPort;
  const controller = new JobsController(new JobsService(repository));
  const response = createResponse();

  await controller.updateApplicantStatus(
    {
      params: { id: "opp-1", applicationUserId: "42" },
      body: { status: "SHORTLISTED" },
    } as unknown as Request,
    response.response,
    (error) => { throw error; },
  );

  assert.deepEqual(received, ["opp-1", "42", "SHORTLISTED"]);
  assert.equal(response.getStatus(), 200);
  assert.deepEqual(response.getBody(), {
    opportunityId: "opp-1",
    applicationUserId: "42",
    status: "SHORTLISTED",
  });

  const invalid = createResponse();
  await controller.updateApplicantStatus(
    {
      params: { id: "opp-1", applicationUserId: "42" },
      body: { status: "HIRED" },
    } as unknown as Request,
    invalid.response,
    (error) => { throw error; },
  );
  assert.equal(invalid.getStatus(), 400);
});
