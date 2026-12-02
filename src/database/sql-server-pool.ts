import sql from "mssql";

const pools = new Map<string, Promise<sql.ConnectionPool>>();

export function getSqlServerPool(connectionString: string): Promise<sql.ConnectionPool> {
  const existingPool = pools.get(connectionString);
  if (existingPool) return existingPool;

  const pool = new sql.ConnectionPool(connectionString).connect().catch((error: unknown) => {
    pools.delete(connectionString);
    throw error;
  });
  pools.set(connectionString, pool);
  return pool;
}
