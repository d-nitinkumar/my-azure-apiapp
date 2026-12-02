import { CreateAdminOpportunityBody as OpportunityInputSchema } from "../../contracts";
import type {
  ListAdminOpportunitiesParams,
  ListJobsParams,
  OpportunityInput,
} from "../../contracts";
import type {
  Job,
  JobApplicationStatus,
  OpportunityApplicantStatus,
  OpportunityApplicantsPage,
} from "./jobs.model";
import {
  JobsRepository,
  type AdminOpportunityQuery,
  type JobsRepositoryPort,
  type PublicOpportunityQuery,
} from "./jobs.repository";

export class OpportunityValidationError extends Error {
  constructor(public readonly issues: string[]) {
    super(issues.join(" "));
    this.name = "OpportunityValidationError";
  }
}

function validateBusinessRules(input: OpportunityInput): OpportunityInput {
  const parsed = OpportunityInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new OpportunityValidationError(parsed.error.issues.map((issue) => issue.message));
  }

  const data = parsed.data;
  const issues: string[] = [];
  if (!data.workMode) issues.push("Choose a work mode.");
  if (data.minExperienceYears != null && data.maxExperienceYears != null && data.minExperienceYears > data.maxExperienceYears) {
    issues.push("Maximum experience must be greater than or equal to minimum experience.");
  }
  if (data.salaryMin != null && data.salaryMax != null && data.salaryMin > data.salaryMax) {
    issues.push("Maximum salary must be greater than or equal to minimum salary.");
  }
  if ((data.salaryMin != null || data.salaryMax != null) && !data.salaryCurrency) {
    issues.push("Choose a currency when providing a salary range.");
  }
  if (data.applicationStartDate && data.applicationDeadline && data.applicationStartDate > data.applicationDeadline) {
    issues.push("The application deadline must be on or after the opening date.");
  }
  if (data.status === "PUBLISHED" && data.applicationDeadline) {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    if (data.applicationDeadline < today) {
      issues.push("A published opportunity cannot have a deadline in the past.");
    }
  }
  if (issues.length) throw new OpportunityValidationError(issues);
  return {
    ...data,
    responsibilities: data.responsibilities ?? [],
    requiredSkills: data.requiredSkills ?? [],
    benefits: data.benefits ?? [],
    featured: data.featured ?? false,
    tags: data.tags ?? data.requiredSkills ?? [],
  };
}

export class JobsService {
  constructor(private readonly repository: JobsRepositoryPort = new JobsRepository()) {}

  listPublic(query: ListJobsParams) {
    const normalized: PublicOpportunityQuery = {
      ...query,
      page: query.page ?? 1,
      pageSize: query.pageSize ?? 12,
      sort: query.sort ?? "latest",
    };
    return this.repository.listPublic(normalized);
  }

  getPublicById(id: string) {
    return this.repository.getPublicById(id);
  }

  listAdmin(query: ListAdminOpportunitiesParams) {
    const normalized: AdminOpportunityQuery = {
      ...query,
      page: query.page ?? 1,
      pageSize: query.pageSize ?? 20,
      sort: query.sort ?? "latest",
    };
    return this.repository.listAdmin(normalized);
  }

  getAdminById(id: string) {
    return this.repository.getAdminById(id);
  }

  getSummary() {
    return this.repository.getSummary();
  }

  async create(input: OpportunityInput, actorId: string): Promise<Job> {
    return this.repository.create(validateBusinessRules(input), actorId);
  }

  async update(id: string, input: OpportunityInput, actorId: string): Promise<Job | null> {
    return this.repository.update(id, validateBusinessRules(input), actorId);
  }

  getApplicationStatus(opportunityId: string, applicationUserId: string): Promise<JobApplicationStatus> {
    return this.repository.getApplicationStatus(opportunityId, applicationUserId);
  }

  apply(opportunityId: string, applicationUserId: string): Promise<Date> {
    return this.repository.apply(opportunityId, applicationUserId);
  }

  async listApplicants(
    opportunityId: string,
    page = 1,
    pageSize = 25,
  ): Promise<OpportunityApplicantsPage | null> {
    if (!(await this.repository.getAdminById(opportunityId))) return null;
    return this.repository.listApplicants(opportunityId, page, pageSize);
  }

  updateApplicantStatus(
    opportunityId: string,
    applicationUserId: string,
    status: OpportunityApplicantStatus,
  ): Promise<boolean> {
    return this.repository.updateApplicantStatus(opportunityId, applicationUserId, status);
  }

  delete(id: string) {
    return this.repository.delete(id);
  }
}
