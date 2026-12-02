import assert from "node:assert/strict";
import test from "node:test";
import {
  getConfiguredSchemaName,
  quoteSchemaIdentifier,
  replaceBaselineSchema,
  validateSchemaName,
} from "./schema-config.mjs";

test("requires an explicit schema instead of silently using a code default", () => {
  const previous = process.env.MSSQL_SCHEMA;
  delete process.env.MSSQL_SCHEMA;
  try {
    assert.throws(() => getConfiguredSchemaName(), /MSSQL_SCHEMA is required/);
    assert.equal(getConfiguredSchemaName("b2c"), "b2c");
  } finally {
    if (previous === undefined) delete process.env.MSSQL_SCHEMA;
    else process.env.MSSQL_SCHEMA = previous;
  }
});

test("accepts and safely quotes a valid configurable schema", () => {
  assert.equal(validateSchemaName("Member_Data"), "Member_Data");
  assert.equal(quoteSchemaIdentifier("Member_Data"), "[Member_Data]");
  assert.equal(
    replaceBaselineSchema("CREATE TABLE dbo.Members (Id INT);", "Member_Data"),
    "CREATE TABLE [Member_Data].Members (Id INT);",
  );
});

test("rejects unsafe or invalid schema identifiers", () => {
  for (const invalid of ["", "two words", "b2c; DROP SCHEMA dbo", "b2c.name", "2b2c"]) {
    assert.throws(() => validateSchemaName(invalid), /MSSQL_SCHEMA must be a SQL Server identifier/);
  }
});
