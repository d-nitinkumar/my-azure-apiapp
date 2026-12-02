import { randomUUID } from "node:crypto";
import sql from "mssql";
import type {
  AdminOpportunity,
  AdminOpportunityPage,
  ListAdminOpportunitiesParams,
  ListJobsParams,
  OpportunityInput,
  OpportunityPage,
  OpportunitySummary,
} from "../../contracts";
import type {
  Job,
  JobApplicationStatus,
  OpportunityApplicant,
  OpportunityApplicantStatus,
  OpportunityApplicantsPage,
} from "./jobs.model";

export type PublicOpportunityQuery = ListJobsParams & {
  page: number;
  pageSize: number;
  sort: "latest" | "deadline" | "title";
};

export type AdminOpportunityQuery = ListAdminOpportunitiesParams & {
  page: number;
  pageSize: number;
  sort: "latest" | "deadline" | "title";
};

export interface JobsRepositoryPort {
  listPublic(query: PublicOpportunityQuery): Promise<OpportunityPage>;
  getPublicById(id: string): Promise<Job | null>;
  listAdmin(query: AdminOpportunityQuery): Promise<AdminOpportunityPage>;
  getAdminById(id: string): Promise<Job | null>;
  getSummary(): Promise<OpportunitySummary>;
  create(input: OpportunityInput, actorId: string): Promise<Job>;
  update(id: string, input: OpportunityInput, actorId: string): Promise<Job | null>;
  delete(id: string): Promise<boolean>;
  getApplicationStatus(opportunityId: string, applicationUserId: string): Promise<JobApplicationStatus>;
  apply(opportunityId: string, applicationUserId: string): Promise<Date>;
  listApplicants(opportunityId: string, page: number, pageSize: number): Promise<OpportunityApplicantsPage>;
  updateApplicantStatus(
    opportunityId: string,
    applicationUserId: string,
    status: OpportunityApplicantStatus,
  ): Promise<boolean>;
}

let poolPromise: Promise<sql.ConnectionPool> | undefined;
let poolConnectionString: string | undefined;

function getSchema(): string {
  const schema = process.env.MSSQL_SCHEMA?.trim();
  if (!schema || !/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(schema)) {
    throw new Error("MSSQL_SCHEMA must be configured with a valid SQL Server schema name.");
  }
  return schema;
}

async function getPool(): Promise<sql.ConnectionPool> {
  const connectionString = process.env.MSSQL_CONNECTION_STRING?.trim();
  if (!connectionString) {
    throw new Error("MSSQL_CONNECTION_STRING is required to manage opportunities.");
  }
  if (!poolPromise || poolConnectionString !== connectionString) {
    poolConnectionString = connectionString;
    poolPromise = new sql.ConnectionPool(connectionString).connect().catch((error) => {
      poolPromise = undefined;
      poolConnectionString = undefined;
      throw error;
    });
  }
  return poolPromise;
}

function readStringList(value: unknown, column: string): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => String(item));
  }
  if (typeof value !== "string") {
    throw new Error(`Opportunity database field ${column} is not valid JSON.`);
  }
  const parsed: unknown = JSON.parse(value);
  if (!Array.isArray(parsed) || parsed.some((item) => typeof item !== "string")) {
    throw new Error(`Opportunity database field ${column} must contain a JSON string array.`);
  }
  return parsed;
}

function readNullableDate(value: unknown): Date | null {
  if (value == null) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) {
    throw new Error("Opportunity database contains an invalid date.");
  }
  return date;
}

function readNullableNumber(value: unknown): number | null {
  if (value == null) return null;
  const number = Number(value);
  if (!Number.isFinite(number)) throw new Error("Opportunity database contains an invalid number.");
  return number;
}

function mapOpportunity(row: Record<string, unknown>): Job {
  const applicationDeadline = readNullableDate(row.ApplicationDeadline);
  const storedStatus = String(row.Status);
  if (!["DRAFT", "PUBLISHED", "CLOSED"].includes(storedStatus)) {
    throw new Error("Opportunity database contains an unsupported status.");
  }
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const isExpired = applicationDeadline !== null && applicationDeadline.getTime() < today.getTime();
  return {
    id: String(row.Id),
    title: String(row.Title),
    company: String(row.Company),
    companyLogoUrl: (row.CompanyLogoUrl as string | null) ?? null,
    category: (row.Category as string | null) ?? null,
    location: String(row.Location),
    type: String(row.Type),
    workMode: (row.WorkMode as Job["workMode"]) ?? null,
    posted: String(row.Posted),
    publishedAt: readNullableDate(row.PublishedAt),
    summary: (row.Summary as string | null) ?? null,
    description: String(row.Description),
    responsibilities: readStringList(row.ResponsibilitiesJson, "ResponsibilitiesJson"),
    requiredSkills: readStringList(row.RequiredSkillsJson, "RequiredSkillsJson"),
    education: (row.Education as string | null) ?? null,
    minExperienceYears: readNullableNumber(row.MinExperienceYears),
    maxExperienceYears: readNullableNumber(row.MaxExperienceYears),
    salaryMin: readNullableNumber(row.SalaryMin),
    salaryMax: readNullableNumber(row.SalaryMax),
    salaryCurrency: (row.SalaryCurrency as string | null) ?? null,
    benefits: readStringList(row.BenefitsJson, "BenefitsJson"),
    vacancies: row.Vacancies == null ? null : Number(row.Vacancies),
    applicationStartDate: readNullableDate(row.ApplicationStartDate),
    applicationDeadline,
    applicationUrl: (row.ApplicationUrl as string | null) ?? null,
    contactEmail: (row.ContactEmail as string | null) ?? null,
    applicationInstructions: (row.ApplicationInstructions as string | null) ?? null,
    status: storedStatus === "PUBLISHED" && isExpired ? "CLOSED" : storedStatus as Job["status"],
    featured: Boolean(row.Featured),
    tags: readStringList(row.TagsJson, "TagsJson"),
    logo: String(row.Logo ?? ""),
    createdAt: readNullableDate(row.CreatedAt) ?? new Date(0),
    createdBy: (row.CreatedBy as string | null) ?? null,
    updatedAt: readNullableDate(row.UpdatedAt) ?? new Date(0),
    updatedBy: (row.UpdatedBy as string | null) ?? null,
  };
}

function getPublicSort(sort: PublicOpportunityQuery["sort"]): string {
  switch (sort) {
    case "deadline":
      return "CASE WHEN [ApplicationDeadline] IS NULL THEN 1 ELSE 0 END ASC, [ApplicationDeadline] ASC, [CreatedAt] DESC";
    case "title":
      return "[Title] ASC, [CreatedAt] DESC";
    default:
      return "[Featured] DESC, [CreatedAt] DESC";
  }
}

function getAdminSort(sort: AdminOpportunityQuery["sort"]): string {
  switch (sort) {
    case "deadline":
      return "CASE WHEN [ApplicationDeadline] IS NULL THEN 1 ELSE 0 END ASC, [ApplicationDeadline] ASC, [CreatedAt] DESC";
    case "title":
      return "[Title] ASC, [CreatedAt] DESC";
    default:
      return "[CreatedAt] DESC";
  }
}

function bindPublicFilters(request: sql.Request, query: PublicOpportunityQuery): string[] {
  const clauses = [
    "[Status] = N'PUBLISHED'",
    "([ApplicationStartDate] IS NULL OR [ApplicationStartDate] <= CAST(SYSUTCDATETIME() AS DATE))",
    "([ApplicationDeadline] IS NULL OR [ApplicationDeadline] >= CAST(SYSUTCDATETIME() AS DATE))",
  ];
  const search = query.search?.trim();
  if (search) {
    request.input("search", sql.NVarChar(500), `%${search}%`);
    clauses.push("([Title] LIKE @search OR [Company] LIKE @search OR [Description] LIKE @search OR [Summary] LIKE @search OR [Category] LIKE @search OR [Location] LIKE @search OR [Type] LIKE @search OR [TagsJson] LIKE @search OR [RequiredSkillsJson] LIKE @search)");
  }
  const types = query.types?.trim()
    ? [...new Set(query.types.split(",").map((value) => value.trim()).filter(Boolean))]
    : query.type?.trim()
      ? [query.type.trim()]
      : [];
  if (types.length) {
    const typeParameters = types.map((value, index) => {
      const parameter = `jobType${index}`;
      request.input(parameter, sql.NVarChar(500), value);
      return `@${parameter}`;
    });
    clauses.push(`[Type] IN (${typeParameters.join(", ")})`);
  }
  if (query.category?.trim()) {
    request.input("category", sql.NVarChar(120), query.category.trim());
    clauses.push("[Category] = @category");
  }
  if (query.location?.trim()) {
    request.input("location", sql.NVarChar(240), `%${query.location.trim()}%`);
    clauses.push("[Location] LIKE @location");
  }
  const workModes = query.workModes?.trim()
    ? [...new Set(query.workModes.split(",").map((value) => value.trim()).filter(Boolean))]
    : query.workMode
      ? [query.workMode]
      : [];
  if (workModes.length) {
    const workModeParameters = workModes.map((value, index) => {
      const parameter = `workMode${index}`;
      request.input(parameter, sql.NVarChar(20), value);
      return `@${parameter}`;
    });
    clauses.push(`[WorkMode] IN (${workModeParameters.join(", ")})`);
  }
  if (query.minExperienceYears !== undefined) {
    request.input("minExperienceYears", sql.Decimal(5, 2), query.minExperienceYears);
    clauses.push("([MaxExperienceYears] IS NULL OR [MaxExperienceYears] >= @minExperienceYears)");
  }
  if (query.maxExperienceYears !== undefined) {
    request.input("maxExperienceYears", sql.Decimal(5, 2), query.maxExperienceYears);
    clauses.push("([MinExperienceYears] IS NULL OR [MinExperienceYears] <= @maxExperienceYears)");
  }
  if (query.minSalary !== undefined) {
    request.input("minSalary", sql.Decimal(18, 2), query.minSalary);
    clauses.push("([SalaryMax] IS NULL OR [SalaryMax] >= @minSalary)");
  }
  if (query.maxSalary !== undefined) {
    request.input("maxSalary", sql.Decimal(18, 2), query.maxSalary);
    clauses.push("([SalaryMin] IS NULL OR [SalaryMin] <= @maxSalary)");
  }
  if (query.deadlineBefore) {
    request.input("deadlineBefore", sql.Date, query.deadlineBefore);
    clauses.push("[ApplicationDeadline] IS NOT NULL AND [ApplicationDeadline] <= @deadlineBefore");
  }
  return clauses;
}

function bindAdminFilters(request: sql.Request, query: AdminOpportunityQuery): string[] {
  const clauses: string[] = [];
  const search = query.search?.trim();
  if (search) {
    request.input("search", sql.NVarChar(500), `%${search}%`);
    clauses.push("([Title] LIKE @search OR [Company] LIKE @search OR [Location] LIKE @search OR [Category] LIKE @search)");
  }
  if (query.status === "CLOSED") {
    clauses.push("([Status] = N'CLOSED' OR ([Status] = N'PUBLISHED' AND [ApplicationDeadline] < CAST(SYSUTCDATETIME() AS DATE)))");
  } else if (query.status) {
    request.input("status", sql.NVarChar(20), query.status);
    clauses.push("[Status] = @status");
    if (query.status === "PUBLISHED") {
      clauses.push("([ApplicationDeadline] IS NULL OR [ApplicationDeadline] >= CAST(SYSUTCDATETIME() AS DATE))");
    }
  }
  return clauses;
}

function bindInput(request: sql.Request, input: OpportunityInput): void {
  request.input("title", sql.NVarChar(240), input.title.trim());
  request.input("company", sql.NVarChar(200), input.company.trim());
  request.input("companyLogoUrl", sql.NVarChar(2048), input.companyLogoUrl?.trim() || null);
  request.input("category", sql.NVarChar(120), input.category?.trim() || null);
  request.input("location", sql.NVarChar(240), input.location.trim());
  request.input("type", sql.NVarChar(100), input.type);
  request.input("workMode", sql.NVarChar(20), input.workMode ?? null);
  request.input("summary", sql.NVarChar(1000), input.summary?.trim() || null);
  request.input("description", sql.NVarChar(sql.MAX), input.description.trim());
  request.input("responsibilities", sql.NVarChar(sql.MAX), JSON.stringify(input.responsibilities ?? []));
  request.input("requiredSkills", sql.NVarChar(sql.MAX), JSON.stringify(input.requiredSkills ?? []));
  request.input("education", sql.NVarChar(500), input.education?.trim() || null);
  request.input("minExperienceYears", sql.Decimal(5, 2), input.minExperienceYears ?? null);
  request.input("maxExperienceYears", sql.Decimal(5, 2), input.maxExperienceYears ?? null);
  request.input("salaryMin", sql.Decimal(18, 2), input.salaryMin ?? null);
  request.input("salaryMax", sql.Decimal(18, 2), input.salaryMax ?? null);
  request.input("salaryCurrency", sql.NVarChar(3), input.salaryCurrency?.trim() || null);
  request.input("benefits", sql.NVarChar(sql.MAX), JSON.stringify(input.benefits ?? []));
  request.input("vacancies", sql.Int, input.vacancies ?? null);
  request.input("applicationStartDate", sql.Date, input.applicationStartDate ?? null);
  request.input("applicationDeadline", sql.Date, input.applicationDeadline ?? null);
  request.input("applicationUrl", sql.NVarChar(2048), input.applicationUrl?.trim() || null);
  request.input("contactEmail", sql.NVarChar(320), input.contactEmail?.trim() || null);
  request.input("applicationInstructions", sql.NVarChar(2000), input.applicationInstructions?.trim() || null);
  request.input("status", sql.NVarChar(20), input.status);
  request.input("featured", sql.Bit, input.featured ?? false);
  request.input("tags", sql.NVarChar(sql.MAX), JSON.stringify(input.tags ?? input.requiredSkills ?? []));
}

function logoInitials(company: string): string {
  return company.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");
}

function pageResult<T>(items: T[], total: number, page: number, pageSize: number) {
  return {
    items,
    total,
    page,
    pageSize,
    totalPages: Math.ceil(total / pageSize),
  };
}

export class JobsRepository implements JobsRepositoryPort {
  constructor(
    private readonly poolProvider: () => Promise<sql.ConnectionPool> = getPool,
    private readonly schemaProvider: () => string = getSchema,
  ) {}

  private tableName(): string {
    return `[${this.schemaProvider()}].[Opportunities]`;
  }

  private applicationsTableName(): string {
    return `[${this.schemaProvider()}].[OpportunityApplications]`;
  }

  private usersTableName(): string {
    return `[${this.schemaProvider()}].[ApplicationUsers]`;
  }

  async listPublic(query: PublicOpportunityQuery): Promise<OpportunityPage> {
    const pool = await this.poolProvider();
    const table = this.tableName();
    const offset = (query.page - 1) * query.pageSize;
    const request = pool.request();
    const where = bindPublicFilters(request, query);
    const countRequest = pool.request();
    const countWhere = bindPublicFilters(countRequest, query);
    request.input("offset", sql.Int, offset);
    request.input("pageSize", sql.Int, query.pageSize);
    const [rows, count] = await Promise.all([
      request.query(`SELECT * FROM ${table} WHERE ${where.join(" AND ")} ORDER BY ${getPublicSort(query.sort)} OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY;`),
      countRequest.query(`SELECT COUNT(1) AS [Total] FROM ${table} WHERE ${countWhere.join(" AND ")};`),
    ]);
    const total = Number(count.recordset[0]?.Total ?? 0);
    return pageResult(rows.recordset.map((row) => mapOpportunity(row as Record<string, unknown>)), total, query.page, query.pageSize);
  }

  async getPublicById(id: string): Promise<Job | null> {
    const pool = await this.poolProvider();
    const result = await pool.request()
      .input("id", sql.NVarChar(64), id)
      .query(`SELECT TOP (1) * FROM ${this.tableName()}
        WHERE [Id] = @id AND [Status] = N'PUBLISHED'
          AND ([ApplicationStartDate] IS NULL OR [ApplicationStartDate] <= CAST(SYSUTCDATETIME() AS DATE))
          AND ([ApplicationDeadline] IS NULL OR [ApplicationDeadline] >= CAST(SYSUTCDATETIME() AS DATE));`);
    return result.recordset[0] ? mapOpportunity(result.recordset[0] as Record<string, unknown>) : null;
  }

  async listAdmin(query: AdminOpportunityQuery): Promise<AdminOpportunityPage> {
    const pool = await this.poolProvider();
    const table = this.tableName();
    const offset = (query.page - 1) * query.pageSize;
    const request = pool.request();
    const where = bindAdminFilters(request, query);
    const countRequest = pool.request();
    const countWhere = bindAdminFilters(countRequest, query);
    request.input("offset", sql.Int, offset);
    request.input("pageSize", sql.Int, query.pageSize);
    const whereSql = where.length ? ` WHERE ${where.join(" AND ")}` : "";
    const countWhereSql = countWhere.length ? ` WHERE ${countWhere.join(" AND ")}` : "";
    const [rows, count] = await Promise.all([
      request.query(`SELECT opportunity.*,
        (SELECT COUNT(1) FROM ${this.applicationsTableName()} AS application
          WHERE application.[OpportunityId] = opportunity.[Id]) AS [ApplicantCount]
        FROM ${table} AS opportunity${whereSql}
        ORDER BY ${getAdminSort(query.sort)} OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY;`),
      countRequest.query(`SELECT COUNT(1) AS [Total] FROM ${table}${countWhereSql};`),
    ]);
    const total = Number(count.recordset[0]?.Total ?? 0);
    const items: AdminOpportunity[] = rows.recordset.map((row) => {
      const record = row as Record<string, unknown>;
      return {
        ...mapOpportunity(record),
        applicantCount: Number(record.ApplicantCount ?? 0),
      };
    });
    return pageResult(items, total, query.page, query.pageSize);
  }

  async getAdminById(id: string): Promise<Job | null> {
    const pool = await this.poolProvider();
    const result = await pool.request()
      .input("id", sql.NVarChar(64), id)
      .query(`SELECT TOP (1) * FROM ${this.tableName()} WHERE [Id] = @id;`);
    return result.recordset[0] ? mapOpportunity(result.recordset[0] as Record<string, unknown>) : null;
  }

  async getSummary(): Promise<OpportunitySummary> {
    const pool = await this.poolProvider();
    const result = await pool.request().query(`SELECT
      COUNT(1) AS [Total],
      SUM(CASE WHEN [Status] = N'PUBLISHED'
        AND ([ApplicationStartDate] IS NULL OR [ApplicationStartDate] <= CAST(SYSUTCDATETIME() AS DATE))
        AND ([ApplicationDeadline] IS NULL OR [ApplicationDeadline] >= CAST(SYSUTCDATETIME() AS DATE))
        THEN 1 ELSE 0 END) AS [Published],
      SUM(CASE WHEN [Status] = N'DRAFT' THEN 1 ELSE 0 END) AS [Drafts],
      SUM(CASE WHEN [Status] = N'CLOSED'
        OR ([Status] = N'PUBLISHED' AND [ApplicationDeadline] < CAST(SYSUTCDATETIME() AS DATE))
        THEN 1 ELSE 0 END) AS [ClosedOrExpired]
      FROM ${this.tableName()};`);
    const row = result.recordset[0] ?? {};
    return {
      total: Number(row.Total ?? 0),
      published: Number(row.Published ?? 0),
      drafts: Number(row.Drafts ?? 0),
      closedOrExpired: Number(row.ClosedOrExpired ?? 0),
    };
  }

  async create(input: OpportunityInput, actorId: string): Promise<Job> {
    const id = randomUUID();
    const pool = await this.poolProvider();
    const request = pool.request();
    bindInput(request, input);
    request.input("id", sql.NVarChar(64), id);
    request.input("posted", sql.NVarChar(80), "Just posted");
    request.input("logo", sql.NVarChar(40), logoInitials(input.company));
    request.input("actorId", sql.NVarChar(128), actorId);
    const result = await request.query(`INSERT INTO ${this.tableName()} (
      [Id], [Title], [Company], [Location], [Type], [Posted], [Description], [TagsJson], [Logo],
      [ApplicationUrl], [Status], [CompanyLogoUrl], [Category], [WorkMode], [Summary], [Vacancies],
      [ResponsibilitiesJson], [RequiredSkillsJson], [Education], [MinExperienceYears], [MaxExperienceYears],
      [SalaryMin], [SalaryMax], [SalaryCurrency], [BenefitsJson], [ApplicationStartDate],
      [ApplicationDeadline], [ContactEmail], [ApplicationInstructions], [Featured], [CreatedBy],
      [UpdatedBy], [PublishedAt]
    )
    OUTPUT INSERTED.*
    VALUES (
      @id, @title, @company, @location, @type, @posted, @description, @tags, @logo,
      @applicationUrl, @status, @companyLogoUrl, @category, @workMode, @summary, @vacancies,
      @responsibilities, @requiredSkills, @education, @minExperienceYears, @maxExperienceYears,
      @salaryMin, @salaryMax, @salaryCurrency, @benefits, @applicationStartDate,
      @applicationDeadline, @contactEmail, @applicationInstructions, @featured, @actorId,
      @actorId, CASE WHEN @status = N'PUBLISHED' THEN SYSUTCDATETIME() ELSE NULL END
    );`);
    if (!result.recordset[0]) throw new Error("The opportunity could not be created.");
    return mapOpportunity(result.recordset[0] as Record<string, unknown>);
  }

  async getApplicationStatus(
    opportunityId: string,
    applicationUserId: string,
  ): Promise<JobApplicationStatus> {
    const pool = await this.poolProvider();
    const result = await pool.request()
      .input("opportunityId", sql.NVarChar(64), opportunityId)
      .input("applicationUserId", sql.BigInt, applicationUserId)
      .query(`SELECT TOP (1) [AppliedAt] FROM ${this.applicationsTableName()}
        WHERE [OpportunityId] = @opportunityId AND [ApplicationUserId] = @applicationUserId;`);
    const appliedAt = result.recordset[0]?.AppliedAt;
    return {
      opportunityId,
      applied: appliedAt != null,
      appliedAt: appliedAt == null ? null : readNullableDate(appliedAt),
    };
  }

  async apply(opportunityId: string, applicationUserId: string): Promise<Date> {
    const pool = await this.poolProvider();
    try {
      const result = await pool.request()
        .input("opportunityId", sql.NVarChar(64), opportunityId)
        .input("applicationUserId", sql.BigInt, applicationUserId)
        .query(`INSERT INTO ${this.applicationsTableName()} (
          [OpportunityId], [ApplicationUserId], [AppliedAt]
        )
        OUTPUT INSERTED.[AppliedAt]
        SELECT opportunity.[Id], @applicationUserId, SYSUTCDATETIME()
        FROM ${this.tableName()} AS opportunity
        WHERE opportunity.[Id] = @opportunityId
          AND opportunity.[Status] = N'PUBLISHED'
          AND (opportunity.[ApplicationStartDate] IS NULL OR opportunity.[ApplicationStartDate] <= CAST(SYSUTCDATETIME() AS DATE))
          AND (opportunity.[ApplicationDeadline] IS NULL OR opportunity.[ApplicationDeadline] >= CAST(SYSUTCDATETIME() AS DATE));`);
      const appliedAt = result.recordset[0]?.AppliedAt;
      if (appliedAt == null) throw new OpportunityNotOpenError();
      const date = readNullableDate(appliedAt);
      if (!date) throw new Error("The application timestamp returned by SQL Server is invalid.");
      return date;
    } catch (error) {
      if (isUniqueConstraintViolation(error)) throw new OpportunityAlreadyAppliedError();
      throw error;
    }
  }

  async listApplicants(
    opportunityId: string,
    page: number,
    pageSize: number,
  ): Promise<OpportunityApplicantsPage> {
    const pool = await this.poolProvider();
    const offset = (page - 1) * pageSize;
    const [rows, count] = await Promise.all([
      pool.request()
        .input("opportunityId", sql.NVarChar(64), opportunityId)
        .input("offset", sql.Int, offset)
        .input("pageSize", sql.Int, pageSize)
        .query(`SELECT application.[ApplicationUserId], application.[AppliedAt], application.[Status],
          applicant.[FirstName], applicant.[LastName], applicant.[Email],
          applicant.[MobileNumber], applicant.[OrganizationName]
          FROM ${this.applicationsTableName()} AS application
          LEFT JOIN ${this.usersTableName()} AS applicant
            ON applicant.[Id] = application.[ApplicationUserId]
          WHERE application.[OpportunityId] = @opportunityId
          ORDER BY application.[AppliedAt] DESC
          OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY;`),
      pool.request()
        .input("opportunityId", sql.NVarChar(64), opportunityId)
        .query(`SELECT COUNT(1) AS [Total] FROM ${this.applicationsTableName()}
          WHERE [OpportunityId] = @opportunityId;`),
    ]);
    const total = Number(count.recordset[0]?.Total ?? 0);
    const items: OpportunityApplicant[] = rows.recordset.map((row) => {
      const record = row as Record<string, unknown>;
      const appliedAt = readNullableDate(record.AppliedAt);
      if (!appliedAt) throw new Error("An applicant record returned by SQL Server has an invalid application timestamp.");
      return {
        applicationUserId: String(record.ApplicationUserId),
        firstName: (record.FirstName as string | null) ?? null,
        lastName: (record.LastName as string | null) ?? null,
        email: (record.Email as string | null) ?? null,
        mobileNumber: (record.MobileNumber as string | null) ?? null,
        organizationName: (record.OrganizationName as string | null) ?? null,
        appliedAt,
        status: record.Status as OpportunityApplicantStatus,
      };
    });
    return pageResult(items, total, page, pageSize);
  }

  async updateApplicantStatus(
    opportunityId: string,
    applicationUserId: string,
    status: OpportunityApplicantStatus,
  ): Promise<boolean> {
    const result = await (await this.poolProvider()).request()
      .input("opportunityId", sql.NVarChar(64), opportunityId)
      .input("applicationUserId", sql.BigInt, applicationUserId)
      .input("status", sql.NVarChar(20), status)
      .query(`UPDATE ${this.applicationsTableName()}
        SET [Status] = @status
        OUTPUT INSERTED.[ApplicationUserId]
        WHERE [OpportunityId] = @opportunityId AND [ApplicationUserId] = @applicationUserId;`);
    return result.recordset.length > 0;
  }

  async update(id: string, input: OpportunityInput, actorId: string): Promise<Job | null> {
    const pool = await this.poolProvider();
    const request = pool.request();
    bindInput(request, input);
    request.input("id", sql.NVarChar(64), id);
    request.input("actorId", sql.NVarChar(128), actorId);
    request.input("logo", sql.NVarChar(40), logoInitials(input.company));
    const result = await request.query(`UPDATE ${this.tableName()} SET
      [Title] = @title,
      [Company] = @company,
      [CompanyLogoUrl] = @companyLogoUrl,
      [Category] = @category,
      [Location] = @location,
      [Type] = @type,
      [WorkMode] = @workMode,
      [Summary] = @summary,
      [Description] = @description,
      [ResponsibilitiesJson] = @responsibilities,
      [RequiredSkillsJson] = @requiredSkills,
      [Education] = @education,
      [MinExperienceYears] = @minExperienceYears,
      [MaxExperienceYears] = @maxExperienceYears,
      [SalaryMin] = @salaryMin,
      [SalaryMax] = @salaryMax,
      [SalaryCurrency] = @salaryCurrency,
      [BenefitsJson] = @benefits,
      [Vacancies] = @vacancies,
      [ApplicationStartDate] = @applicationStartDate,
      [ApplicationDeadline] = @applicationDeadline,
      [ApplicationUrl] = @applicationUrl,
      [ContactEmail] = @contactEmail,
      [ApplicationInstructions] = @applicationInstructions,
      [Status] = @status,
      [Featured] = @featured,
      [TagsJson] = @tags,
      [Logo] = @logo,
      [UpdatedAt] = SYSUTCDATETIME(),
      [UpdatedBy] = @actorId,
      [PublishedAt] = CASE
        WHEN @status = N'PUBLISHED' AND [PublishedAt] IS NULL THEN SYSUTCDATETIME()
        ELSE [PublishedAt]
      END
      OUTPUT INSERTED.*
      WHERE [Id] = @id;`);
    if (!result.recordset[0]) return null;
    return mapOpportunity(result.recordset[0] as Record<string, unknown>);
  }

  async delete(id: string): Promise<boolean> {
    const pool = await this.poolProvider();
    const result = await pool.request()
      .input("id", sql.NVarChar(64), id)
      .query(`SET XACT_ABORT ON;
        BEGIN TRY
          BEGIN TRANSACTION;
          DELETE FROM ${this.applicationsTableName()} WHERE [OpportunityId] = @id;
          DELETE FROM ${this.tableName()} WHERE [Id] = @id;
          DECLARE @deletedCount INT = @@ROWCOUNT;
          COMMIT TRANSACTION;
          SELECT @deletedCount AS [DeletedCount];
        END TRY
        BEGIN CATCH
          IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
          THROW;
        END CATCH;`);
    return Number(result.recordset[0]?.DeletedCount ?? 0) > 0;
  }
}

export class OpportunityNotOpenError extends Error {
  constructor() {
    super("This opportunity is not currently accepting applications.");
    this.name = "OpportunityNotOpenError";
  }
}

export class OpportunityAlreadyAppliedError extends Error {
  constructor() {
    super("You have already applied for this opportunity.");
    this.name = "OpportunityAlreadyAppliedError";
  }
}

function isUniqueConstraintViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const databaseError = error as { number?: unknown; originalError?: { info?: { number?: unknown } } };
  const number = Number(databaseError.number ?? databaseError.originalError?.info?.number);
  return number === 2601 || number === 2627;
}
