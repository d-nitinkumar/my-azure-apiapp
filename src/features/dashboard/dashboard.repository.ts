import type {
  DirectoryRepository,
} from "../community/community.repository";
import type { Profile } from "../community/community.model";
import type { ProfileRepositoryPort } from "../profile/profile.repository";
import type { EventsRepositoryPort } from "../events/repository/events.repository";
import type { JobsRepositoryPort } from "../jobs/jobs.repository";
import type { Job } from "../jobs/jobs.model";
import type { CommunityEvent } from "../community/community.model";

export type DashboardSnapshot = {
  profile: Profile;
  recentJobs: Job[];
  upcomingEvents: CommunityEvent[];
  directoryCount: number;
  eventCount: number;
  jobCount: number;
};

export class DashboardRepository {
  constructor(
    private readonly profiles: ProfileRepositoryPort,
    private readonly directory: DirectoryRepository,
    private readonly events: EventsRepositoryPort,
    private readonly jobs: JobsRepositoryPort,
  ) {}

  async getSnapshot(userId: string, initialProfile: Profile): Promise<DashboardSnapshot> {
    const [profile, jobPage, events] = await Promise.all([
      this.profiles.getByUserId(userId, initialProfile),
      this.jobs.listPublic({ page: 1, pageSize: 3, sort: "latest" }),
      this.events.list(),
    ]);
    return {
      profile,
      recentJobs: jobPage.items,
      upcomingEvents: events.slice(0, 3),
      directoryCount: this.directory.list().length,
      eventCount: events.length,
      jobCount: jobPage.total,
    };
  }
}
