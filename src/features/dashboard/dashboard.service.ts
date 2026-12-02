import type { DashboardRepository } from "./dashboard.repository";
import type { Profile } from "../community/community.model";

export class DashboardService {
  constructor(private readonly repository: DashboardRepository) {}

  async getDashboard(userId: string, isExternalMember: boolean, initialProfile: Profile) {
    const snapshot = await this.repository.getSnapshot(userId, initialProfile);
    return {
      profile: snapshot.profile,
      recentJobs: isExternalMember ? [] : snapshot.recentJobs,
      upcomingEvents: isExternalMember ? [] : snapshot.upcomingEvents,
      stats: {
        directoryMembers: isExternalMember ? 0 : snapshot.directoryCount,
        upcomingEvents: isExternalMember ? 0 : snapshot.eventCount,
        openOpportunities: isExternalMember ? 0 : snapshot.jobCount,
      },
    };
  }
}
