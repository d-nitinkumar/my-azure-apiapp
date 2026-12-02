import assert from "node:assert/strict";
import { test } from "node:test";
import type sql from "mssql";
import type { AuthConfig } from "../../../src/config/auth";
import { SqlServerEventRegistrationsDao } from "../../../src/features/events/dao/sql-server-event-registrations.dao";

function createDaoHarness(row: Record<string, unknown>) {
  const state: { query: string; parameters: Record<string, unknown> } = {
    query: "",
    parameters: {},
  };
  const request = {
    input(name: string, _type: unknown, value: unknown) {
      state.parameters[name] = value;
      return request;
    },
    async query(query: string) {
      state.query = query;
      return { recordset: [row] };
    },
  };
  const pool = { request: () => request } as unknown as sql.ConnectionPool;
  const config = {
    schema: "b2c",
    connectionString: "Server=localhost;Database=portal",
  } as AuthConfig;

  return {
    state,
    dao: new SqlServerEventRegistrationsDao(() => config, async () => pool),
  };
}

test("registration DAO inserts once and increments the attendee count atomically", async () => {
  const { dao, state } = createDaoHarness({
    Status: "REGISTERED",
    RegisteredAt: new Date("2027-05-12T18:30:00.000Z"),
    RegistrationCount: 1,
    Attendees: 1,
  });

  const result = await dao.register("event-1", "external-member-1");

  assert.deepEqual(result, {
    status: "registered",
    registeredAt: "2027-05-12T18:30:00.000Z",
    registrationCount: 1,
    attendees: 1,
  });
  assert.equal(state.parameters.EventId, "event-1");
  assert.equal(state.parameters.UserId, "external-member-1");
  assert.match(state.query, /BEGIN TRANSACTION/);
  assert.match(state.query, /WITH \(UPDLOCK, HOLDLOCK\)/);
  assert.match(state.query, /INSERT INTO \[b2c\]\.\[EventRegistrations\]/);
  assert.match(state.query, /\[Attendees\] = \[Attendees\] \+ 1/);
  assert.match(state.query, /COMMIT TRANSACTION/);
});

test("registration DAO returns duplicate status without changing the attendee count", async () => {
  const { dao, state } = createDaoHarness({
    Status: "ALREADY_REGISTERED",
    RegisteredAt: null,
    RegistrationCount: 1,
    Attendees: 1,
  });

  assert.deepEqual(await dao.register("event-1", "external-member-1"), {
    status: "already_registered",
  });
  assert.match(state.query, /ALREADY_REGISTERED/);
  assert.match(state.query, /ELSE IF EXISTS/);
});
