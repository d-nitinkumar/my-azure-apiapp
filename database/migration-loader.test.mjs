import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadMigrations } from "./migration-loader.mjs";

test("loads version 1 when no later migration directory exists yet", async () => {
  const databaseDir = await mkdtemp(path.join(os.tmpdir(), "portal-migrations-"));
  try {
    await writeFile(path.join(databaseDir, "schema.sql"), "CREATE TABLE dbo.Base (Id INT);");

    const migrations = await loadMigrations(databaseDir, { schemaName: "b2c" });

    assert.deepEqual(
      migrations.map(({ version, name }) => ({ version, name })),
      [{ version: 1, name: "initial-schema" }],
    );
  } finally {
    await rm(databaseDir, { recursive: true, force: true });
  }
});

test("portal migrations are contiguous, schema-configured, and data-preserving", async () => {
  const databaseDir = path.dirname(fileURLToPath(import.meta.url));
  const migrations = await loadMigrations(databaseDir, { schemaName: "test_auth" });

  assert.deepEqual(
    migrations.map(({ version }) => version),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18],
  );
  const eventAuditMigration = migrations[15];
  assert.match(eventAuditMigration.sql, /ADD \[CreatedAt\] DATETIME2\(3\) NOT NULL/);
  assert.match(eventAuditMigration.sql, /ADD \[CreatedBy\] NVARCHAR\(320\) NULL/);
  assert.match(eventAuditMigration.sql, /ADD \[UpdatedAt\] DATETIME2\(3\) NOT NULL/);
  assert.match(eventAuditMigration.sql, /ADD \[UpdatedBy\] NVARCHAR\(320\) NULL/);
  assert.match(eventAuditMigration.sql, /IX_EventRegistrations_EventId/);
  assert.match(eventAuditMigration.checksumSource, /\{\{MSSQL_SCHEMA\}\}/);
  const authMigration = migrations[2];
  assert.match(authMigration.sql, /CREATE TABLE \[test_auth\]\.\[ApplicationUsers\]/);
  assert.match(authMigration.sql, /CREATE TABLE \[test_auth\]\.\[AuthSessions\]/);
  assert.match(authMigration.checksumSource, /\{\{MSSQL_SCHEMA\}\}/);
  assert.doesNotMatch(authMigration.sql, /\bDROP\s+(?:TABLE|COLUMN|SCHEMA|DATABASE)\b/i);

  const activeStatusMigration = migrations[3];
  assert.match(activeStatusMigration.sql, /ALTER TABLE \[test_auth\]\.\[ApplicationUsers\]/);
  assert.match(activeStatusMigration.sql, /ADD \[IsActive\] BIT NOT NULL/);
  assert.match(activeStatusMigration.sql, /DEFAULT \(1\) WITH VALUES/);
  assert.match(activeStatusMigration.sql, /\[ApprovalStatus\] = N'SUSPENDED'/);
  assert.match(activeStatusMigration.checksumSource, /\{\{MSSQL_SCHEMA\}\}/);
  assert.doesNotMatch(activeStatusMigration.sql, /\bDROP\s+(?:TABLE|COLUMN|SCHEMA|DATABASE)\b/i);

  const operatorRoleMigration = migrations[4];
  assert.match(operatorRoleMigration.sql, /DROP CONSTRAINT \[CK_ApplicationUsers_ApplicationRole\]/);
  assert.match(operatorRoleMigration.sql, /N'OPERATOR'/);
  assert.match(operatorRoleMigration.checksumSource, /\{\{MSSQL_SCHEMA\}\}/);
  assert.doesNotMatch(operatorRoleMigration.sql, /\bDROP\s+(?:TABLE|COLUMN|SCHEMA|DATABASE)\b/i);

  const memberApplicationMigration = migrations[5];
  assert.match(memberApplicationMigration.sql, /CREATE TABLE \[test_auth\]\.\[MemberApplications\]/);
  assert.match(memberApplicationMigration.sql, /CREATE TABLE \[test_auth\]\.\[MemberApplicationApprovalHistory\]/);
  assert.match(memberApplicationMigration.sql, /EXTERNALObjectId|ExternalObjectId/);
  assert.match(memberApplicationMigration.checksumSource, /\{\{MSSQL_SCHEMA\}\}/);
  assert.doesNotMatch(memberApplicationMigration.sql, /\bDROP\s+(?:TABLE|COLUMN|SCHEMA|DATABASE)\b/i);

  const applicantResponseMigration = migrations[6];
  assert.match(applicantResponseMigration.sql, /CREATE TABLE \[test_auth\]\.\[MemberApplicationResponseTokens\]/);
  assert.match(applicantResponseMigration.sql, /\[TokenHash\] CHAR\(64\)/);
  assert.match(applicantResponseMigration.sql, /ALTER COLUMN \[Reason\] NVARCHAR\(MAX\) NULL/);
  assert.match(applicantResponseMigration.checksumSource, /\{\{MSSQL_SCHEMA\}\}/);
  assert.doesNotMatch(applicantResponseMigration.sql, /\bDROP\s+(?:TABLE|COLUMN|SCHEMA|DATABASE)\b/i);

  const memberMasterMigration = migrations[7];
  assert.match(memberMasterMigration.sql, /CREATE TABLE \[test_auth\]\.\[Members\]/);
  assert.match(memberMasterMigration.sql, /UX_Members_EmailNormalized/);
  assert.match(memberMasterMigration.sql, /ADD \[MemberId\] BIGINT NULL/);
  assert.match(memberMasterMigration.sql, /UPDATE application[\s\S]*Members/);
  assert.match(memberMasterMigration.checksumSource, /\{\{MSSQL_SCHEMA\}\}/);
  assert.doesNotMatch(memberMasterMigration.sql, /\bDROP\s+(?:TABLE|COLUMN|SCHEMA|DATABASE)\b/i);

  const removeApplicationEmailIndexMigration = migrations[8];
  assert.match(removeApplicationEmailIndexMigration.sql, /DROP INDEX \[UX_MemberApplications_ActiveEmail\]/);
  assert.match(removeApplicationEmailIndexMigration.sql, /DROP COLUMN \[EmailNormalized\]/);
  assert.match(removeApplicationEmailIndexMigration.checksumSource, /\{\{MSSQL_SCHEMA\}\}/);

  const bindAuthTransactionEmailMigration = migrations[9];
  assert.match(bindAuthTransactionEmailMigration.sql, /DELETE FROM \[test_auth\]\.\[AuthTransactions\]/);
  assert.match(bindAuthTransactionEmailMigration.sql, /ADD \[ExpectedEmail\] NVARCHAR\(320\) NOT NULL/);
  assert.match(bindAuthTransactionEmailMigration.checksumSource, /\{\{MSSQL_SCHEMA\}\}/);
  assert.doesNotMatch(bindAuthTransactionEmailMigration.sql, /\bDROP\s+(?:TABLE|COLUMN|SCHEMA|DATABASE)\b/i);

  const ensureAuthTransactionEmailMigration = migrations[10];
  assert.match(ensureAuthTransactionEmailMigration.sql, /COL_LENGTH[\s\S]*ExpectedEmail/);
  assert.match(ensureAuthTransactionEmailMigration.sql, /ADD \[ExpectedEmail\] NVARCHAR\(320\) NOT NULL/);
  assert.match(ensureAuthTransactionEmailMigration.checksumSource, /\{\{MSSQL_SCHEMA\}\}/);
  assert.doesNotMatch(ensureAuthTransactionEmailMigration.sql, /\bDROP\s+(?:TABLE|COLUMN|SCHEMA|DATABASE)\b/i);

  const localRecordMappingMigration = migrations[11];
  assert.match(localRecordMappingMigration.sql, /CREATE TABLE \[test_auth\]\.\[local_record\]/);
  assert.match(localRecordMappingMigration.checksumSource, /\{\{MSSQL_SCHEMA\}\}/);

  const opportunityManagementMigration = migrations[12];
  assert.match(opportunityManagementMigration.sql, /ALTER TABLE \[test_auth\]\.\[Opportunities\]/);
  assert.match(opportunityManagementMigration.sql, /\[ResponsibilitiesJson\]/);
  assert.match(opportunityManagementMigration.sql, /\[ApplicationDeadline\]/);
  assert.match(opportunityManagementMigration.sql, /CK_Opportunities_Status/);
  assert.match(opportunityManagementMigration.sql, /IX_Opportunities_Status_Deadline/);
  assert.match(opportunityManagementMigration.checksumSource, /\{\{MSSQL_SCHEMA\}\}/);
  assert.doesNotMatch(opportunityManagementMigration.sql, /\bDROP\s+(?:TABLE|COLUMN|SCHEMA|DATABASE)\b/i);

  const eventManagementMigration = migrations[13];
  assert.match(eventManagementMigration.sql, /ALTER TABLE \[test_auth\]\.\[Events\]/);
  assert.match(eventManagementMigration.sql, /RegistrationEnabled/);
  assert.match(eventManagementMigration.sql, /DEFAULT \(1\)/);
  assert.match(eventManagementMigration.checksumSource, /\{\{MSSQL_SCHEMA\}\}/);
  assert.doesNotMatch(eventManagementMigration.sql, /\bDROP\s+(?:TABLE|COLUMN|SCHEMA|DATABASE)\b/i);

  const opportunityCompatibilityMigration = migrations[14];
  assert.match(opportunityCompatibilityMigration.sql, /ALTER TABLE \[test_auth\]\.\[Opportunities\]/);
  assert.match(opportunityCompatibilityMigration.sql, /ResponsibilitiesJson/);
  assert.match(opportunityCompatibilityMigration.sql, /IX_Opportunities_Status_Deadline/);
  assert.match(opportunityCompatibilityMigration.checksumSource, /\{\{MSSQL_SCHEMA\}\}/);
  assert.doesNotMatch(opportunityCompatibilityMigration.sql, /\bDROP\s+(?:TABLE|COLUMN|SCHEMA|DATABASE)\b/i);

  const opportunityApplicationsMigration = migrations[16];
  assert.match(opportunityApplicationsMigration.sql, /CREATE TABLE \[test_auth\]\.\[OpportunityApplications\]/);
  assert.match(opportunityApplicationsMigration.sql, /PRIMARY KEY \(\[OpportunityId\], \[ApplicationUserId\]\)/);
  assert.doesNotMatch(opportunityApplicationsMigration.sql, /\bFOREIGN KEY\b/i);
  assert.match(opportunityApplicationsMigration.checksumSource, /\{\{MSSQL_SCHEMA\}\}/);

  const opportunityApplicantStatusMigration = migrations[17];
  assert.match(opportunityApplicantStatusMigration.sql, /COL_LENGTH[\s\S]*OpportunityApplications[\s\S]*Status/);
  assert.match(opportunityApplicantStatusMigration.sql, /EXEC\(N'ALTER TABLE \[test_auth\]\.\[OpportunityApplications\]/);
  assert.match(opportunityApplicantStatusMigration.sql, /CHECK \(\[Status\] IN \(N''APPLIED'', N''REVIEWING'', N''SHORTLISTED'', N''REJECTED''\)\)/);
  assert.match(opportunityApplicantStatusMigration.checksumSource, /\{\{MSSQL_SCHEMA\}\}/);
  assert.doesNotMatch(opportunityApplicantStatusMigration.sql, /\bDROP\s+(?:TABLE|COLUMN|SCHEMA|DATABASE)\b/i);
});

test("loads the baseline and numbered SQL files in version order", async () => {
  const databaseDir = await mkdtemp(path.join(os.tmpdir(), "portal-migrations-"));
  try {
    await writeFile(path.join(databaseDir, "schema.sql"), "CREATE TABLE dbo.Base (Id INT);");
    const migrationsDir = path.join(databaseDir, "migrations");
    await mkdir(migrationsDir);
    await writeFile(path.join(migrationsDir, "0003_add_status.sql"), "ALTER TABLE dbo.Base ADD Status NVARCHAR(20);");
    await writeFile(path.join(migrationsDir, "0002_add_location.sql"), "ALTER TABLE dbo.Base ADD Location NVARCHAR(80);");

    const migrations = await loadMigrations(databaseDir, { schemaName: "b2c" });

    assert.deepEqual(
      migrations.map(({ version, name }) => ({ version, name })),
      [
        { version: 1, name: "initial-schema" },
        { version: 2, name: "add_location" },
        { version: 3, name: "add_status" },
      ],
    );
    assert.equal(await readFile(path.join(databaseDir, "schema.sql"), "utf8"), migrations[0].checksumSource);
    assert.match(migrations[0].sql, /CREATE TABLE \[b2c\]\.Base/);
  } finally {
    await rm(databaseDir, { recursive: true, force: true });
  }
});

test("expands the configured schema for later migrations without changing checksums", async () => {
  const databaseDir = await mkdtemp(path.join(os.tmpdir(), "portal-migrations-"));
  try {
    const initialSql = "CREATE TABLE dbo.Base (Id INT);";
    await writeFile(path.join(databaseDir, "schema.sql"), initialSql);
    const migrationsDir = path.join(databaseDir, "migrations");
    await mkdir(migrationsDir);
    const migrationTemplate = "DECLARE @Schema sysname = N'{{MSSQL_SCHEMA}}';";
    await writeFile(path.join(migrationsDir, "0002_use_configured_schema.sql"), migrationTemplate);

    const migrations = await loadMigrations(databaseDir, { schemaName: "b2c" });

    assert.equal(migrations[0].sql, "CREATE TABLE [b2c].Base (Id INT);");
    assert.equal(migrations[0].checksumSource, initialSql);
    assert.equal(migrations[1].sql, "DECLARE @Schema sysname = N'b2c';");
    assert.equal(migrations[1].checksumSource, migrationTemplate);
  } finally {
    await rm(databaseDir, { recursive: true, force: true });
  }
});

test("rejects unversioned SQL files instead of silently skipping them", async () => {
  const databaseDir = await mkdtemp(path.join(os.tmpdir(), "portal-migrations-"));
  try {
    await writeFile(path.join(databaseDir, "schema.sql"), "CREATE TABLE dbo.Base (Id INT);");
    const migrationsDir = path.join(databaseDir, "migrations");
    await mkdir(migrationsDir);
    await writeFile(path.join(migrationsDir, "add_status.sql"), "ALTER TABLE dbo.Base ADD Status BIT;");

    await assert.rejects(
      loadMigrations(databaseDir, { schemaName: "b2c" }),
      /use NNNN_short_description\.sql/,
    );
  } finally {
    await rm(databaseDir, { recursive: true, force: true });
  }
});
