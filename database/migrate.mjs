import path from "node:path";
import { fileURLToPath } from "node:url";
import { getSqlPool } from "./connection.mjs";
import { loadMigrations } from "./migration-loader.mjs";
import { runMigrations } from "./migration-runner.mjs";
import { getConfiguredSchemaName } from "./schema-config.mjs";

const databaseDir = path.dirname(fileURLToPath(import.meta.url));
const schemaName = getConfiguredSchemaName();

let pool;
try {
  pool = await getSqlPool();
  const migrations = await loadMigrations(databaseDir, { schemaName });
  const result = await runMigrations(pool, migrations, { schemaName });
  const changeSummary =
    result.appliedVersions.length > 0
      ? `applied versions ${result.appliedVersions.join(", ")}`
      : "no pending versions";
  process.stdout.write(
    `SQL Server migrations are up to date at version ${result.currentVersion} in schema ${schemaName}; ${changeSummary}.\n`,
  );
} catch (error) {
  process.stderr.write(
    `SQL Server migration failed: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
} finally {
  await pool?.close();
}
