import sql from "mssql";
import { readAuthConfig, type AuthConfig } from "../../../config/auth";
import { getSqlServerPool } from "../../../database/sql-server-pool";
import type { ProfileRecord, ProfilesDao } from "./profile.dao";

type ProfileDatabaseConfig = Pick<AuthConfig, "connectionString" | "schema">;
type SqlPoolProvider = (connectionString: string) => Promise<sql.ConnectionPool>;
type ProfileRow = {
  ClerkUserId: string;
  Name: string;
  Role: string;
  Location: string;
  Bio: string;
  InterestsJson: string;
  GraduationYear: number | null;
  AvatarUrl: string | null;
  Completion: number;
  Context: string | null;
};

const selectedColumns = `
  [ClerkUserId], [Name], [Role], [Location], [Bio], [InterestsJson],
  [GraduationYear], [AvatarUrl], [Completion], [Context]
`;
const outputColumns = `
  INSERTED.[ClerkUserId], INSERTED.[Name], INSERTED.[Role],
  INSERTED.[Location], INSERTED.[Bio], INSERTED.[InterestsJson],
  INSERTED.[GraduationYear], INSERTED.[AvatarUrl],
  INSERTED.[Completion], INSERTED.[Context]
`;

function getTableName(config: ProfileDatabaseConfig): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(config.schema)) {
    throw new Error("MSSQL_SCHEMA must be a valid SQL Server schema identifier.");
  }
  return `[${config.schema}].[MemberProfiles]`;
}

function mapProfile(row: ProfileRow): ProfileRecord {
  const interests: unknown = JSON.parse(row.InterestsJson);
  if (!Array.isArray(interests) || interests.some((item) => typeof item !== "string")) {
    throw new Error("The profile database contains invalid interests data.");
  }
  return {
    id: row.ClerkUserId,
    name: row.Name,
    role: row.Role,
    location: row.Location,
    bio: row.Bio,
    interests,
    graduationYear: row.GraduationYear == null ? null : Number(row.GraduationYear),
    avatarUrl: row.AvatarUrl,
    completion: Number(row.Completion),
    context: row.Context,
  };
}

function bindProfile(request: sql.Request, profile: ProfileRecord): sql.Request {
  return request
    .input("UserId", sql.NVarChar(128), profile.id)
    .input("Name", sql.NVarChar(160), profile.name)
    .input("Role", sql.NVarChar(100), profile.role)
    .input("Location", sql.NVarChar(160), profile.location)
    .input("Bio", sql.NVarChar(sql.MAX), profile.bio)
    .input("InterestsJson", sql.NVarChar(sql.MAX), JSON.stringify(profile.interests))
    .input("GraduationYear", sql.SmallInt, profile.graduationYear)
    .input("AvatarUrl", sql.NVarChar(2048), profile.avatarUrl)
    .input("Completion", sql.TinyInt, profile.completion)
    .input("Context", sql.NVarChar(240), profile.context);
}

export class SqlServerProfileDao implements ProfilesDao {
  constructor(
    private readonly getConfig: () => ProfileDatabaseConfig = readAuthConfig,
    private readonly getPool: SqlPoolProvider = getSqlServerPool,
  ) {}

  async getByUserId(userId: string): Promise<ProfileRecord | null> {
    const config = this.getConfig();
    const result = await (await this.getPool(config.connectionString))
      .request()
      .input("UserId", sql.NVarChar(128), userId)
      .query<ProfileRow>(`
        SELECT ${selectedColumns}
        FROM ${getTableName(config)}
        WHERE [ClerkUserId] = @UserId;
      `);
    const row = result.recordset[0];
    return row ? mapProfile(row) : null;
  }

  async createIfMissing(profile: ProfileRecord): Promise<ProfileRecord> {
    const config = this.getConfig();
    const table = getTableName(config);
    const request = bindProfile(
      (await this.getPool(config.connectionString)).request(),
      profile,
    );
    const result = await request.query<ProfileRow>(`
      SET NOCOUNT ON;
      IF NOT EXISTS (
        SELECT 1 FROM ${table} WITH (UPDLOCK, HOLDLOCK)
        WHERE [ClerkUserId] = @UserId
      )
      BEGIN
        INSERT INTO ${table}
          ([ClerkUserId], [Name], [Role], [Location], [Bio], [InterestsJson],
           [GraduationYear], [AvatarUrl], [Completion], [Context])
        VALUES
          (@UserId, @Name, @Role, @Location, @Bio, @InterestsJson,
           @GraduationYear, @AvatarUrl, @Completion, @Context);
      END;
      SELECT ${selectedColumns}
      FROM ${table}
      WHERE [ClerkUserId] = @UserId;
    `);
    const row = result.recordset[0];
    if (!row) throw new Error("The profile row could not be loaded from SQL Server.");
    return mapProfile(row);
  }

  async update(profile: ProfileRecord): Promise<ProfileRecord> {
    const config = this.getConfig();
    const request = bindProfile(
      (await this.getPool(config.connectionString)).request(),
      profile,
    );
    const result = await request.query<ProfileRow>(`
      UPDATE ${getTableName(config)}
      SET [Name] = @Name,
          [Role] = @Role,
          [Location] = @Location,
          [Bio] = @Bio,
          [InterestsJson] = @InterestsJson,
          [GraduationYear] = @GraduationYear,
          [AvatarUrl] = @AvatarUrl,
          [Completion] = @Completion,
          [Context] = @Context,
          [UpdatedAt] = SYSUTCDATETIME()
      OUTPUT ${outputColumns}
      WHERE [ClerkUserId] = @UserId;
    `);
    const row = result.recordset[0];
    if (!row) throw new Error("The profile could not be saved because its database row was not found.");
    return mapProfile(row);
  }
}
