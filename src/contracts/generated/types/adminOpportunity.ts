import type { Job } from "./job";

export interface AdminOpportunity extends Job {
  applicantCount: number;
}
