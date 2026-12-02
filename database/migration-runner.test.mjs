import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  migrationChecksum,
  runMigrations,
  validateMigrations,
} from "./migration-runner.mjs";

function createFakeDatabase({ failBatch = () => false, history = [] } = {}) {
  const state = {
    historyTableExists: history.length > 0,
    history: structuredClone(history),
    executedSql: [],
    lockSql: "",
    historyBootstrapSql: "",
    existingMemberIds: ["member-1"],
    commits: 0,
    rollbacks: 0,
  };
  let snapshot;

  const transactionFactory = () => ({
    async begin() {
      snapshot = {
        historyTableExists: state.historyTableExists,
        history: structuredClone(state.history),
        executedSql: [...state.executedSql],
      };
    },
    async commit() {
      state.commits += 1;
      snapshot = undefined;
    },
    async rollback() {
      state.rollbacks += 1;
      state.historyTableExists = snapshot.historyTableExists;
      state.history = snapshot.history;
      state.executedSql = snapshot.executedSql;
      snapshot = undefined;
    },
  });

  const requestFactory = () => {
    const parameters = {};
    return {
      input(name, value) {
        parameters[name] = value;
        return this;
      },
      async query(query) {
        if (query.includes("sp_getapplock")) {
          state.lockSql = query;
          return { recordset: [] };
        }
        if (query.includes("SELECT [Version]")) {
          return { recordset: structuredClone(state.history) };
        }
        if (query.includes("INSERT INTO") && query.includes("PortalSchemaMigrations")) {
          state.history.push({
            Version: parameters.version,
            Name: parameters.name,
            Checksum: parameters.checksum,
          });
          return { recordset: [] };
        }
        throw new Error(`Unexpected fake SQL query: ${query}`);
      },
      async batch(batch) {
        if (batch.includes("CREATE TABLE") && batch.includes("PortalSchemaMigrations")) {
          state.historyTableExists = true;
          state.historyBootstrapSql = batch;
          return { recordset: [] };
        }
        if (failBatch(batch)) throw new Error(`Migration batch failed: ${batch}`);
        state.executedSql.push(batch);
        return { recordset: [] };
      },
    };
  };

  return { state, transactionFactory, requestFactory, schemaName: "b2c" };
}

const initialMigration = {
  version: 1,
  name: "initial-schema",
  sql: "IF OBJECT_ID(N'dbo.Members', N'U') IS NULL CREATE TABLE dbo.Members (Id INT);",
};
const addColumnMigration = {
  version: 2,
  name: "add-member-status",
  sql: "ALTER TABLE dbo.Members ADD Status NVARCHAR(40) NULL;",
};

test("migration checksums are consistent across Windows and Unix line endings", () => {
  const unixSource = "CREATE TABLE dbo.Members (\n  Id INT NOT NULL\n);\n";
  const windowsSource = unixSource.replace(/\n/g, "\r\n");

  assert.equal(migrationChecksum(unixSource), migrationChecksum(windowsSource));
});

test("applies migrations in order and records their versions and checksums", async () => {
  const fake = createFakeDatabase();
  const result = await runMigrations(
    {},
    [addColumnMigration, initialMigration],
    fake,
  );

  assert.deepEqual(result, {
    appliedVersions: [1, 2],
    skippedVersions: [],
    currentVersion: 2,
  });
  assert.deepEqual(fake.state.executedSql, [
    initialMigration.sql,
    addColumnMigration.sql,
  ]);
  assert.deepEqual(
    fake.state.history.map(({ Version, Name, Checksum }) => ({
      Version,
      Name,
      Checksum,
    })),
    [
      {
        Version: 1,
        Name: "initial-schema",
        Checksum: migrationChecksum(initialMigration.sql),
      },
      {
        Version: 2,
        Name: "add-member-status",
        Checksum: migrationChecksum(addColumnMigration.sql),
      },
    ],
  );
});

test("uses the configured schema for migration history and locking", async () => {
  const fake = createFakeDatabase();

  await runMigrations({}, [initialMigration, addColumnMigration], {
    ...fake,
    schemaName: "community_data",
  });

  assert.match(fake.state.lockSql, /JKCF_PortalSchemaMigrations:community_data/);
  assert.match(fake.state.historyBootstrapSql, /CREATE TABLE \[community_data\]\.\[PortalSchemaMigrations\]/);
  assert.match(fake.state.historyBootstrapSql, /ALTER SCHEMA \[community_data\] TRANSFER \[dbo\]\.\[PortalSchemaMigrations\]/);
});

test("skips applied migrations on rerun without changing existing member data", async () => {
  const fake = createFakeDatabase();
  await runMigrations({}, [initialMigration, addColumnMigration], fake);
  const executedSql = [...fake.state.executedSql];

  const result = await runMigrations({}, [initialMigration, addColumnMigration], fake);

  assert.deepEqual(result, {
    appliedVersions: [],
    skippedVersions: [1, 2],
    currentVersion: 2,
  });
  assert.deepEqual(fake.state.executedSql, executedSql);
  assert.deepEqual(fake.state.existingMemberIds, ["member-1"]);
  assert.equal(fake.state.commits, 2);
});

test("accepts legacy checksums that differ only by Windows line endings", async () => {
  const unixSource = "CREATE TABLE dbo.Members (\n  Id INT NOT NULL\n);\n";
  const windowsSource = unixSource.replace(/\n/g, "\r\n");
  const legacyChecksum = createHash("sha256").update(windowsSource, "utf8").digest("hex");
  const migration = {
    version: 1,
    name: "initial-schema",
    sql: unixSource,
    checksumSource: unixSource,
  };
  const fake = createFakeDatabase({
    history: [{ Version: 1, Name: "initial-schema", Checksum: legacyChecksum }],
  });

  const result = await runMigrations({}, [migration], fake);

  assert.deepEqual(result, {
    appliedVersions: [],
    skippedVersions: [1],
    currentVersion: 1,
  });
  assert.deepEqual(fake.state.executedSql, []);
});

test("rolls back all pending DDL and version rows when a migration fails", async () => {
  const fake = createFakeDatabase({
    failBatch: (batch) => batch === addColumnMigration.sql,
  });

  await assert.rejects(
    runMigrations({}, [initialMigration, addColumnMigration], fake),
    /Migration batch failed/,
  );

  assert.equal(fake.state.historyTableExists, false);
  assert.deepEqual(fake.state.history, []);
  assert.deepEqual(fake.state.executedSql, []);
  assert.equal(fake.state.rollbacks, 1);
});

test("refuses to edit or remove a migration that has already been applied", async () => {
  const fake = createFakeDatabase();
  await runMigrations({}, [initialMigration, addColumnMigration], fake);

  await assert.rejects(
    runMigrations(
      {},
      [
        initialMigration,
        { ...addColumnMigration, sql: "ALTER TABLE dbo.Members ADD IsActive BIT NULL;" },
      ],
      fake,
    ),
    /differs from the checked-in migration/,
  );

  await assert.rejects(
    runMigrations({}, [initialMigration], fake),
    /version 2, which is missing from the application/,
  );
});

test("recognizes the exact provider-sign-in migration from the parallel feature branch", async () => {
  const migrations = Array.from({ length: 15 }, (_, index) => ({
    version: index + 1,
    name: `migration-${index + 1}`,
    sql: `SELECT ${index + 1};`,
  }));
  migrations[12] = {
    version: 13,
    name: "opportunity_management",
    sql: "SELECT 13;",
  };
  migrations[13] = {
    version: 14,
    name: "event_management",
    sql: "SELECT 14;",
  };
  migrations[14] = {
    version: 15,
    name: "opportunity_schema_compat",
    sql: "SELECT 15;",
  };
  const legacySql = await readFile(
    new URL("./legacy-migrations/0013_allow_direct_provider_signin.sql", import.meta.url),
    "utf8",
  );
  const legacyChecksum = migrationChecksum(legacySql);
  const history = migrations.slice(0, 12).map((migration) => ({
    Version: migration.version,
    Name: migration.name,
    Checksum: migrationChecksum(migration.sql),
  }));
  history.push({
    Version: 13,
    Name: "allow_direct_provider_signin",
    Checksum: legacyChecksum,
  });

  const fake = createFakeDatabase({ history });
  const result = await runMigrations({}, migrations, fake);

  assert.deepEqual(result, {
    appliedVersions: [14, 15],
    skippedVersions: Array.from({ length: 13 }, (_, index) => index + 1),
    currentVersion: 15,
  });
  assert.deepEqual(fake.state.executedSql, ["SELECT 14;", "SELECT 15;"]);

  const invalidHistory = history.map((row) => ({ ...row }));
  invalidHistory[12].Checksum = "not-the-known-legacy-checksum";
  await assert.rejects(
    runMigrations({}, migrations, createFakeDatabase({ history: invalidHistory })),
    /Applied migration 13 \(allow_direct_provider_signin\) differs/,
  );
});

test("rejects migration history with a missing earlier version", async () => {
  const fake = createFakeDatabase({
    history: [
      {
        Version: 2,
        Name: addColumnMigration.name,
        Checksum: migrationChecksum(addColumnMigration.sql),
      },
    ],
  });

  await assert.rejects(
    runMigrations({}, [initialMigration, addColumnMigration], fake),
    /missing version 1 before version 2/,
  );
  assert.deepEqual(fake.state.executedSql, []);
});

test("requires contiguous, unique migration versions and names", () => {
  assert.throws(
    () => validateMigrations([initialMigration, { ...addColumnMigration, version: 3 }]),
    /must be contiguous/,
  );
  assert.throws(
    () => validateMigrations([initialMigration, { ...addColumnMigration, name: "initial-schema" }]),
    /Duplicate SQL migration name/,
  );
});
