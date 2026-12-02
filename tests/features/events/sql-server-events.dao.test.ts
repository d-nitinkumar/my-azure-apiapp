import assert from "node:assert/strict";
import { test } from "node:test";
import type sql from "mssql";
import type { AuthConfig } from "../../../src/config/auth";
import { SqlServerEventsDao } from "../../../src/features/events/dao/sql-server-events.dao";

function createDaoHarness(resultRows: Array<Record<string, unknown>>) {
  const state: { query: string; queries: string[]; parameters: Record<string, unknown> } = {
    query: "",
    queries: [],
    parameters: {},
  };
  const request = {
    input(name: string, _type: unknown, value: unknown) {
      state.parameters[name] = value;
      return request;
    },
    async query(query: string) {
      state.query = query;
      state.queries.push(query);
      return { recordset: resultRows };
    },
  };
  const pool = { request: () => request } as unknown as sql.ConnectionPool;
  const config = {
    schema: "b2c",
    connectionString: "Server=localhost;Database=portal",
  } as AuthConfig;

  return {
    state,
    dao: new SqlServerEventsDao(() => config, async () => pool),
  };
}

const updatedEventRow = {
  Id: "event-1",
  Title: "Welcome",
  Type: "Community",
  EventDate: "2027-02-18",
  EventTime: "6:00 PM",
  Location: "Community Center",
  IsVirtual: false,
  Description: "A welcome event.",
  Attendees: 4,
  RegistrationCount: 3,
  RegistrationEnabled: false,
  Accent: null,
};

test("event DAO updates only requested fields with parameterized SQL", async () => {
  const { dao, state } = createDaoHarness([updatedEventRow]);

  const updated = await dao.update("event-1", { registrationEnabled: false }, "editor@example.com");

  assert.equal(updated?.registrationEnabled, false);
  assert.match(state.queries[0], /SET \[RegistrationEnabled\] = @registrationEnabled/);
  assert.match(state.queries[0], /\[UpdatedBy\] = @Actor/);
  assert.doesNotMatch(state.queries[0], /OUTPUT[^;]*\[CreatedAt\]|OUTPUT[^;]*\[CreatedBy\]|OUTPUT[^;]*\[UpdatedAt\]|OUTPUT[^;]*\[UpdatedBy\]/s);
  assert.doesNotMatch(state.queries[0], /\[Title\] = @title/);
  assert.equal(state.parameters.Id, "event-1");
  assert.equal(state.parameters.registrationEnabled, false);
  assert.equal(state.parameters.Actor, "editor@example.com");
  assert.equal("createdAt" in (updated ?? {}), false);
  assert.equal("createdBy" in (updated ?? {}), false);
  assert.equal(updated?.registrationCount, 3);
  assert.match(state.queries[1], /EventRegistrations/);
  assert.doesNotMatch(state.queries[1], /\[CreatedAt\]|\[CreatedBy\]|\[UpdatedAt\]|\[UpdatedBy\]/);
});

test("event reads do not select audit metadata from SQL Server", async () => {
  const { dao, state } = createDaoHarness([updatedEventRow]);

  const events = await dao.list();

  assert.equal(events.length, 1);
  assert.equal("createdAt" in events[0], false);
  assert.equal("createdBy" in events[0], false);
  assert.equal("updatedAt" in events[0], false);
  assert.equal("updatedBy" in events[0], false);
  assert.doesNotMatch(state.query, /\[CreatedAt\]|\[CreatedBy\]|\[UpdatedAt\]|\[UpdatedBy\]/);
});

test("event DAO deletes by ID and reports whether a row was removed", async () => {
  const { dao, state } = createDaoHarness([{ Id: "event-1" }]);

  assert.equal(await dao.delete("event-1"), true);
  assert.match(state.query, /DELETE FROM \[b2c\]\.\[Events\]/);
  assert.equal(state.parameters.Id, "event-1");
});
