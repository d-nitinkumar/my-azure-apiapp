import type { Profile } from "../community/community.model";
import type { ProfileRecord, ProfilesDao } from "./dao/profile.dao";

export interface ProfileRepositoryPort {
  getByUserId(userId: string, initialProfile: Profile): Promise<Profile>;
  save(profile: Profile): Promise<Profile>;
}

function toProfile(record: ProfileRecord): Profile {
  return {
    id: record.id,
    name: record.name,
    role: record.role,
    location: record.location,
    bio: record.bio,
    interests: record.interests,
    graduationYear: record.graduationYear,
    avatarUrl: record.avatarUrl,
    completion: record.completion,
    ...(record.context ? { context: record.context } : {}),
  };
}

function toRecord(profile: Profile): ProfileRecord {
  return {
    id: profile.id,
    name: profile.name,
    role: profile.role,
    location: profile.location,
    bio: profile.bio,
    interests: profile.interests,
    graduationYear: profile.graduationYear,
    avatarUrl: profile.avatarUrl,
    completion: profile.completion,
    context: profile.context ?? null,
  };
}

export class ProfileRepository implements ProfileRepositoryPort {
  constructor(private readonly dao: ProfilesDao) {}

  async getByUserId(userId: string, initialProfile: Profile): Promise<Profile> {
    const existing = await this.dao.getByUserId(userId);
    if (existing) return toProfile(existing);
    return toProfile(await this.dao.createIfMissing(toRecord({ ...initialProfile, id: userId })));
  }

  async save(profile: Profile): Promise<Profile> {
    return toProfile(await this.dao.update(toRecord(profile)));
  }
}
