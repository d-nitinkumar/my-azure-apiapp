import assert from "node:assert/strict";
import test from "node:test";
import type { ConnectionPool, Request as SqlRequest } from "mssql";
import type { OpportunityInput } from "../../../src/contracts";
import {
  JobsRepository,
  OpportunityAlreadyAppliedError,
} from "../../../src/features/jobs/jobs.repository";

type RecordedRequest = {
  inputs: Record<string, unknown>;
  statement?: string;
};

const publishedRow = {
  Id: "opp-1",
  Title: "Community Coordinator",
  Company: "Northstar Foundation",
  CompanyLogoUrl: null,
  Category: "Community",
  Location: "Boston, MA",
  Type: "Full-time",
  WorkMode: "REMOTE",
  Posted: "Just posted",
  PublishedAt: new Date("2026-11-01T10:00:00.000Z"),
  Summary: "Support community programming.",
  Description: "Coordinate programs with local community partners.",
  ResponsibilitiesJson: '["Coordinate partners"]',
  RequiredSkillsJson: '["Communication"]',
  Education: null,
  MinExperienceYears: null,
  MaxExperienceYears: null,
  SalaryMin: null,
  SalaryMax: null,
  SalaryCurrency: null,
  BenefitsJson: '[]',
  Vacancies: null,
  ApplicationStartDate: null,
  ApplicationDeadline: null,
  ApplicationUrl: "https://example.org/apply",
  ContactEmail: null,
  ApplicationInstructions: null,
  Status: "PUBLISHED",
  Featured: true,
  TagsJson: '["Community"]',
  Logo: "NF",
  CreatedAt: new Date("2026-11-01T10:00:00.000Z"),
  CreatedBy: "admin-1",
  UpdatedAt: new Date("2026-11-02T10:00:00.000Z"),
  UpdatedBy: "admin-1",
};

function opportunityInput(status: OpportunityInput["status"]): OpportunityInput {
  return {
    title: "Community Coordinator",
    company: "Northstar Foundation",
    companyLogoUrl: null,
    category: "Community",
    location: "Boston, MA",
    type: "Full-time",
    workMode: "REMOTE",
    summary: "Support community programming.",
    description: "Coordinate programs with local community partners.",
    responsibilities: ["Coordinate partners"],
    requiredSkills: ["Communication"],
    education: null,
    minExperienceYears: null,
    maxExperienceYears: null,
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: null,
    benefits: [],
    vacancies: null,
    applicationStartDate: null,
    applicationDeadline: null,
    applicationUrl: "https://example.org/apply",
    contactEmail: null,
    applicationInstructions: null,
    status,
    featured: true,
    tags: ["Community"],
  };
}

function makePool(resultRow = publishedRow) {
  const requests: RecordedRequest[] = [];
  const pool = {
    request() {
      const record: RecordedRequest = { inputs: {} };
      requests.push(record);
      const request = {
        input(name: string, _type: unknown, value: unknown) {
          record.inputs[name] = value;
          return this;
        },
        async query(statement: string) {
          record.statement = statement;
          if (statement.includes("AS [ApplicantCount]")) {
            return { recordset: [{ ...resultRow, ApplicantCount: 1 }], rowsAffected: [] };
          }
          return statement.includes("COUNT(1)")
            ? { recordset: [{ Total: 1 }], rowsAffected: [] }
            : { recordset: [resultRow], rowsAffected: [] };
        },
      };
      return request as unknown as SqlRequest;
    },
  } as unknown as ConnectionPool;
  return { pool, requests };
}

test("public opportunity search parameterizes filters and maps database rows", async () => {
  const { pool, requests } = makePool();
  const repository = new JobsRepository(async () => pool, () => "portal");

  const result = await repository.listPublic({
    search: "x' OR 1=1 --",
    type: "Full-time",
    location: "Boston",
    workMode: "REMOTE",
    page: 2,
    pageSize: 6,
    sort: "deadline",
  });

  assert.equal(result.total, 1);
  assert.equal(result.page, 2);
  assert.equal(result.pageSize, 6);
  assert.equal(result.items[0]?.id, "opp-1");
  assert.deepEqual(result.items[0]?.responsibilities, ["Coordinate partners"]);
  assert.deepEqual(result.items[0]?.requiredSkills, ["Communication"]);
  assert.equal(result.items[0]?.status, "PUBLISHED");
  assert.equal(result.items[0]?.publishedAt?.toISOString(), "2026-11-01T10:00:00.000Z");
  assert.equal(requests.length, 2);
  assert.equal(requests[0]?.inputs.search, "%x' OR 1=1 --%");
  assert.equal(requests[0]?.inputs.location, "%Boston%");
  assert.match(requests[0]?.statement ?? "", /\[Title\] LIKE @search/);
  assert.doesNotMatch(requests[0]?.statement ?? "", /x' OR 1=1/);
  assert.match(requests[0]?.statement ?? "", /OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY/);
});

test("public opportunity list filters multiple job types and work modes with parameterized SQL", async () => {
  const { pool, requests } = makePool();
  const repository = new JobsRepository(async () => pool, () => "portal");

  await repository.listPublic({
    types: "Full-time,Contract",
    workModes: "ON_SITE,REMOTE",
    page: 1,
    pageSize: 12,
    sort: "latest",
  });

  assert.equal(requests[0]?.inputs.jobType0, "Full-time");
  assert.equal(requests[0]?.inputs.jobType1, "Contract");
  assert.equal(requests[0]?.inputs.workMode0, "ON_SITE");
  assert.equal(requests[0]?.inputs.workMode1, "REMOTE");
  assert.match(requests[0]?.statement ?? "", /\[Type\] IN \(@jobType0, @jobType1\)/);
  assert.match(requests[0]?.statement ?? "", /\[WorkMode\] IN \(@workMode0, @workMode1\)/);
  assert.doesNotMatch(requests[0]?.statement ?? "", /Full-time|Contract|ON_SITE|REMOTE/);
});

test("new published opportunities receive a publication timestamp but drafts do not", async () => {
  const { pool, requests } = makePool();
  const repository = new JobsRepository(async () => pool, () => "portal");

  const created = await repository.create(opportunityInput("PUBLISHED"), "admin-1");

  assert.equal(created.publishedAt?.toISOString(), "2026-11-01T10:00:00.000Z");
  assert.equal(requests[0]?.inputs.status, "PUBLISHED");
  assert.match(requests[0]?.statement ?? "", /CASE WHEN @status = N'PUBLISHED' THEN SYSUTCDATETIME\(\) ELSE NULL END/);
  const { pool: draftPool, requests: draftRequests } = makePool({
    ...publishedRow,
    Status: "DRAFT",
    PublishedAt: null,
  });
  const draftRepository = new JobsRepository(async () => draftPool, () => "portal");
  const draft = await draftRepository.create(opportunityInput("DRAFT"), "admin-1");
  assert.equal(draft.status, "DRAFT");
  assert.equal(draft.publishedAt, null);
  assert.equal(draftRequests[0]?.inputs.status, "DRAFT");
});

test("editing an already published opportunity preserves its first publication time", async () => {
  const { pool, requests } = makePool();
  const repository = new JobsRepository(async () => pool, () => "portal");

  const updated = await repository.update("opp-1", opportunityInput("PUBLISHED"), "admin-1");

  assert.equal(updated?.publishedAt?.toISOString(), "2026-11-01T10:00:00.000Z");
  assert.match(requests[0]?.statement ?? "", /WHEN @status = N'PUBLISHED' AND \[PublishedAt\] IS NULL THEN SYSUTCDATETIME\(\)/);
  assert.match(requests[0]?.statement ?? "", /ELSE \[PublishedAt\]\s+END/);
});

test("admin opportunity search distinguishes expired listings from drafts", async () => {
  const { pool, requests } = makePool();
  const repository = new JobsRepository(async () => pool, () => "portal");

  await repository.listAdmin({
    status: "CLOSED",
    page: 1,
    pageSize: 20,
    sort: "latest",
  });

  assert.match(requests[0]?.statement ?? "", /\[Status\] = N'CLOSED'/);
  assert.match(requests[0]?.statement ?? "", /\[ApplicationDeadline\] < CAST\(SYSUTCDATETIME\(\) AS DATE\)/);
  assert.doesNotMatch(requests[0]?.statement ?? "", /\[Status\] = @status/);
});

test("admin opportunity rows include the applicant count", async () => {
  const requests: RecordedRequest[] = [];
  const pool = {
    request() {
      const record: RecordedRequest = { inputs: {} };
      requests.push(record);
      return {
        input(name: string, _type: unknown, value: unknown) {
          record.inputs[name] = value;
          return this;
        },
        async query(statement: string) {
          record.statement = statement;
          return statement.includes("AS [ApplicantCount]")
            ? { recordset: [{ ...publishedRow, ApplicantCount: 3 }], rowsAffected: [] }
            : { recordset: [{ Total: 1 }], rowsAffected: [] };
        },
      } as unknown as SqlRequest;
    },
  } as unknown as ConnectionPool;
  const repository = new JobsRepository(async () => pool, () => "portal");

  const result = await repository.listAdmin({ page: 1, pageSize: 20, sort: "latest" });

  assert.equal(result.items[0]?.applicantCount, 3);
  assert.match(requests[0]?.statement ?? "", /OpportunityApplications/);
  assert.match(requests[0]?.statement ?? "", /AS \[ApplicantCount\]/);
});

test("applications use the authenticated account ID and only open published opportunities", async () => {
  const requests: RecordedRequest[] = [];
  const pool = {
    request() {
      const record: RecordedRequest = { inputs: {} };
      requests.push(record);
      return {
        input(name: string, _type: unknown, value: unknown) {
          record.inputs[name] = value;
          return this;
        },
        async query(statement: string) {
          record.statement = statement;
          return { recordset: [{ AppliedAt: new Date("2026-11-10T12:00:00.000Z") }], rowsAffected: [1] };
        },
      } as unknown as SqlRequest;
    },
  } as unknown as ConnectionPool;
  const repository = new JobsRepository(async () => pool, () => "portal");

  const appliedAt = await repository.apply("opp-1", "42");

  assert.equal(appliedAt.toISOString(), "2026-11-10T12:00:00.000Z");
  assert.equal(requests[0]?.inputs.opportunityId, "opp-1");
  assert.equal(requests[0]?.inputs.applicationUserId, "42");
  assert.match(requests[0]?.statement ?? "", /Status\] = N'PUBLISHED'/);
  assert.match(requests[0]?.statement ?? "", /ApplicationStartDate/);
  assert.match(requests[0]?.statement ?? "", /ApplicationDeadline/);
});

test("admin applicant status updates target only the selected opportunity and member", async () => {
  const requestRecord: RecordedRequest = { inputs: {} };
  const pool = {
    request() {
      return {
        input(name: string, _type: unknown, value: unknown) {
          requestRecord.inputs[name] = value;
          return this;
        },
        async query(statement: string) {
          requestRecord.statement = statement;
          return { recordset: [{ ApplicationUserId: 42 }], rowsAffected: [1] };
        },
      } as unknown as SqlRequest;
    },
  } as unknown as ConnectionPool;
  const repository = new JobsRepository(async () => pool, () => "portal");

  assert.equal(await repository.updateApplicantStatus("opp-1", "42", "SHORTLISTED"), true);
  assert.equal(requestRecord.inputs.opportunityId, "opp-1");
  assert.equal(requestRecord.inputs.applicationUserId, "42");
  assert.equal(requestRecord.inputs.status, "SHORTLISTED");
  assert.match(requestRecord.statement ?? "", /UPDATE \[portal\]\.\[OpportunityApplications\]/);
  assert.match(requestRecord.statement ?? "", /WHERE \[OpportunityId\] = @opportunityId AND \[ApplicationUserId\] = @applicationUserId/);
});

test("duplicate application key violations become readable conflicts", async () => {
  const pool = {
    request() {
      return {
        input() { return this; },
        async query() { throw { number: 2627 }; },
      } as unknown as SqlRequest;
    },
  } as unknown as ConnectionPool;
  const repository = new JobsRepository(async () => pool, () => "portal");

  await assert.rejects(
    repository.apply("opp-1", "42"),
    (error: unknown) => error instanceof OpportunityAlreadyAppliedError,
  );
});

test("opportunity deletion removes its applications in a transaction without foreign keys", async () => {
  let statement = "";
  const pool = {
    request() {
      return {
        input() { return this; },
        async query(queryText: string) {
          statement = queryText;
          return { recordset: [{ DeletedCount: 1 }], rowsAffected: [1] };
        },
      } as unknown as SqlRequest;
    },
  } as unknown as ConnectionPool;
  const repository = new JobsRepository(async () => pool, () => "portal");

  assert.equal(await repository.delete("opp-1"), true);
  assert.match(statement, /BEGIN TRANSACTION/);
  assert.match(statement, /DELETE FROM \[portal\]\.\[OpportunityApplications\]/);
  assert.ok(statement.indexOf("OpportunityApplications") < statement.indexOf("[Opportunities]"));
  assert.match(statement, /ROLLBACK TRANSACTION/);
});
