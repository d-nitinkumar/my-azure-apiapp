import type { Request, Response } from "express";
import {
  GetProfileResponse,
  UpdateProfileBody,
  UpdateProfileResponse,
} from "../../contracts";
import type { Profile } from "../community/community.model";
import type { RequestAuth } from "../../middleware/auth";
import type { ProfileService } from "./profile.service";
import { createInitialProfile } from "./profile.service";

export class ProfileController {
  constructor(private readonly service: ProfileService) {}

  get = async (_req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as RequestAuth;
    const profile = await this.service.getProfile(
      res.locals.userId as string,
      createInitialProfile(auth.user),
    );
    res.json(GetProfileResponse.parse(profile));
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const parsed = UpdateProfileBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const auth = res.locals.auth as RequestAuth;
    const updated = await this.service.updateProfile(
      res.locals.userId as string,
      createInitialProfile(auth.user),
      parsed.data as Partial<Profile>,
    );
    res.json(UpdateProfileResponse.parse(updated));
  };
}
