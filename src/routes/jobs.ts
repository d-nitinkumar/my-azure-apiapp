import { Router } from "express";
import { requireApprovedCustomer, requireRolePermission } from "../middleware/auth";
import type { JobsController } from "../features/jobs/jobs.controller";

export function createJobsRouter(controller: JobsController) {
  const router = Router();
  router.get("/jobs", requireRolePermission("opportunities:read"), controller.list);
  router.get("/jobs/:id", requireRolePermission("opportunities:read"), controller.get);
  router.get(
    "/jobs/:id/application",
    requireApprovedCustomer,
    requireRolePermission("opportunities:read"),
    controller.applicationStatus,
  );
  router.post(
    "/jobs/:id/applications",
    requireApprovedCustomer,
    requireRolePermission("opportunities:read"),
    controller.apply,
  );
  router.get(
    "/admin/opportunities/summary",
    requireRolePermission("opportunities:manage"),
    controller.adminSummary,
  );
  router.get(
    "/admin/opportunities",
    requireRolePermission("opportunities:manage"),
    controller.adminList,
  );
  router.post(
    "/admin/opportunities",
    requireRolePermission("opportunities:manage"),
    controller.create,
  );
  router.get(
    "/admin/opportunities/:id",
    requireRolePermission("opportunities:manage"),
    controller.adminGet,
  );
  router.get(
    "/admin/opportunities/:id/applicants",
    requireRolePermission("opportunities:manage"),
    controller.adminApplicants,
  );
  router.patch(
    "/admin/opportunities/:id/applicants/:applicationUserId",
    requireRolePermission("opportunities:manage"),
    controller.updateApplicantStatus,
  );
  router.patch(
    "/admin/opportunities/:id",
    requireRolePermission("opportunities:manage"),
    controller.update,
  );
  router.delete(
    "/admin/opportunities/:id",
    requireRolePermission("opportunities:delete"),
    controller.delete,
  );
  return router;
}
