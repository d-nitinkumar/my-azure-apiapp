import type { Request, Response } from "express";
import {
  GetRegistrationParams,
  GetRegistrationQueryParams,
  GetRegistrationResponse,
  ListRegistrationsQueryParams,
  ListRegistrationsResponse,
} from "../../contracts";
import type { AuthConfig } from "../../config/auth";
import { readAuthConfig } from "../../config/auth";
import type { RequestAuth } from "../../middleware/auth";
import type { ReviewService } from "./review.service";

export class ReviewController {
  constructor(
    private readonly service: ReviewService,
    private readonly getConfig: () => AuthConfig = readAuthConfig,
  ) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const query = ListRegistrationsQueryParams.safeParse(req.query);
    if (!query.success) {
      res.status(400).json({ error: query.error.message });
      return;
    }
    const rows = await this.service.list(
      this.getConfig(),
      query.data.status,
      query.data.search?.trim() || undefined,
    );
    const auth = res.locals.auth as RequestAuth;
    const canManage = auth.user.applicationRole === "SUPER_ADMIN" ||
      auth.user.applicationRole === "ADMIN";
    res.json(
      ListRegistrationsResponse.parse(
        canManage
          ? rows
          : rows.map(({ localRecordMapping: _localRecordMapping, ...row }) => row),
      ),
    );
  };

  getById = async (req: Request, res: Response): Promise<void> => {
    const params = GetRegistrationParams.safeParse(req.params);
    const query = GetRegistrationQueryParams.safeParse(req.query);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    if (!query.success) {
      res.status(400).json({
        error: query.error.message,
      });
      return;
    }
    const config = this.getConfig();
    const registration = await this.service.getById(config, params.data.id);
    if (!registration) {
      res.status(404).json({ error: "Registration not found." });
      return;
    }

    const auth = res.locals.auth as RequestAuth;
    const canManage = auth.user.applicationRole === "SUPER_ADMIN" ||
      auth.user.applicationRole === "ADMIN";
    const isLocalRecordLookup = query.data.localRecordSearch !== undefined;
    if (isLocalRecordLookup && !canManage) {
      res.status(403).json({ error: "Only Admins can search local record mappings." });
      return;
    }
    const localRecordCandidates =
      canManage &&
      registration.id.startsWith("application:") &&
      registration.approvalStatus === "PENDING"
        ? await this.service.listLocalRecordCandidates(
            config,
            registration.id,
            query.data.localRecordSearch,
          )
        : [];
    if (isLocalRecordLookup) {
      res.setHeader("Cache-Control", "no-store, max-age=0");
      res.json(
        GetRegistrationResponse.parse({
          registration,
          history: [],
          localRecordCandidates,
        }),
      );
      return;
    }
    let detailRegistration = canManage
      ? registration
      : { ...registration, localRecordMapping: null };
    if (
      canManage &&
      registration.id.startsWith("application:") &&
      registration.approvalStatus === "PENDING"
    ) {
      const { externalAccountMatch: _externalAccountMatch, ...registrationWithoutLookup } =
        registration;
      detailRegistration = registration.memberMatch?.hasExternalId
        ? {
            ...registrationWithoutLookup,
            externalAccountMatch: {
              status: "LINKED",
              email: registration.email,
              externalObjectId: null,
            },
          }
        : registrationWithoutLookup;
    }
    res.json(
      GetRegistrationResponse.parse({
        registration: detailRegistration,
        history: await this.service.getHistory(config, params.data.id),
        localRecordCandidates,
      }),
    );
  };

  deleteById = async (req: Request, res: Response): Promise<void> => {
    const params = GetRegistrationParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: "Invalid registration ID." });
      return;
    }
    const result = await this.service.deleteMemberApplication(
      this.getConfig(),
      params.data.id,
    );
    if (result === "deleted") {
      res.status(204).end();
      return;
    }
    if (result === "not_found") {
      res.status(404).json({ error: "Registration not found." });
      return;
    }
    if (result === "provisioning_in_progress") {
      res.status(409).json({ error: "Wait for External ID provisioning to finish before deleting this registration." });
      return;
    }
    res.status(409).json({
      error: "The member account links are inconsistent or do not identify an External ID account. Nothing was deleted.",
    });
  };
}
