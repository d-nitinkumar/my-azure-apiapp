import { Router } from "express";
import { requireRolePermission } from "../middleware/auth";
import type { DirectoryController } from "../features/directory/directory.controller";

export function createDirectoryRouter(controller: DirectoryController) {
  const router = Router();
  router.get("/directory", requireRolePermission("members:lookup"), controller.list);
  return router;
}
