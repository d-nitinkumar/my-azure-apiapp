import type {
  Job as ContractJob,
  OpportunityInput as ContractOpportunityInput,
} from "../../contracts";

export type Job = ContractJob;
export type OpportunityInput = ContractOpportunityInput;
export type OpportunityStatus = Job["status"];
export type OpportunityWorkMode = Exclude<Job["workMode"], null>;

export type AdminOpportunity = Job & {
  applicantCount: number;
};

export type OpportunityApplicant = {
  applicationUserId: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  mobileNumber: string | null;
  organizationName: string | null;
  appliedAt: Date;
  status: OpportunityApplicantStatus;
};

export type OpportunityApplicantStatus = "APPLIED" | "REVIEWING" | "SHORTLISTED" | "REJECTED";

export type OpportunityApplicantsPage = {
  items: OpportunityApplicant[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type JobApplicationStatus = {
  opportunityId: string;
  applied: boolean;
  appliedAt: Date | null;
};
