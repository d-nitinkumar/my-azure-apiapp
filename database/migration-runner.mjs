import { createHash } from "node:crypto";
import sql from "mssql";
import {
  getConfiguredSchemaName,
  quoteSchemaIdentifier,
  validateSchemaName,
} from "./schema-config.mjs";

const migrationHistoryTableName = "PortalSchemaMigrations";
const knownLegacyMigrationChecksums = new Map([
  [
    13,
    {
      name: "allow_direct_provider_signin",
      checksums: new Set([
        "228315cd92013f37201c9ff36bb71c9bb651dac611f4588d51f113cbcb8d821d",
        "2f1ad5a54c788210fec3143789674a36c0bf88d065b542b3f2339f31210edcd9",
      ]),
    },
  ],
]);

function acquireMigrationLockSql(schemaName) {
  const lockResource = `JKCF_PortalSchemaMigrations:${schemaName}`;
  return `
  DECLARE @LockResult INT;
  EXEC @LockResult = sys.sp_getapplock
    @Resource = N'${lockResource}',
    @LockMode = N'Exclusive',
    @LockOwner = N'Transaction',
    @LockTimeout = 60000;
  IF @LockResult < 0
    THROW 51000, 'Could not acquire the portal schema migration lock.', 1;
`;
}

function migrationHistoryBootstrapSql(schemaName) {
  const quotedSchema = quoteSchemaIdentifier(schemaName);
  const tableName = `${quotedSchema}.[${migrationHistoryTableName}]`;
  const objectName = `${quotedSchema}.[${migrationHistoryTableName}]`;
  const legacyHistoryHandling =
    schemaName === "dbo"
      ? ""
      : `
  IF EXISTS (
    SELECT 1
    FROM sys.tables AS t
    INNER JOIN sys.schemas AS s ON s.schema_id = t.schema_id
    WHERE t.name = N'${migrationHistoryTableName}'
      AND s.name NOT IN (N'dbo', N'${schemaName}')
  )
    THROW 51003, 'MSSQL_SCHEMA does not match the schema containing portal migration history.', 1;

  IF OBJECT_ID(N'${objectName}', N'U') IS NOT NULL
     AND OBJECT_ID(N'dbo.${migrationHistoryTableName}', N'U') IS NOT NULL
    THROW 51004, 'Portal migration history exists in both dbo and MSSQL_SCHEMA; manual review is required.', 1;

  IF OBJECT_ID(N'${objectName}', N'U') IS NULL
     AND OBJECT_ID(N'dbo.${migrationHistoryTableName}', N'U') IS NOT NULL
    ALTER SCHEMA ${quotedSchema} TRANSFER [dbo].[${migrationHistoryTableName}];
`;

  return `
  IF SCHEMA_ID(N'${schemaName}') IS NULL
  BEGIN
    EXEC(N'CREATE SCHEMA ${quotedSchema}');
  END;

  ${legacyHistoryHandling}

  IF OBJECT_ID(N'${objectName}', N'U') IS NULL
  BEGIN
    CREATE TABLE ${tableName} (
      Version INT NOT NULL CONSTRAINT PK_PortalSchemaMigrations PRIMARY KEY,
      Name NVARCHAR(200) NOT NULL,
      Checksum CHAR(64) NOT NULL,
      AppliedAt DATETIME2(3) NOT NULL
        CONSTRAINT DF_PortalSchemaMigrations_AppliedAt DEFAULT SYSUTCDATETIME()
    );
  END;
`;
}

function rawMigrationChecksum(source) {
  return createHash("sha256").update(source, "utf8").digest("hex");
}

function normalizeMigrationLineEndings(source) {
  return source.replace(/\r\n?/g, "\n");
}

function acceptedMigrationChecksums(source) {
  const normalized = normalizeMigrationLineEndings(source);
  return new Set([
    rawMigrationChecksum(source),
    rawMigrationChecksum(normalized),
    rawMigrationChecksum(normalized.replace(/\n/g, "\r\n")),
  ]);
}

export function migrationChecksum(source) {
  return rawMigrationChecksum(normalizeMigrationLineEndings(source));
}

export function validateMigrations(migrations) {
  if (!Array.isArray(migrations) || migrations.length === 0) {
    throw new Error("At least the version 1 baseline migration is required.");
  }

  const ordered = [...migrations].sort((left, right) => left.version - right.version);
  const names = new Set();

  ordered.forEach((migration, index) => {
    const expectedVersion = index + 1;
    if (!Number.isInteger(migration.version) || migration.version !== expectedVersion) {
      throw new Error(
        `Migration versions must be contiguous starting at 1; expected ${expectedVersion}.`,
      );
    }
    if (typeof migration.name !== "string" || !migration.name.trim() || migration.name.length > 200) {
      throw new Error(`Migration ${expectedVersion} must have a name of 1 to 200 characters.`);
    }
    if (names.has(migration.name)) {
      throw new Error(`Duplicate SQL migration name "${migration.name}".`);
    }
    if (typeof migration.sql !== "string" || migration.sql.trim().length === 0) {
      throw new Error(`Migration ${expectedVersion} (${migration.name}) has no SQL.`);
    }
    names.add(migration.name);
  });

  return ordered.map((migration) => ({
    ...migration,
    checksum: migrationChecksum(migration.checksumSource ?? migration.sql),
  }));
}

export async function runMigrations(
  pool,
  migrations,
  {
    transactionFactory = (connectionPool) => new sql.Transaction(connectionPool),
    requestFactory = (transaction) => new sql.Request(transaction),
    schemaName = getConfiguredSchemaName(),
  } = {},
) {
  schemaName = validateSchemaName(schemaName);
  const migrationHistoryTable = `${quoteSchemaIdentifier(schemaName)}.[${migrationHistoryTableName}]`;
  const ordered = validateMigrations(migrations);
  const transaction = transactionFactory(pool);
  let transactionStarted = false;

  try {
    await transaction.begin();
    transactionStarted = true;

    await requestFactory(transaction).query(acquireMigrationLockSql(schemaName));
    await requestFactory(transaction).batch(migrationHistoryBootstrapSql(schemaName));

    const historyResult = await requestFactory(transaction).query(
      `SELECT [Version], [Name], [Checksum] FROM ${migrationHistoryTable} ORDER BY [Version] ASC`,
    );
    const historyRows = historyResult.recordset ?? [];
    const historyByVersion = new Map();

    for (const row of historyRows) {
      const version = Number(row.Version);
      if (historyByVersion.has(version)) {
        throw new Error(`SQL Server migration history contains duplicate version ${version}.`);
      }
      const migration = ordered.find((candidate) => candidate.version === version);
      if (!migration) {
        throw new Error(
          `SQL Server migration history contains version ${version}, which is missing from the application.`,
        );
      }
      const source = migration.checksumSource ?? migration.sql;
      const appliedChecksum = String(row.Checksum).trim();
      const matchesCurrentMigration =
        row.Name === migration.name && acceptedMigrationChecksums(source).has(appliedChecksum);
      const legacyMigration = knownLegacyMigrationChecksums.get(version);
      const matchesKnownLegacyMigration =
        legacyMigration?.name === row.Name &&
        legacyMigration.checksums.has(appliedChecksum);
      if (!matchesCurrentMigration && !matchesKnownLegacyMigration) {
        throw new Error(
          `Applied migration ${version} (${row.Name}) differs from the checked-in migration; add a new version instead of editing it.`,
        );
      }
      historyByVersion.set(version, row);
    }

    const recordedVersions = [...historyByVersion.keys()].sort((left, right) => left - right);
    recordedVersions.forEach((version, index) => {
      const expectedVersion = index + 1;
      if (version !== expectedVersion) {
        throw new Error(
          `SQL Server migration history is missing version ${expectedVersion} before version ${version}.`,
        );
      }
    });

    const appliedVersions = [];
    const skippedVersions = [];

    for (const migration of ordered) {
      if (historyByVersion.has(migration.version)) {
        skippedVersions.push(migration.version);
        continue;
      }

      await requestFactory(transaction).batch(migration.sql);
      await requestFactory(transaction)
        .input("version", migration.version)
        .input("name", migration.name)
        .input("checksum", migration.checksum)
        .query(`
          INSERT INTO ${migrationHistoryTable} ([Version], [Name], [Checksum])
          VALUES (@version, @name, @checksum);
        `);
      appliedVersions.push(migration.version);
    }

    await transaction.commit();
    transactionStarted = false;

    return {
      appliedVersions,
      skippedVersions,
      currentVersion: ordered.at(-1).version,
    };
  } catch (error) {
    if (transactionStarted) {
      try {
        await transaction.rollback();
      } catch {
        // Preserve the migration error if SQL Server has already aborted the transaction.
      }
    }
    throw error;
  }
}
