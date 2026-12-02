import assert from "node:assert/strict";
import test from "node:test";
import {
  createSqlPool,
  validateMssqlConnectionString,
} from "./connection.mjs";

test("requires a SQL Server connection string", () => {
  assert.throws(
    () => validateMssqlConnectionString(undefined),
    /MSSQL_CONNECTION_STRING is required/,
  );
});

test("rejects a connection string without a server", () => {
  assert.throws(
    () =>
      validateMssqlConnectionString(
        "Database=community;User ID=app;Password=not-used",
      ),
    /must include a non-empty Server=/,
  );
});

test("accepts and trims a connection string with a server", () => {
  assert.equal(
    validateMssqlConnectionString(
      "  Server=tcp:localhost,1433;Database=community;  ",
    ),
    "Server=tcp:localhost,1433;Database=community;",
  );
});

test("reports driver construction failures without exposing configuration", async () => {
  await assert.rejects(
    createSqlPool({
      connectionString:
        "Server=localhost;Database=community;Password=private-value",
      poolFactory() {
        throw new Error("driver rejected configuration");
      },
    }),
    (error) => {
      assert.match(error.message, /not a valid SQL Server connection configuration/);
      assert.equal(error.message.includes("private-value"), false);
      return true;
    },
  );
});

test("reports connection failures with an actionable, sanitized message", async () => {
  const pool = {
    async connect() {
      throw Object.assign(new Error("connection refused"), { code: "ESOCKET" });
    },
    async close() {},
  };

  await assert.rejects(
    createSqlPool({
      connectionString:
        "Server=localhost;Database=community;Password=private-value",
      poolFactory: () => pool,
    }),
    (error) => {
      assert.match(error.message, /Unable to connect to SQL Server \(ESOCKET\)/);
      assert.match(error.message, /Check MSSQL_CONNECTION_STRING/);
      assert.equal(error.message.includes("private-value"), false);
      return true;
    },
  );
});
