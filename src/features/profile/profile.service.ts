import type { Profile } from "../community/community.model";
import type { ApplicationUser } from "../../identity/store";
import type { ProfileRepositoryPort } from "./profile.repository";

export function createInitialProfile(user: Pick<
  ApplicationUser,
  "id" | "userType" | "applicationRole" | "firstName" | "lastName" | "email"
>): Profile {
  const name = [user.firstName, user.lastName].filter(Boolean).join(" ").trim();
  return {
    id: user.id,
    name: name || user.email?.split("@")[0] || "",
    role: user.userType === "INTERNAL" ? user.applicationRole ?? "Internal user" : "Member",
    location: "",
    bio: "",
    interests: [],
    graduationYear: null,
    avatarUrl: null,
    completion: 0,
    context: "JKCF community member",
  };
}

export class ProfileService {
  constructor(private readonly repository: ProfileRepositoryPort) {}

  getProfile(userId: string, initialProfile: Profile): Promise<Profile> {
    return this.repository.getByUserId(userId, initialProfile);
  }

  async updateProfile(
    userId: string,
    initialProfile: Profile,
    input: Partial<Profile>,
  ): Promise<Profile> {
    const current = await this.repository.getByUserId(userId, initialProfile);
    const profile = {
      ...current,
      ...input,
    };
    profile.completion = Math.round(
      [
        profile.name.trim(),
        profile.role.trim(),
        profile.location.trim(),
        profile.bio.trim(),
        profile.interests.length > 0,
        profile.graduationYear !== null,
      ].filter(Boolean).length / 6 * 100,
    );
    return this.repository.save(profile);
  }
}
