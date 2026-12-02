import type { NextFunction, Request, Response } from "express";
import {
  CreateAdminOpportunityBody,
  CreateAdminOpportunityResponse,
  DeleteAdminOpportunityParams,
  GetAdminOpportunityParams,
  GetAdminOpportunityResponse,
  GetAdminOpportunitySummaryResponse,
  GetJobParams,
  GetJobResponse,
  ListAdminOpportunitiesQueryParams,
  ListAdminOpportunitiesResponse,
  ListJobsQueryParams,
  ListJobsResponse,
  UpdateAdminOpportunityBody,
  UpdateAdminOpportunityParams,
  UpdateAdminOpportunityResponse,
} from "../../contracts";
import type { OpportunityApplicantStatus } from "./jobs.model";
import type { JobsService } from "./jobs.service";
import { OpportunityValidationError } from "./jobs.service";
import {
  OpportunityAlreadyAppliedError,
  OpportunityNotOpenError,
} from "./jobs.repository";

type AuthRequest = Request & {
  user?: {
    id?: string;
  };
};

function requestActorId(req: Request, res: Response): string {
  const userId = res.locals.userId ?? (req as AuthRequest).user?.id;
  if (typeof userId !== "string" || !userId) {
    throw new Error("The authenticated user ID is unavailable.");
  }
  return userId;
}

function sendInvalid(res: Response, issues: string[]): void {
  res.status(400).json({ error: issues.join(" "), details: issues });
}

const applicantStatuses: readonly OpportunityApplicantStatus[] = [
  "APPLIED",
  "REVIEWING",
  "SHORTLISTED",
  "REJECTED",
];
const maxSqlBigInt = 9_223_372_036_854_775_807n;

function isApplicationUserId(value: unknown): value is string {
  if (typeof value !== "string" || !/^[1-9]\d{0,18}$/.test(value)) return false;
  return BigInt(value) <= maxSqlBigInt;
}

export class JobsController {
  constructor(private readonly service: JobsService) {}

  list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const parsed = ListJobsQueryParams.safeParse(req.query);
    if (!parsed.success) {
      sendInvalid(res, parsed.error.issues.map((issue) => issue.message));
      return;
    }
    try {
      res.json(ListJobsResponse.parse(await this.service.listPublic(parsed.data)));
    } catch (error) {
      next(error);
    }
  };

  get = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const parsed = GetJobParams.safeParse(req.params);
    if (!parsed.success) {
      sendInvalid(res, parsed.error.issues.map((issue) => issue.message));
      return;
    }
    try {
      const job = await this.service.getPublicById(parsed.data.id);
      if (!job) {
        res.status(404).json({ error: "Published opportunity not found." });
        return;
      }
      res.json(GetJobResponse.parse(job));
    } catch (error) {
      next(error);
    }
  };

  adminList = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const parsed = ListAdminOpportunitiesQueryParams.safeParse(req.query);
    if (!parsed.success) {
      sendInvalid(res, parsed.error.issues.map((issue) => issue.message));
      return;
    }
    try {
      res.json(ListAdminOpportunitiesResponse.parse(await this.service.listAdmin(parsed.data)));
    } catch (error) {
      next(error);
    }
  };

  adminSummary = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.json(GetAdminOpportunitySummaryResponse.parse(await this.service.getSummary()));
    } catch (error) {
      next(error);
    }
  };

  adminGet = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const parsed = GetAdminOpportunityParams.safeParse(req.params);
    if (!parsed.success) {
      sendInvalid(res, parsed.error.issues.map((issue) => issue.message));
      return;
    }
    try {
      const job = await this.service.getAdminById(parsed.data.id);
      if (!job) {
        res.status(404).json({ error: "Opportunity not found." });
        return;
      }
      res.json(GetAdminOpportunityResponse.parse(job));
    } catch (error) {
      next(error);
    }
  };

  applicationStatus = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const id = req.params.id;
    if (typeof id !== "string" || id.length === 0 || id.length > 64) {
      sendInvalid(res, ["A valid opportunity ID is required."]);
      return;
    }
    try {
      res.json(await this.service.getApplicationStatus(id, requestActorId(req, res)));
    } catch (error) {
      next(error);
    }
  };

  apply = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const id = req.params.id;
    if (typeof id !== "string" || id.length === 0 || id.length > 64) {
      sendInvalid(res, ["A valid opportunity ID is required."]);
      return;
    }
    try {
      const appliedAt = await this.service.apply(id, requestActorId(req, res));
      res.status(201).json({ opportunityId: id, status: "APPLIED", appliedAt });
    } catch (error) {
      if (error instanceof OpportunityAlreadyAppliedError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (error instanceof OpportunityNotOpenError) {
        res.status(409).json({ error: error.message });
        return;
      }
      next(error);
    }
  };

  adminApplicants = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const id = req.params.id;
    const page = req.query.page === undefined ? 1 : Number(req.query.page);
    const pageSize = req.query.pageSize === undefined ? 25 : Number(req.query.pageSize);
    if (typeof id !== "string" || id.length === 0 || id.length > 64) {
      sendInvalid(res, ["A valid opportunity ID is required."]);
      return;
    }
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
      sendInvalid(res, ["Page must be at least 1 and page size must be between 1 and 100."]);
      return;
    }
    try {
      const applicants = await this.service.listApplicants(id, page, pageSize);
      if (!applicants) {
        res.status(404).json({ error: "Opportunity not found." });
        return;
      }
      res.json(applicants);
    } catch (error) {
      next(error);
    }
  };

  updateApplicantStatus = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const opportunityId = req.params.id;
    const applicationUserId = req.params.applicationUserId;
    const status: unknown = req.body?.status;
    if (typeof opportunityId !== "string" || opportunityId.length === 0 || opportunityId.length > 64) {
      sendInvalid(res, ["A valid opportunity ID is required."]);
      return;
    }
    if (!isApplicationUserId(applicationUserId)) {
      sendInvalid(res, ["A valid applicant ID is required."]);
      return;
    }
    if (typeof status !== "string" || !applicantStatuses.includes(status as OpportunityApplicantStatus)) {
      sendInvalid(res, ["Choose Applied, Reviewing, Shortlisted, or Rejected."]);
      return;
    }
    try {
      const updated = await this.service.updateApplicantStatus(
        opportunityId,
        applicationUserId,
        status as OpportunityApplicantStatus,
      );
      if (!updated) {
        res.status(404).json({ error: "Applicant not found for this opportunity." });
        return;
      }
      res.json({ opportunityId, applicationUserId, status });
    } catch (error) {
      next(error);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const parsed = CreateAdminOpportunityBody.safeParse(req.body);
    if (!parsed.success) {
      sendInvalid(res, parsed.error.issues.map((issue) => issue.message));
      return;
    }
    try {
      const created = await this.service.create(parsed.data, requestActorId(req, res));
      res.status(201).json(CreateAdminOpportunityResponse.parse(created));
    } catch (error) {
      if (error instanceof OpportunityValidationError) {
        sendInvalid(res, error.issues);
        return;
      }
      next(error);
    }
  };

  update = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const params = UpdateAdminOpportunityParams.safeParse(req.params);
    const body = UpdateAdminOpportunityBody.safeParse(req.body);
    if (!params.success || !body.success) {
      const issues = [
        ...(!params.success ? params.error.issues.map((issue) => issue.message) : []),
        ...(!body.success ? body.error.issues.map((issue) => issue.message) : []),
      ];
      sendInvalid(res, issues);
      return;
    }
    try {
      const updated = await this.service.update(params.data.id, body.data, requestActorId(req, res));
      if (!updated) {
        res.status(404).json({ error: "Opportunity not found." });
        return;
      }
      res.json(UpdateAdminOpportunityResponse.parse(updated));
    } catch (error) {
      if (error instanceof OpportunityValidationError) {
        sendInvalid(res, error.issues);
        return;
      }
      next(error);
    }
  };

  delete = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const parsed = DeleteAdminOpportunityParams.safeParse(req.params);
    if (!parsed.success) {
      sendInvalid(res, parsed.error.issues.map((issue) => issue.message));
      return;
    }
    try {
      if (!(await this.service.delete(parsed.data.id))) {
        res.status(404).json({ error: "Opportunity not found." });
        return;
      }
      res.status(204).end();
    } catch (error) {
      next(error);
    }
  };
}
