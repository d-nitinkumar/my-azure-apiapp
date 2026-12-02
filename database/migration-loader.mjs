import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import {
  getConfiguredSchemaName,
  replaceBaselineSchema,
  validateSchemaName,
} from "./schema-config.mjs";

const migrationFilenamePattern = /^(\d{4,})_([a-z0-9][a-z0-9_-]*)\.sql$/i;

export async function loadMigrations(
  databaseDir,
  { schemaName = getConfiguredSchemaName() } = {},
) {
  const configuredSchema = validateSchemaName(schemaName);
  const initialSchema = await readFile(path.join(databaseDir, "schema.sql"), "utf8");
  const migrationsDir = path.join(databaseDir, "migrations");
  let migrationFiles = [];

  try {
    migrationFiles = await readdir(migrationsDir, { withFileTypes: true });
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }

  const migrations = [
    {
      version: 1,
      name: "initial-schema",
      sql: replaceBaselineSchema(initialSchema, configuredSchema),
      checksumSource: initialSchema,
      filename: "schema.sql",
    },
  ];

  for (const entry of migrationFiles) {
    if (!entry.isFile()) continue;
    if (path.extname(entry.name).toLowerCase() !== ".sql") continue;

    const match = migrationFilenamePattern.exec(entry.name);
    if (!match) {
      throw new Error(
        `Invalid SQL migration filename "${entry.name}"; use NNNN_short_description.sql.`,
      );
    }

    const version = Number(match[1]);
    if (version < 2) {
      throw new Error("Migration version 1 is reserved for database/schema.sql.");
    }

    const checksumSource = await readFile(path.join(migrationsDir, entry.name), "utf8");
    migrations.push({
      version,
      name: match[2],
      sql: checksumSource.replaceAll("{{MSSQL_SCHEMA}}", configuredSchema),
      checksumSource,
      filename: entry.name,
    });
  }

  return migrations.sort((left, right) => left.version - right.version);
}
