import path from "node:path";
import { fileURLToPath } from "node:url";
import { getSqlPool } from "./connection.mjs";
import { loadMigrations } from "./migration-loader.mjs";
import { verifyPortalSchema } from "./schema-verifier.mjs";
import { getConfiguredSchemaName } from "./schema-config.mjs";

const databaseDir = path.dirname(fileURLToPath(import.meta.url));
const schemaName = getConfiguredSchemaName();

let pool;
try {
  pool = await getSqlPool();
  const migrations = await loadMigrations(databaseDir, { schemaName });
  const result = await verifyPortalSchema(pool, migrations, { schemaName });
  process.stdout.write(
    `SQL Server schema ${schemaName} verified: ${result.tableCount} tables, ${result.indexCount} indexes, and ${result.migrationCount} recorded versions; repeat run applied no changes.\n`,
  );
} catch (error) {
  process.stderr.write(
    `SQL Server verification failed: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
} finally {
  await pool?.close();
}
