import sql from "mssql";

let poolPromise;

export function validateMssqlConnectionString(connectionString) {
  if (typeof connectionString !== "string" || connectionString.trim().length === 0) {
    throw new Error("MSSQL_CONNECTION_STRING is required to connect to SQL Server.");
  }

  const serverEntry = connectionString
    .split(";")
    .map((entry) => entry.trim())
    .find((entry) => /^(server|data source|address|addr|network address)\s*=/i.test(entry));
  const server = serverEntry?.slice(serverEntry.indexOf("=") + 1).trim();

  if (!server) {
    throw new Error(
      "MSSQL_CONNECTION_STRING must include a non-empty Server= value.",
    );
  }

  return connectionString.trim();
}

export async function createSqlPool({
  connectionString = process.env.MSSQL_CONNECTION_STRING,
  poolFactory = (value) => new sql.ConnectionPool(value),
} = {}) {
  const validatedConnectionString = validateMssqlConnectionString(connectionString);
  let pool;

  try {
    pool = poolFactory(validatedConnectionString);
  } catch (error) {
    throw new Error(
      "MSSQL_CONNECTION_STRING is not a valid SQL Server connection configuration.",
      { cause: error },
    );
  }

  try {
    await pool.connect();
    return pool;
  } catch (error) {
    try {
      await pool.close();
    } catch {
      // The pool may not have opened, so closing it is best-effort.
    }

    const code =
      error && typeof error === "object" && "code" in error
        ? error.code
        : undefined;
    const safeCode =
      typeof code === "string" && /^[A-Z0-9_]+$/i.test(code)
        ? ` (${code})`
        : "";
    throw new Error(
      `Unable to connect to SQL Server${safeCode}. Check MSSQL_CONNECTION_STRING and SQL Server availability.`,
      { cause: error },
    );
  }
}

export function getSqlPool() {
  if (!poolPromise) {
    poolPromise = createSqlPool().catch((error) => {
      poolPromise = undefined;
      throw error;
    });
  }

  return poolPromise;
}
