export type ProfileRecord = {
  id: string;
  name: string;
  role: string;
  location: string;
  bio: string;
  interests: string[];
  graduationYear: number | null;
  avatarUrl: string | null;
  completion: number;
  context: string | null;
};

export interface ProfilesDao {
  getByUserId(userId: string): Promise<ProfileRecord | null>;
  createIfMissing(profile: ProfileRecord): Promise<ProfileRecord>;
  update(profile: ProfileRecord): Promise<ProfileRecord>;
}
