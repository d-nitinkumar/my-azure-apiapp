import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { createServer } from "node:http";
import express from "express";
import type { CommunityEvent } from "../../../src/features/community/community.model";
import type { EventsRepositoryPort } from "../../../src/features/events/repository/events.repository";
import type { CreateEventInput } from "../../../src/features/events/event.model";
import type { EventRegistrationRepositoryPort } from "../../../src/features/events/repository/event-registration.repository";
import type { EventRegistrationResult } from "../../../src/features/events/dao/event-registrations.dao";
import type { RequestAuth } from "../../../src/middleware/auth";
import type { RequestHandler } from "express";
import {
  getCurrentEventDate,
  validateEventSchedule,
} from "../../../src/features/events/event-schedule";
import { createCommunityRouter } from "../../../src/routes/community";

process.env.EVENTS_TIME_ZONE = "UTC";

function createTestEventPersistence(initialEvents: CommunityEvent[] = []): {
  eventsRepository: EventsRepositoryPort;
  eventRegistrationRepository: EventRegistrationRepositoryPort;
} {
  const events = initialEvents.map((event) => ({ ...event }));
  const registrations = new Map<string, Set<string>>();
  const eventsRepository: EventsRepositoryPort = {
    async list() {
      return events.map((event) => ({ ...event }));
    },
    async getById(id: string) {
      const event = events.find((candidate) => candidate.id === id);
      return event ? { ...event } : null;
    },
    async create(input: CreateEventInput, _actor: string) {
      const event: CommunityEvent = {
        id: randomUUID(),
        ...input,
        attendees: 0,
        registrationCount: 0,
        registrationEnabled: input.registrationEnabled ?? true,
      };
      events.push(event);
      return { ...event };
    },
    async update(id, input, _actor) {
      const index = events.findIndex((event) => event.id === id);
      if (index < 0) return null;
      events[index] = { ...events[index], ...input };
      return { ...events[index] };
    },
    async delete(id) {
      const index = events.findIndex((event) => event.id === id);
      if (index < 0) return false;
      events.splice(index, 1);
      return true;
    },
  };
  const eventRegistrationRepository: EventRegistrationRepositoryPort = {
    async register(eventId, userId): Promise<EventRegistrationResult> {
      const event = events.find((candidate) => candidate.id === eventId);
      if (!event) return { status: "event_not_found" };
      if (!event.registrationEnabled) return { status: "registration_closed" };

      const eventRegistrations = registrations.get(eventId) ?? new Set<string>();
      if (eventRegistrations.has(userId)) return { status: "already_registered" };

      eventRegistrations.add(userId);
      registrations.set(eventId, eventRegistrations);
      event.attendees += 1;
      event.registrationCount += 1;
      return {
        status: "registered",
        registeredAt: new Date().toISOString(),
        registrationCount: event.registrationCount,
        attendees: event.attendees,
      };
    },
  };
  return { eventsRepository, eventRegistrationRepository };
}

function createApprovedExternalAuth(userId: string): RequestAuth {
  return {
    sessionIdHash: "portal-test-external-session",
    user: {
      id: userId,
      identityProvider: "MICROSOFT_ENTRA_EXTERNAL",
      objectId: "external-object-1",
      userType: "EXTERNAL",
      applicationRole: null,
      approvalStatus: "APPROVED",
      email: "member@example.org",
      firstName: "Test",
      lastName: "Member",
      mobileNumber: null,
      organizationName: null,
      registrationComplete: true,
      isActive: true,
      issuer: "https://test.invalid",
      tenantId: "test",
      subjectId: userId,
    },
  };
}

const testExternalMemberGuard: RequestHandler = (_req, res, next) => {
  const auth = res.locals.auth as RequestAuth | undefined;
  if (
    auth?.user.userType !== "EXTERNAL" ||
    auth.user.approvalStatus !== "APPROVED" ||
    !auth.user.registrationComplete ||
    !auth.user.isActive
  ) {
    res.status(403).json({ error: "An approved external test member is required." });
    return;
  }
  next();
};

async function withTestServer<T>(
  run: (baseUrl: string) => Promise<T>,
  options: { externalUser?: boolean; events?: CommunityEvent[] } = {},
): Promise<T> {
  const app = express();
  const persistence = createTestEventPersistence(options.events);
  app.use(express.json());
  if (options.externalUser) {
    const auth = createApprovedExternalAuth("external-member-1");
    app.use((_req, res, next) => {
      res.locals.auth = auth;
      res.locals.userId = auth.user.id;
      next();
    });
    app.use(createCommunityRouter(
      undefined,
      persistence.eventsRepository,
      persistence.eventRegistrationRepository,
      testExternalMemberGuard,
    ));
  } else {
    app.use(createCommunityRouter(
      () => "test-admin",
      persistence.eventsRepository,
      persistence.eventRegistrationRepository,
      testExternalMemberGuard,
    ));
  }

  const server = createServer(app);
  server.listen(0);
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Test server did not bind a port.");

  try {
    return await run(`http://127.0.0.1:${address.port}`);
  } finally {
    server.close();
    await once(server, "close");
  }
}

function makeEvent(id: string, registrationEnabled = true): CommunityEvent {
  return {
    id,
    title: "Registration test event",
    type: "Community",
    date: "2027-05-12",
    time: "19:30",
    location: "Washington, DC",
    isVirtual: false,
    description: "An event used to verify member registration.",
    attendees: 0,
    registrationCount: 0,
    registrationEnabled,
  };
}

async function createEvent(baseUrl: string, input: CreateEventInput): Promise<{ id: string }> {
  const response = await fetch(`${baseUrl}/events`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  assert.equal(response.status, 201);
  return response.json() as Promise<{ id: string }>;
}

test("event creation returns the created event in the event list", async () => {
  await withTestServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/events`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: "Scholar welcome",
        type: "Community",
        date: "2027-02-18",
        time: "18:00",
        location: "Washington, DC",
        isVirtual: false,
        description: "An introduction for new members.",
      }),
    });

    assert.equal(response.status, 201);
    const created = await response.json() as {
      id: string;
      attendees: number;
      registrationCount: number;
      date: string;
      registrationEnabled: boolean;
      [key: string]: unknown;
    };
    assert.match(created.id, /^[0-9a-f-]{36}$/i);
    assert.equal(created.attendees, 0);
    assert.equal(created.registrationCount, 0);
    assert.equal(created.date, "2027-02-18");
    assert.equal(created.registrationEnabled, true);
    assert.equal("createdAt" in created, false);
    assert.equal("createdBy" in created, false);
    assert.equal("updatedAt" in created, false);
    assert.equal("updatedBy" in created, false);

    const listResponse = await fetch(`${baseUrl}/events`);
    assert.equal(listResponse.status, 200);
    const events = await listResponse.json() as Array<{ id: string; title: string }>;
    assert.ok(events.some((event) => event.id === created.id && event.title === "Scholar welcome"));
  });
});

test("event listing searches all fields and filters by category and date", async () => {
  await withTestServer(async (baseUrl) => {
    const samples: CreateEventInput[] = [
      {
        title: "Literacy Night",
        type: "Community",
        date: "2027-02-18",
        time: "18:00",
        location: "Remote Hall",
        isVirtual: false,
        description: "Mentorship for new scholars.",
      },
      {
        title: "Design Meetup",
        type: "Workshop",
        date: "2027-03-15",
        time: "17:00",
        location: "Chicago Center",
        isVirtual: false,
        description: "Product design workshop.",
      },
      {
        title: "Spring Summit",
        type: "Community",
        date: "2027-04-02",
        time: "10:00",
        location: "Boston",
        isVirtual: true,
        description: "Alumni connections and updates.",
      },
    ];
    for (const sample of samples) await createEvent(baseUrl, sample);

    const list = async (params: Record<string, string>) => {
      const query = new URLSearchParams(params);
      const response = await fetch(`${baseUrl}/events?${query}`);
      assert.equal(response.status, 200);
      return response.json() as Promise<Array<{ title: string }>>;
    };
    const assertEventTitles = async (params: Record<string, string>, titles: string[]) => {
      const events = await list(params);
      assert.deepEqual(events.map((event) => event.title), titles);
    };

    await assertEventTitles({ search: "literacy" }, ["Literacy Night"]);
    await assertEventTitles({ search: "workshop" }, ["Design Meetup"]);
    await assertEventTitles({ search: "mentorship" }, ["Literacy Night"]);
    await assertEventTitles({ search: "chicago" }, ["Design Meetup"]);
    await assertEventTitles(
      { category: "community" },
      ["Literacy Night", "Spring Summit"],
    );
    await assertEventTitles({ category: "" }, []);
    await assertEventTitles({ type: "Workshop" }, ["Design Meetup"]);
    await assertEventTitles({ dateFrom: "2027-03-01", dateTo: "2027-04-01" }, ["Design Meetup"]);
    await assertEventTitles({ date: "2027-04-02" }, ["Spring Summit"]);
  });
});

test("event listing rejects invalid dates and reversed date ranges", async () => {
  await withTestServer(async (baseUrl) => {
    for (const params of [
      { date: "2027-02-30" },
      { dateFrom: "2027-04-01", dateTo: "2027-03-01" },
    ]) {
      const query = new URLSearchParams(params);
      const response = await fetch(`${baseUrl}/events?${query}`);
      assert.equal(response.status, 400);
    }
  });
});

test("event creation rejects an invalid date without saving", async () => {
  await withTestServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/events`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: "Bad date",
        type: "Community",
        date: "2027-02-30",
        time: "18:00",
        location: "Washington, DC",
        description: "This date is not valid.",
      }),
    });

    assert.equal(response.status, 400);
    const error = await response.json() as {
      error: string;
      issues: Array<{ field: string; message: string }>;
    };
    assert.equal(error.error, "Please complete the required event details.");
    assert.ok(error.issues.some((issue) => (
      issue.field === "date" && issue.message === "Choose a valid event date."
    )));
    const listResponse = await fetch(`${baseUrl}/events`);
    const events = await listResponse.json() as Array<{ title: string }>;
    assert.ok(!events.some((event) => event.title === "Bad date"));
  });
});

test("event creation rejects past dates and non-24-hour times", async () => {
  await withTestServer(async (baseUrl) => {
    const postEvent = (date: string, time: string) => fetch(`${baseUrl}/events`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: "Invalid schedule",
        type: "Community",
        date,
        time,
        location: "Washington, DC",
        description: "This event should not be saved.",
      }),
    });

    const pastDate = await postEvent("2000-01-01", "18:30");
    assert.equal(pastDate.status, 400);
    const pastDateError = await pastDate.json() as {
      issues: Array<{ field: string; message: string }>;
    };
    assert.ok(pastDateError.issues.some((issue) => (
      issue.field === "date" && issue.message === "Choose today or a future date."
    )));

    const pastTimeToday = await postEvent(getCurrentEventDate(), "00:00");
    assert.equal(pastTimeToday.status, 400);
    const pastTimeError = await pastTimeToday.json() as {
      issues: Array<{ field: string; message: string }>;
    };
    assert.ok(pastTimeError.issues.some((issue) => (
      issue.field === "time" && issue.message === "Choose a time that has not passed."
    )));

    const invalidTime = await postEvent("2099-01-01", "26:00");
    assert.equal(invalidTime.status, 400);
    const invalidTimeError = await invalidTime.json() as {
      issues: Array<{ field: string; message: string }>;
    };
    assert.ok(invalidTimeError.issues.some((issue) => (
      issue.field === "time"
      && issue.message === "Use 24-hour time in HH:mm format (for example, 18:30)."
    )));
  });
});

test("event schedule validation rejects same-day times that have passed", () => {
  const now = new Date("2026-11-19T12:00:01.000Z");
  assert.deepEqual(
    validateEventSchedule("2026-11-19", "12:00", now),
    [{ field: "time", message: "Choose a time that has not passed." }],
  );
  assert.deepEqual(validateEventSchedule("2026-11-19", "12:01", now), []);
});

test("event creation returns clear messages for missing required fields", async () => {
  await withTestServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/events`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });

    assert.equal(response.status, 400);
    const error = await response.json() as {
      error: string;
      issues: Array<{ field: string; message: string }>;
    };
    assert.equal(error.error, "Please complete the required event details.");
    assert.deepEqual(
      error.issues.map((issue) => issue.field).sort(),
      ["date", "description", "location", "time", "title", "type"],
    );
    assert.ok(error.issues.every((issue) => issue.message.length > 0));
  });
});

test("event detail returns the complete event record by ID", async () => {
  await withTestServer(async (baseUrl) => {
    const created = await createEvent(baseUrl, {
      title: "Scholar Gathering",
      type: "Community",
      date: "2027-05-12",
      time: "19:30",
      location: "Washington, DC",
      isVirtual: false,
      description: "A community event with a full event description.",
    });

    const response = await fetch(`${baseUrl}/events/${created.id}`);
    assert.equal(response.status, 200);
    const event = await response.json() as {
      id: string;
      date: string;
      time: string;
      location: string;
      description: string;
      attendees: number;
      registrationCount: number;
      [key: string]: unknown;
    };
    assert.equal(event.id, created.id);
    assert.equal(event.date, "2027-05-12");
    assert.equal(event.time, "19:30");
    assert.equal(event.location, "Washington, DC");
    assert.equal(event.description, "A community event with a full event description.");
    assert.equal(event.attendees, 0);
    assert.equal(event.registrationCount, 0);
    assert.equal("createdAt" in event, false);
    assert.equal("createdBy" in event, false);
    assert.equal("updatedAt" in event, false);
    assert.equal("updatedBy" in event, false);
  });
});

test("event detail returns 404 when the event ID does not exist", async () => {
  await withTestServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/events/not-a-known-event`);
    assert.equal(response.status, 404);
  });
});

test("approved external members can register once and receive confirmation", async () => {
  await withTestServer(async (baseUrl) => {
    const url = `${baseUrl}/events/registration-event/registrations`;
    const firstResponse = await fetch(url, { method: "POST" });
    assert.equal(firstResponse.status, 201);
    const confirmation = await firstResponse.json() as {
      eventId: string;
      status: string;
      message: string;
      [key: string]: unknown;
    };
    assert.equal(confirmation.eventId, "registration-event");
    assert.equal(confirmation.status, "REGISTERED");
    assert.match(confirmation.message, /registration is confirmed/i);
    assert.equal("registrationCount" in confirmation, false);
    assert.equal("attendees" in confirmation, false);

    const duplicateResponse = await fetch(url, { method: "POST" });
    assert.equal(duplicateResponse.status, 409);
    const duplicate = await duplicateResponse.json() as { code: string; error: string };
    assert.equal(duplicate.code, "ALREADY_REGISTERED");
    assert.match(duplicate.error, /already registered/i);

    const eventsResponse = await fetch(`${baseUrl}/events`);
    const events = await eventsResponse.json() as CommunityEvent[];
    const event = events.find((candidate) => candidate.id === "registration-event");
    assert.equal(event && "attendees" in event, false);
    assert.equal(event && "registrationCount" in event, false);

    const detailResponse = await fetch(`${baseUrl}/events/registration-event`);
    assert.equal(detailResponse.status, 200);
    const detail = await detailResponse.json() as Record<string, unknown>;
    assert.equal("attendees" in detail, false);
    assert.equal("registrationCount" in detail, false);
  }, { externalUser: true, events: [makeEvent("registration-event")] });
});

test("internal event responses include attendee and registration counts", async () => {
  await withTestServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/events`);
    assert.equal(response.status, 200);
    const events = await response.json() as CommunityEvent[];
    const event = events.find((candidate) => candidate.id === "internal-count-event");
    assert.equal(event?.attendees, 4);
    assert.equal(event?.registrationCount, 3);
  }, {
    events: [{
      ...makeEvent("internal-count-event"),
      attendees: 4,
      registrationCount: 3,
    }],
  });
});

test("internal members cannot register and closed events reject registration", async () => {
  await withTestServer(async (baseUrl) => {
    const internalResponse = await fetch(
      `${baseUrl}/events/internal-event/registrations`,
      { method: "POST" },
    );
    assert.equal(internalResponse.status, 403);
  }, { events: [makeEvent("internal-event")] });

  await withTestServer(async (baseUrl) => {
    const response = await fetch(
      `${baseUrl}/events/closed-event/registrations`,
      { method: "POST" },
    );
    assert.equal(response.status, 409);
    const body = await response.json() as { code: string };
    assert.equal(body.code, "REGISTRATION_CLOSED");
  }, { externalUser: true, events: [makeEvent("closed-event", false)] });
});

test("event management can update details and enable or disable registration", async () => {
  await withTestServer(async (baseUrl) => {
    const created = await createEvent(baseUrl, {
      title: "Community Gathering",
      type: "Community",
      date: "2027-05-12",
      time: "19:30",
      location: "Washington, DC",
      isVirtual: false,
      description: "A community event.",
    });

    const response = await fetch(`${baseUrl}/events/${created.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: "Updated Community Gathering",
        registrationEnabled: false,
      }),
    });
    assert.equal(response.status, 200);
    const updated = await response.json() as {
      title: string;
      registrationEnabled: boolean;
      date: string;
      [key: string]: unknown;
    };
    assert.equal(updated.title, "Updated Community Gathering");
    assert.equal(updated.registrationEnabled, false);
    assert.equal(updated.date, "2027-05-12");
    assert.equal("createdAt" in updated, false);
    assert.equal("createdBy" in updated, false);
    assert.equal("updatedAt" in updated, false);
    assert.equal("updatedBy" in updated, false);

    const reenabled = await fetch(`${baseUrl}/events/${created.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ registrationEnabled: true }),
    });
    assert.equal(reenabled.status, 200);
    assert.equal((await reenabled.json() as { registrationEnabled: boolean }).registrationEnabled, true);
  });
});

test("event updates reject past schedules and non-24-hour times", async () => {
  await withTestServer(async (baseUrl) => {
    const created = await createEvent(baseUrl, {
      title: "Future event",
      type: "Community",
      date: "2099-05-12",
      time: "19:30",
      location: "Washington, DC",
      isVirtual: false,
      description: "An event used to verify schedule updates.",
    });

    const pastDate = await fetch(`${baseUrl}/events/${created.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ date: "2000-01-01" }),
    });
    assert.equal(pastDate.status, 400);
    const pastDateError = await pastDate.json() as {
      issues: Array<{ field: string; message: string }>;
    };
    assert.ok(pastDateError.issues.some((issue) => issue.field === "date"));

    const pastTime = await fetch(`${baseUrl}/events/${created.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        date: getCurrentEventDate(),
        time: "00:00",
      }),
    });
    assert.equal(pastTime.status, 400);

    const invalidTime = await fetch(`${baseUrl}/events/${created.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ time: "26:00" }),
    });
    assert.equal(invalidTime.status, 400);
  });
});

test("event management rejects empty updates and deletes existing events", async () => {
  await withTestServer(async (baseUrl) => {
    const created = await createEvent(baseUrl, {
      title: "Event to remove",
      type: "Community",
      date: "2027-05-12",
      time: "19:30",
      location: "Washington, DC",
      isVirtual: false,
      description: "A temporary event.",
    });

    const emptyUpdate = await fetch(`${baseUrl}/events/${created.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(emptyUpdate.status, 400);

    const deleted = await fetch(`${baseUrl}/events/${created.id}`, { method: "DELETE" });
    assert.equal(deleted.status, 204);
    const missing = await fetch(`${baseUrl}/events/${created.id}`);
    assert.equal(missing.status, 404);
  });
});
