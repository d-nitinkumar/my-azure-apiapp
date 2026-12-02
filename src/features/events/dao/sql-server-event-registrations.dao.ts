import sql from "mssql";
import { readAuthConfig, type AuthConfig } from "../../../config/auth";
import { getSqlServerPool } from "../../../database/sql-server-pool";
import type {
  EventRegistrationResult,
  EventRegistrationsDao,
} from "./event-registrations.dao";

type RegistrationRow = {
  Status: "REGISTERED" | "ALREADY_REGISTERED" | "REGISTRATION_CLOSED" | "EVENT_NOT_FOUND";
  RegisteredAt: Date | string | null;
  RegistrationCount: number;
  Attendees: number | null;
};

type SqlPoolProvider = (connectionString: string) => Promise<sql.ConnectionPool>;

function getTableName(config: AuthConfig, table: "Events" | "EventRegistrations"): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(config.schema)) {
    throw new Error("MSSQL_SCHEMA must be a valid SQL Server schema identifier.");
  }
  return `[${config.schema}].[${table}]`;
}

function mapStatus(status: RegistrationRow["Status"]): EventRegistrationResult["status"] {
  switch (status) {
    case "REGISTERED":
      return "registered";
    case "ALREADY_REGISTERED":
      return "already_registered";
    case "REGISTRATION_CLOSED":
      return "registration_closed";
    case "EVENT_NOT_FOUND":
      return "event_not_found";
  }
}

export class SqlServerEventRegistrationsDao implements EventRegistrationsDao {
  constructor(
    private readonly getConfig: () => AuthConfig = readAuthConfig,
    private readonly getPool: SqlPoolProvider = getSqlServerPool,
  ) {}

  async register(eventId: string, userId: string): Promise<EventRegistrationResult> {
    const config = this.getConfig();
    const result = await (await this.getPool(config.connectionString))
      .request()
      .input("EventId", sql.NVarChar(64), eventId)
      .input("UserId", sql.NVarChar(128), userId)
      .query<RegistrationRow>(`
        SET NOCOUNT ON;
        SET XACT_ABORT ON;
        DECLARE @EventFound BIT = 0;
        DECLARE @RegistrationEnabled BIT;
        DECLARE @Status NVARCHAR(32);
        DECLARE @RegisteredAt DATETIME2(3);
        DECLARE @RegistrationCount INT = 0;
        DECLARE @Attendees INT;

        BEGIN TRY
          BEGIN TRANSACTION;

          SELECT
            @EventFound = 1,
            @RegistrationEnabled = [RegistrationEnabled],
            @Attendees = [Attendees]
          FROM ${getTableName(config, "Events")} WITH (UPDLOCK, HOLDLOCK)
          WHERE [Id] = @EventId;

          IF @EventFound = 0
            SET @Status = N'EVENT_NOT_FOUND';
          ELSE IF @RegistrationEnabled = 0
            SET @Status = N'REGISTRATION_CLOSED';
          ELSE IF EXISTS (
            SELECT 1
            FROM ${getTableName(config, "EventRegistrations")} WITH (UPDLOCK, HOLDLOCK)
            WHERE [ClerkUserId] = @UserId AND [EventId] = @EventId
          )
            SET @Status = N'ALREADY_REGISTERED';
          ELSE
          BEGIN
            INSERT INTO ${getTableName(config, "EventRegistrations")} ([ClerkUserId], [EventId])
            VALUES (@UserId, @EventId);

            SELECT @RegisteredAt = [RegisteredAt]
            FROM ${getTableName(config, "EventRegistrations")}
            WHERE [ClerkUserId] = @UserId AND [EventId] = @EventId;

            UPDATE ${getTableName(config, "Events")}
            SET [Attendees] = [Attendees] + 1
            WHERE [Id] = @EventId;

            SELECT @Attendees = [Attendees]
            FROM ${getTableName(config, "Events")}
            WHERE [Id] = @EventId;

            SET @Status = N'REGISTERED';
          END;

          IF @EventFound = 1
            SELECT @RegistrationCount = COUNT(1)
            FROM ${getTableName(config, "EventRegistrations")}
            WHERE [EventId] = @EventId;

          COMMIT TRANSACTION;

          SELECT
            @Status AS [Status],
            @RegisteredAt AS [RegisteredAt],
            @RegistrationCount AS [RegistrationCount],
            @Attendees AS [Attendees];
        END TRY
        BEGIN CATCH
          IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
          THROW;
        END CATCH;
      `);

    const row = result.recordset[0];
    if (!row) throw new Error("The event registration transaction returned no result.");

    const status = mapStatus(row.Status);
    if (status !== "registered") return { status };
    if (!row.RegisteredAt) {
      throw new Error("The event registration was saved without a registration timestamp.");
    }

    return {
      status,
      registeredAt: row.RegisteredAt instanceof Date
        ? row.RegisteredAt.toISOString()
        : new Date(row.RegisteredAt).toISOString(),
      registrationCount: Number(row.RegistrationCount),
      attendees: Number(row.Attendees ?? 0),
    };
  }
}
