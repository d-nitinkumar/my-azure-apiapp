import { Router } from "express";
import { requireRolePermission } from "../middleware/auth";
import type { DashboardController } from "../features/dashboard/dashboard.controller";

export function createDashboardRouter(controller: DashboardController) {
  const router = Router();
  router.get("/dashboard", requireRolePermission("community:social"), controller.get);
  return router;
}
