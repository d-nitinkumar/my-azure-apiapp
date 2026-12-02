import { Router } from "express";
import { requireRolePermission } from "../middleware/auth";
import type { ProfileController } from "../features/profile/profile.controller";

export function createProfileRouter(controller: ProfileController) {
  const router = Router();
  router.get("/profile", requireRolePermission("profile:self"), controller.get);
  router.patch("/profile", requireRolePermission("profile:self"), controller.update);
  return router;
}
