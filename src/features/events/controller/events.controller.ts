import type { Request, Response } from "express";
import type { ZodIssue } from "zod";
import { ListEventsResponse, ListEventsResponseItem } from "../../../contracts";
import { CreateEventBody, UpdateEventBody } from "../dto/create-event.dto";
import { ListEventsQuery } from "../dto/list-events-query.dto";
import type { CreateEventService } from "../service/create-event.service";
import type { GetEventService } from "../service/get-event.service";
import type { ListEventsService } from "../service/list-events.service";
import {
  EventScheduleValidationError,
  type UpdateEventService,
} from "../service/update-event.service";
import type { DeleteEventService } from "../service/delete-event.service";
import type { RequestAuth } from "../../../middleware/auth";
import { RegisterEventParams } from "../dto/register-event.dto";
import type { RegisterForEventService } from "../service/register-for-event.service";
import type { EventRegistrationConfirmation } from "../../../contracts";
import type { Event } from "../event.model";

function isInternalMember(res: Response): boolean {
  const auth = res.locals.auth as RequestAuth | undefined;
  return auth?.user.userType === "INTERNAL";
}

function eventResponseForMember(event: Event, internalMember: boolean): Event {
  if (internalMember) return event;
  const { attendees: _attendees, registrationCount: _registrationCount, ...memberEvent } = event;
  return memberEvent;
}

function getAuditActor(res: Response): string {
  const auth = res.locals.auth as RequestAuth | undefined;
  const actor = auth?.user.email?.trim() || res.locals.userId || auth?.user.id;
  if (typeof actor !== "string" || !actor) {
    throw new Error("The authenticated event manager could not be identified.");
  }
  return actor;
}

const createEventRequiredMessages: Record<string, string> = {
  title: "Enter an event name.",
  type: "Enter an event type.",
  date: "Choose a valid event date.",
  time: "Enter an event time.",
  location: "Enter a location.",
  description: "Enter an event description.",
};

function formatValidationIssue(issue: ZodIssue) {
  const field = issue.path[0];
  const fallback = typeof field === "string" ? createEventRequiredMessages[field] : undefined;
  const isMissingValue = issue.code === "invalid_type";
  const isInvalidCalendarDate = field === "date" && issue.message.startsWith("Date must");

  return {
    field: issue.path.join("."),
    message: fallback && (isMissingValue || isInvalidCalendarDate) ? fallback : issue.message,
  };
}

export class EventsController {
  constructor(
    private readonly listEventsService: ListEventsService,
    private readonly createEventService: CreateEventService,
    private readonly getEventService: GetEventService,
    private readonly updateEventService: UpdateEventService,
    private readonly deleteEventService: DeleteEventService,
    private readonly registerForEventService: RegisterForEventService,
  ) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const query = ListEventsQuery.safeParse(req.query);
    if (!query.success) {
      res.status(400).json({ error: query.error.message });
      return;
    }

    try {
      const events = await this.listEventsService.list({
        search: query.data.search,
        category: query.data.category,
        type: query.data.type,
        date: query.data.date,
        dateFrom: query.data.dateFrom,
        dateTo: query.data.dateTo,
      });
      const responseEvents = events.map((event) => eventResponseForMember(event, isInternalMember(res)));
      ListEventsResponse.parse(responseEvents);
      res.json(responseEvents);
    } catch (error) {
      req.log?.error({ err: error }, "Unable to list events");
      res.status(503).json({ error: "Events are temporarily unavailable." });
    }
  };

  create = async (req: Request, res: Response): Promise<void> => {
    const input = CreateEventBody.safeParse(req.body);
    if (!input.success) {
      res.status(400).json({
        error: "Please complete the required event details.",
        issues: input.error.issues.map(formatValidationIssue),
      });
      return;
    }

    try {
      const event = await this.createEventService.create(input.data, getAuditActor(res));
      ListEventsResponseItem.parse(event);
      res.status(201).json(event);
    } catch (error) {
      req.log?.error({ err: error }, "Unable to create event");
      res.status(503).json({ error: "The event could not be created right now." });
    }
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const eventId = req.params.id;
    if (typeof eventId !== "string" || !eventId.trim()) {
      res.status(400).json({ error: "A valid event ID is required." });
      return;
    }

    const input = UpdateEventBody.safeParse(req.body);
    if (!input.success) {
      res.status(400).json({
        error: "Please check the event details and try again.",
        issues: input.error.issues.map(formatValidationIssue),
      });
      return;
    }

    try {
      const event = await this.updateEventService.update(eventId, input.data, getAuditActor(res));
      if (!event) {
        res.status(404).json({ error: "Event not found." });
        return;
      }
      const responseEvent = eventResponseForMember(event, isInternalMember(res));
      ListEventsResponseItem.parse(responseEvent);
      res.json(responseEvent);
    } catch (error) {
      if (error instanceof EventScheduleValidationError) {
        res.status(400).json({
          error: "Please choose a future event date and time.",
          issues: error.issues,
        });
        return;
      }
      req.log?.error({ err: error }, "Unable to update event");
      res.status(503).json({ error: "The event could not be updated right now." });
    }
  };

  delete = async (req: Request, res: Response): Promise<void> => {
    const eventId = req.params.id;
    if (typeof eventId !== "string" || !eventId.trim()) {
      res.status(400).json({ error: "A valid event ID is required." });
      return;
    }

    try {
      const deleted = await this.deleteEventService.delete(eventId);
      if (!deleted) {
        res.status(404).json({ error: "Event not found." });
        return;
      }
      res.status(204).end();
    } catch (error) {
      req.log?.error({ err: error }, "Unable to delete event");
      res.status(503).json({ error: "The event could not be deleted right now." });
    }
  };

  getById = async (req: Request, res: Response): Promise<void> => {
    const eventId = req.params.id;
    if (typeof eventId !== "string" || !eventId.trim()) {
      res.status(400).json({ error: "A valid event ID is required." });
      return;
    }

    try {
      const event = await this.getEventService.getById(eventId);
      if (!event) {
        res.status(404).json({ error: "Event not found." });
        return;
      }
      const responseEvent = eventResponseForMember(event, isInternalMember(res));
      ListEventsResponseItem.parse(responseEvent);
      res.json(responseEvent);
    } catch (error) {
      req.log?.error({ err: error }, "Unable to load event details");
      res.status(503).json({ error: "Event details are temporarily unavailable." });
    }
  };

  registerForEvent = async (req: Request, res: Response): Promise<void> => {
    const params = RegisterEventParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: "A valid event ID is required." });
      return;
    }

    const auth = res.locals.auth as RequestAuth | undefined;
    const userId = auth?.user.id;
    if (!userId) {
      res.status(401).json({ error: "Authentication is required." });
      return;
    }

    try {
      const result = await this.registerForEventService.register(params.data.id, userId);
      if (result.status === "event_not_found") {
        res.status(404).json({ error: "Event not found." });
        return;
      }
      if (result.status === "registration_closed") {
        res.status(409).json({
          code: "REGISTRATION_CLOSED",
          error: "Registration is closed for this event.",
        });
        return;
      }
      if (result.status === "already_registered") {
        res.status(409).json({
          code: "ALREADY_REGISTERED",
          error: "You are already registered for this event.",
        });
        return;
      }

      const confirmation: EventRegistrationConfirmation = {
        eventId: params.data.id,
        status: "REGISTERED",
        message: "Your registration is confirmed.",
        registeredAt: new Date(result.registeredAt),
      };
      res.status(201).json(confirmation);
    } catch (error) {
      req.log?.error({ err: error }, "Unable to register member for event");
      res.status(503).json({ error: "Event registration is temporarily unavailable." });
    }
  };
}
