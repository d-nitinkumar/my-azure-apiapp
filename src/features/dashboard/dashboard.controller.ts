import type { NextFunction, Request, Response } from "express";
import { GetDashboardResponse } from "../../contracts";
import type { RequestAuth } from "../../middleware/auth";
import type { DashboardService } from "./dashboard.service";
import { createInitialProfile } from "../profile/profile.service";

export class DashboardController {
  constructor(private readonly service: DashboardService) {}

  get = async (_req: Request, res: Response): Promise<void> => {
    const auth = res.locals.auth as RequestAuth;
    const result = await this.service.getDashboard(
      res.locals.userId as string,
      auth.user.userType === "EXTERNAL",
      createInitialProfile(auth.user),
    );
    res.json(GetDashboardResponse.parse(result));
  };
}
