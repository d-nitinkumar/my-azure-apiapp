import type { Request, Response } from "express";
import {
  AssignInternalRoleBody,
  AssignInternalRoleParams,
  AssignInternalRoleResponse,
  ListInternalUsersResponse,
} from "../../contracts";
import type { AuthConfig } from "../../config/auth";
import { readAuthConfig } from "../../config/auth";
import type { RequestAuth } from "../../middleware/auth";
import { canAssignInternalRole } from "../../identity/roles";
import type { AdminUsersService } from "./admin-users.service";

export class AdminUsersController {
  constructor(
    private readonly service: AdminUsersService,
    private readonly getConfig: () => AuthConfig = readAuthConfig,
  ) {}

  assignRole = async (req: Request, res: Response): Promise<void> => {
    const params = AssignInternalRoleParams.safeParse(req.params);
    const body = AssignInternalRoleBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ error: "Invalid role assignment." });
      return;
    }
    const auth = res.locals.auth as RequestAuth;
    if (!canAssignInternalRole(auth.user.applicationRole, body.data.applicationRole)) {
      res.status(403).json({
        error: "Only a super administrator can assign the SUPER_ADMIN role.",
      });
      return;
    }
    const user = await this.service.assignRole(
      this.getConfig(),
      auth.user.id,
      params.data.id,
      body.data.applicationRole,
      body.data.reason?.trim() || null,
    );
    if (!user) {
      res.status(404).json({ error: "Internal account not found." });
      return;
    }
    res.json(AssignInternalRoleResponse.parse({ ...user, memberMatch: null }));
  };

  list = async (_req: Request, res: Response): Promise<void> => {
    const users = await this.service.list(this.getConfig());
    res.json(ListInternalUsersResponse.parse(users.map((user) => ({
      ...user,
      memberMatch: null,
    }))));
  };
}
