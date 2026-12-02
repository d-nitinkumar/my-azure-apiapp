import assert from "node:assert/strict";
import test from "node:test";
import type { ListAdminOpportunitiesParams, ListJobsParams, OpportunityInput } from "../../../src/contracts";
import type { Job } from "../../../src/features/jobs/jobs.model";
import {
  JobsService,
  OpportunityValidationError,
} from "../../../src/features/jobs/jobs.service";
import type { JobsRepositoryPort } from "../../../src/features/jobs/jobs.repository";

const validInput: OpportunityInput = {
  title: "Community program coordinator",
  company: "Northstar Foundation",
  location: "Chicago, IL",
  type: "Full-time",
  workMode: "HYBRID",
  description: "Coordinate programs with community partners and help participants find useful resources.",
  status: "PUBLISHED",
  applicationUrl: "https://example.org/careers/community-coordinator",
};

function makeRepository(overrides: Partial<JobsRepositoryPort> = {}) {
  return {
    listPublic: async () => ({ items: [], total: 0, page: 1, pageSize: 12, totalPages: 0 }),
    getPublicById: async () => null,
    listAdmin: async () => ({ items: [], total: 0, page: 1, pageSize: 20, totalPages: 0 }),
    getAdminById: async () => null,
    getSummary: async () => ({ total: 0, published: 0, drafts: 0, closedOrExpired: 0 }),
    create: async () => ({} as Job),
    update: async () => null,
    delete: async () => true,
    ...overrides,
  } as JobsRepositoryPort;
}

test("public and admin opportunity lists receive safe default pagination and sorting", async () => {
  let publicQuery: ListJobsParams | undefined;
  let adminQuery: ListAdminOpportunitiesParams | undefined;
  const service = new JobsService(makeRepository({
    listPublic: async (query) => {
      publicQuery = query;
      return { items: [], total: 0, page: query.page, pageSize: query.pageSize, totalPages: 0 };
    },
    listAdmin: async (query) => {
      adminQuery = query;
      return { items: [], total: 0, page: query.page, pageSize: query.pageSize, totalPages: 0 };
    },
  }));

  await service.listPublic({ search: "  coordinator  " });
  await service.listAdmin({ status: "DRAFT" });

  assert.deepEqual(publicQuery, {
    search: "  coordinator  ",
    page: 1,
    pageSize: 12,
    sort: "latest",
  });
  assert.deepEqual(adminQuery, {
    status: "DRAFT",
    page: 1,
    pageSize: 20,
    sort: "latest",
  });
});

test("published opportunities may omit an external application URL", async () => {
  let savedInput: OpportunityInput | undefined;
  const service = new JobsService(makeRepository({
    create: async (input) => {
      savedInput = input;
      return {} as Job;
    },
  }));

  await service.create({ ...validInput, applicationUrl: null }, "admin-1");
  assert.equal(savedInput?.status, "PUBLISHED");
  assert.equal(savedInput?.applicationUrl, null);
});

test("opportunity input rejects invalid ranges and past published deadlines", async () => {
  const service = new JobsService(makeRepository());

  await assert.rejects(
    service.create({ ...validInput, minExperienceYears: 5, maxExperienceYears: 2 }, "admin-1"),
    (error: unknown) => error instanceof OpportunityValidationError &&
      error.message.includes("Maximum experience"),
  );
  await assert.rejects(
    service.create({
      ...validInput,
      salaryMin: 150000,
      salaryMax: 80000,
      salaryCurrency: "USD",
    }, "admin-1"),
    (error: unknown) => error instanceof OpportunityValidationError &&
      error.message.includes("Maximum salary"),
  );
  await assert.rejects(
    service.create({
      ...validInput,
      applicationDeadline: new Date("2020-01-01T00:00:00.000Z"),
    }, "admin-1"),
    (error: unknown) => error instanceof OpportunityValidationError &&
      error.message.includes("deadline in the past"),
  );
});

test("draft listings may be saved without an application URL and normalize optional lists", async () => {
  let savedInput: OpportunityInput | undefined;
  let savedActor: string | undefined;
  const service = new JobsService(makeRepository({
    create: async (input, actorId) => {
      savedInput = input;
      savedActor = actorId;
      return {} as Job;
    },
  }));

  await service.create({
    ...validInput,
    status: "DRAFT",
    applicationUrl: null,
    responsibilities: undefined,
    requiredSkills: undefined,
    benefits: undefined,
    tags: undefined,
  }, "admin-2");

  assert.equal(savedActor, "admin-2");
  assert.deepEqual(savedInput?.responsibilities, []);
  assert.deepEqual(savedInput?.requiredSkills, []);
  assert.deepEqual(savedInput?.benefits, []);
  assert.deepEqual(savedInput?.tags, []);
});
