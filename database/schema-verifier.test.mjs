import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  expectedIndexes,
  expectedTables,
  verifyPortalSchema,
} from "./schema-verifier.mjs";

const migrations = [{ version: 1, name: "initial-schema", sql: "CREATE TABLE ..." }];

function createFakePool({
  tables = expectedTables,
  indexes = expectedIndexes,
  versions = [1],
} = {}) {
  const state = { catalogQueries: [] };
  const pool = {
    request() {
      return {
        async query(query) {
          state.catalogQueries.push(query);
          if (query.includes("PortalSchemaMigrations")) {
            return { recordset: versions.map((Version) => ({ Version })) };
          }

          const names =
            query.includes("sys.tables") && !query.includes("sys.indexes")
              ? tables
              : indexes;
          return { recordset: names.map((ObjectName) => ({ ObjectName })) };
        },
      };
    },
  };
  return { pool, state };
}

test("runs the migration runner twice and verifies the portal schema and history", async () => {
  const { pool, state } = createFakePool();
  const calls = [];
  const migrationRunner = async (_pool, definitions) => {
    calls.push(definitions);
    return {
      appliedVersions: calls.length === 1 ? [1] : [],
      skippedVersions: calls.length === 1 ? [] : [1],
      currentVersion: 1,
    };
  };

  const result = await verifyPortalSchema(pool, migrations, { migrationRunner, schemaName: "b2c" });

  assert.deepEqual(result, {
    tableCount: 6,
    indexCount: 4,
    migrationCount: 1,
    migrationRuns: 2,
    appliedOnFirstRun: [1],
  });
  assert.equal(calls.length, 2);
  assert.equal(state.catalogQueries.length, 3);
  assert.match(state.catalogQueries[0], /s\.name = N'b2c'/);
  assert.match(state.catalogQueries[2], /FROM \[b2c\]\.\[PortalSchemaMigrations\]/);
});

test("reports missing tables, indexes, or migration-history versions", async () => {
  const { pool } = createFakePool({
    tables: expectedTables.filter((name) => name !== "Events"),
    indexes: expectedIndexes.filter((name) => name !== "IX_Events_EventDate"),
    versions: [],
  });
  const migrationRunner = async () => ({ appliedVersions: [], skippedVersions: [] });

  await assert.rejects(
    verifyPortalSchema(pool, migrations, { migrationRunner, schemaName: "b2c" }),
    /missing tables: Events; indexes: IX_Events_EventDate; migration history: expected versions 1, found none/,
  );
});

test("fails verification if a repeat run reports newly applied migrations", async () => {
  const { pool } = createFakePool();
  const migrationRunner = async () => ({ appliedVersions: [1], skippedVersions: [] });

  await assert.rejects(
    verifyPortalSchema(pool, migrations, { migrationRunner, schemaName: "b2c" }),
    /repeat run applied changes/,
  );
});

test("the baseline schema declares all required objects without destructive DDL", async () => {
  const schema = await readFile(new URL("./schema.sql", import.meta.url), "utf8");

  for (const table of expectedTables) {
    assert.match(schema, new RegExp(`CREATE TABLE dbo\\.${table}\\s*\\(`));
  }

  for (const index of expectedIndexes.filter((name) => name !== "IX_Opportunities_Status_Deadline")) {
    assert.match(schema, new RegExp(`CREATE INDEX ${index}\\b`));
  }

  const opportunityMigration = await readFile(
    new URL("./migrations/0013_opportunity_management.sql", import.meta.url),
    "utf8",
  );
  assert.match(opportunityMigration, /IX_Opportunities_Status_Deadline/);
  assert.doesNotMatch(schema, /\bDROP\s+TABLE\b|\bTRUNCATE\s+TABLE\b/i);
});
