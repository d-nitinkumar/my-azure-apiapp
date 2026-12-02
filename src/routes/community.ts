import { Router, type IRouter, type NextFunction, type Request, type RequestHandler, type Response } from "express";
import { type RequestAuth } from "../middleware/auth";
import { DashboardController } from "../features/dashboard/dashboard.controller";
import { DashboardRepository } from "../features/dashboard/dashboard.repository";
import { createDashboardRouter } from "./dashboard";
import { DashboardService } from "../features/dashboard/dashboard.service";
import { DirectoryController } from "../features/directory/directory.controller";
import { DirectoryRepository } from "../features/directory/directory.repository";
import { createDirectoryRouter } from "./directory";
import { DirectoryService } from "../features/directory/directory.service";
import { EventsController } from "../features/events/controller/events.controller";
import type { EventsRepositoryPort } from "../features/events/repository/events.repository";
import { EventsRepository } from "../features/events/repository/events.repository";
import { SqlServerEventsDao } from "../features/events/dao/sql-server-events.dao";
import { createEventsRouter } from "./events";
import { CreateEventService } from "../features/events/service/create-event.service";
import { GetEventService } from "../features/events/service/get-event.service";
import { ListEventsService } from "../features/events/service/list-events.service";
import { SearchEventFilterStrategy } from "../features/events/service/strategies/search-event-filter.strategy";
import { CategoryEventFilterStrategy } from "../features/events/service/strategies/category-event-filter.strategy";
import { DateRangeEventFilterStrategy } from "../features/events/service/strategies/date-range-event-filter.strategy";
import { UpdateEventService } from "../features/events/service/update-event.service";
import { DeleteEventService } from "../features/events/service/delete-event.service";
import { EventRegistrationRepository } from "../features/events/repository/event-registration.repository";
import type { EventRegistrationRepositoryPort } from "../features/events/repository/event-registration.repository";
import { SqlServerEventRegistrationsDao } from "../features/events/dao/sql-server-event-registrations.dao";
import { RegisterForEventService } from "../features/events/service/register-for-event.service";
import { JobsController } from "../features/jobs/jobs.controller";
import { JobsRepository } from "../features/jobs/jobs.repository";
import { createJobsRouter } from "./jobs";
import { JobsService } from "../features/jobs/jobs.service";
import { ProfileController } from "../features/profile/profile.controller";
import { ProfileRepository } from "../features/profile/profile.repository";
import { SqlServerProfileDao } from "../features/profile/dao/sql-server-profile.dao";
import { createProfileRouter } from "./profile";
import { ProfileService } from "../features/profile/profile.service";

type UserIdResolver = (req: Request) => string | null | undefined;

const profileRepository = new ProfileRepository(new SqlServerProfileDao());
const directoryRepository = new DirectoryRepository();
const jobsRepository = new JobsRepository();

const profileService = new ProfileService(profileRepository);
const directoryService = new DirectoryService(directoryRepository);
const jobsService = new JobsService(jobsRepository);
const profileRouter = createProfileRouter(new ProfileController(profileService));
const directoryRouter = createDirectoryRouter(new DirectoryController(directoryService));
const jobsRouter = createJobsRouter(new JobsController(jobsService));

function attachTestIdentity(resolveUserId: UserIdResolver) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const userId = resolveUserId(req);
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    res.locals.userId = userId;
    res.locals.auth = {
      sessionIdHash: "portal-test-session",
      user: {
        id: userId,
        identityProvider: "MICROSOFT_ENTRA_WORKFORCE",
        objectId: null,
        userType: "INTERNAL",
        applicationRole: "SUPER_ADMIN",
        approvalStatus: "APPROVED",
        email: "test-admin@example.invalid",
        firstName: "Portal",
        lastName: "Test",
        mobileNumber: null,
        organizationName: null,
        registrationComplete: true,
        isActive: true,
        issuer: "https://test.invalid",
        tenantId: "test",
        subjectId: userId,
      },
    } satisfies RequestAuth;
    next();
  };
}

export function createCommunityRouter(
  resolveUserId?: UserIdResolver,
  eventsRepository: EventsRepositoryPort = new EventsRepository(new SqlServerEventsDao()),
  eventRegistrationRepository: EventRegistrationRepositoryPort = new EventRegistrationRepository(
    new SqlServerEventRegistrationsDao(),
  ),
  eventRegistrationAuthGuard?: RequestHandler,
): IRouter {
  const router: IRouter = Router();
  if (resolveUserId) router.use(attachTestIdentity(resolveUserId));
  const listEventsService = new ListEventsService(eventsRepository, [
    new SearchEventFilterStrategy(),
    new CategoryEventFilterStrategy(),
    new DateRangeEventFilterStrategy(),
  ]);
  const createEventService = new CreateEventService(eventsRepository);
  const getEventService = new GetEventService(eventsRepository);
  const updateEventService = new UpdateEventService(eventsRepository);
  const deleteEventService = new DeleteEventService(eventsRepository);
  const dashboardService = new DashboardService(
    new DashboardRepository(profileRepository, directoryRepository, eventsRepository, jobsRepository),
  );
  const dashboardRouter = createDashboardRouter(new DashboardController(dashboardService));
  const eventsRouter = createEventsRouter(
    new EventsController(
      listEventsService,
      createEventService,
      getEventService,
      updateEventService,
      deleteEventService,
      new RegisterForEventService(eventRegistrationRepository),
    ),
    eventRegistrationAuthGuard,
  );
  router.use(dashboardRouter);
  router.use(profileRouter);
  router.use(directoryRouter);
  router.use(eventsRouter);
  router.use(jobsRouter);
  return router;
}

export default createCommunityRouter();
