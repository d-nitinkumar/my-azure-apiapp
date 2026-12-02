import { Router, type RequestHandler } from "express";
import { requireApprovedCustomer, requireRolePermission } from "../middleware/auth";
import type { EventsController } from "../features/events/controller/events.controller";

export function createEventsRouter(
  controller: EventsController,
  requireApprovedMember: RequestHandler = requireApprovedCustomer,
) {
  const router = Router();
  router.get("/events", requireRolePermission("events:read"), controller.list);
  router.get("/events/:id", requireRolePermission("events:read"), controller.getById);
  router.post("/events/:id/registrations", requireApprovedMember, controller.registerForEvent);
  router.post("/events", requireRolePermission("events:manage"), controller.create);
  router.patch("/events/:id", requireRolePermission("events:manage"), controller.update);
  router.delete("/events/:id", requireRolePermission("events:manage"), controller.delete);
  return router;
}
