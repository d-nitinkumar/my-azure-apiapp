import { runMigrations } from "./migration-runner.mjs";
import {
  getConfiguredSchemaName,
  quoteSchemaIdentifier,
  validateSchemaName,
} from "./schema-config.mjs";

export const expectedTables = [
  "MemberProfiles",
  "DirectoryMembers",
  "Events",
  "Opportunities",
  "EventRegistrations",
  "SavedOpportunities",
];

export const expectedIndexes = [
  "IX_DirectoryMembers_Location_Role",
  "IX_Events_EventDate",
  "IX_Opportunities_Type_Location",
  "IX_Opportunities_Status_Deadline",
];

export async function verifyPortalSchema(
  pool,
  migrations,
  {
    migrationRunner = runMigrations,
    schemaName = getConfiguredSchemaName(),
  } = {},
) {
  schemaName = validateSchemaName(schemaName);
  const schemaLiteral = schemaName.replaceAll("'", "''");
  const migrationHistoryTable = `${quoteSchemaIdentifier(schemaName)}.[PortalSchemaMigrations]`;
  const firstRun = await migrationRunner(pool, migrations, { schemaName });
  const secondRun = await migrationRunner(pool, migrations, { schemaName });
  if (secondRun.appliedVersions.length > 0) {
    throw new Error("SQL Server migration verification failed; the repeat run applied changes.");
  }

  const tableResult = await pool.request().query(`
    SELECT t.name AS ObjectName
    FROM sys.tables AS t
    INNER JOIN sys.schemas AS s ON s.schema_id = t.schema_id
    WHERE s.name = N'${schemaLiteral}'
      AND t.name IN (
        N'MemberProfiles',
        N'DirectoryMembers',
        N'Events',
        N'Opportunities',
        N'EventRegistrations',
        N'SavedOpportunities'
      )
  `);
  const indexResult = await pool.request().query(`
    SELECT i.name AS ObjectName
    FROM sys.indexes AS i
    INNER JOIN sys.tables AS t ON t.object_id = i.object_id
    INNER JOIN sys.schemas AS s ON s.schema_id = t.schema_id
    WHERE s.name = N'${schemaLiteral}'
      AND i.name IN (
        N'IX_DirectoryMembers_Location_Role',
        N'IX_Events_EventDate',
        N'IX_Opportunities_Type_Location',
        N'IX_Opportunities_Status_Deadline'
      )
  `);
  const migrationResult = await pool.request().query(`
    SELECT [Version], [Name], [Checksum]
    FROM ${migrationHistoryTable}
    ORDER BY [Version] ASC
  `);

  const existingTables = new Set(tableResult.recordset.map((row) => row.ObjectName));
  const existingIndexes = new Set(indexResult.recordset.map((row) => row.ObjectName));
  const missingTables = expectedTables.filter((name) => !existingTables.has(name));
  const missingIndexes = expectedIndexes.filter((name) => !existingIndexes.has(name));

  const recordedVersions = (migrationResult.recordset ?? []).map((row) => Number(row.Version));
  const expectedVersions = migrations.map((migration) => migration.version);
  const migrationHistoryMatches =
    recordedVersions.length === expectedVersions.length &&
    expectedVersions.every((version, index) => recordedVersions[index] === version);

  if (missingTables.length || missingIndexes.length || !migrationHistoryMatches) {
    const details = [
      missingTables.length ? `tables: ${missingTables.join(", ")}` : "",
      missingIndexes.length ? `indexes: ${missingIndexes.join(", ")}` : "",
      !migrationHistoryMatches
        ? `migration history: expected versions ${expectedVersions.join(", ")}, found ${recordedVersions.join(", ") || "none"}`
        : "",
    ]
      .filter(Boolean)
      .join("; ");
    throw new Error(`SQL Server schema verification failed; missing ${details}.`);
  }

  return {
    tableCount: expectedTables.length,
    indexCount: expectedIndexes.length,
    migrationCount: recordedVersions.length,
    migrationRuns: 2,
    appliedOnFirstRun: firstRun.appliedVersions,
  };
}
