import sql from "mssql";
import { readAuthConfig, type AuthConfig } from "../../../config/auth";
import { getSqlServerPool } from "../../../database/sql-server-pool";
import type { EventRecord, EventUpdateRecord, EventsDao, NewEventRecord } from "./events.dao";

type EventRow = {
  Id: string;
  Title: string;
  Type: string;
  EventDate: Date | string;
  EventTime: string;
  Location: string;
  IsVirtual: boolean;
  Description: string;
  Attendees: number;
  RegistrationCount: number;
  RegistrationEnabled: boolean;
  Accent: string | null;
};

type SqlPoolProvider = (connectionString: string) => Promise<sql.ConnectionPool>;

function getTableName(
  config: AuthConfig,
  table: "Events" | "EventRegistrations" = "Events",
): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(config.schema)) {
    throw new Error("MSSQL_SCHEMA must be a valid SQL Server schema identifier.");
  }
  return `[${config.schema}].[${table}]`;
}

function toRecord(row: EventRow): EventRecord {
  const date = row.EventDate instanceof Date
    ? row.EventDate.toISOString().slice(0, 10)
    : String(row.EventDate).slice(0, 10);
  return {
    id: row.Id,
    title: row.Title,
    type: row.Type,
    date,
    time: row.EventTime,
    location: row.Location,
    isVirtual: row.IsVirtual,
    description: row.Description,
    attendees: row.Attendees,
    registrationCount: row.RegistrationCount,
    registrationEnabled: row.RegistrationEnabled,
    accent: row.Accent,
  };
}

export class SqlServerEventsDao implements EventsDao {
  constructor(
    private readonly getConfig: () => AuthConfig = readAuthConfig,
    private readonly getPool: SqlPoolProvider = getSqlServerPool,
  ) {}

  async list(): Promise<EventRecord[]> {
    const config = this.getConfig();
    const result = await (await this.getPool(config.connectionString))
      .request()
      .query<EventRow>(`
        SELECT [Id], [Title], [Type], [EventDate], [EventTime], [Location],
                [IsVirtual], [Description], [Attendees], [RegistrationEnabled], [Accent],
                (SELECT COUNT(1)
                   FROM ${getTableName(config, "EventRegistrations")} AS [registration]
                  WHERE [registration].[EventId] = [event].[Id]) AS [RegistrationCount]
        FROM ${getTableName(config)} AS [event]
        ORDER BY [EventDate] ASC, [Title] ASC;
      `);

    return result.recordset.map(toRecord);
  }

  async getById(id: string): Promise<EventRecord | null> {
    const config = this.getConfig();
    const result = await (await this.getPool(config.connectionString))
      .request()
      .input("Id", sql.NVarChar(64), id)
      .query<EventRow>(`
        SELECT [Id], [Title], [Type], [EventDate], [EventTime], [Location],
                [IsVirtual], [Description], [Attendees], [RegistrationEnabled], [Accent],
                (SELECT COUNT(1)
                   FROM ${getTableName(config, "EventRegistrations")} AS [registration]
                  WHERE [registration].[EventId] = [event].[Id]) AS [RegistrationCount]
        FROM ${getTableName(config)} AS [event]
        WHERE [event].[Id] = @Id;
      `);

    const row = result.recordset[0];
    return row ? toRecord(row) : null;
  }

  async create(record: NewEventRecord, actor: string): Promise<EventRecord> {
    const config = this.getConfig();
    const result = await (await this.getPool(config.connectionString))
      .request()
      .input("Id", sql.NVarChar(64), record.id)
      .input("Title", sql.NVarChar(240), record.title)
      .input("Type", sql.NVarChar(100), record.type)
      .input("EventDate", sql.Date, new Date(`${record.date}T00:00:00.000Z`))
      .input("EventTime", sql.NVarChar(120), record.time)
      .input("Location", sql.NVarChar(240), record.location)
      .input("IsVirtual", sql.Bit, record.isVirtual)
      .input("Description", sql.NVarChar(sql.MAX), record.description)
      .input("RegistrationEnabled", sql.Bit, record.registrationEnabled)
      .input("Accent", sql.NVarChar(40), record.accent)
      .input("Actor", sql.NVarChar(320), actor)
      .query<EventRow>(`
        INSERT INTO ${getTableName(config)}
          ([Id], [Title], [Type], [EventDate], [EventTime], [Location],
           [IsVirtual], [Description], [RegistrationEnabled], [Accent], [CreatedBy], [UpdatedBy])
        OUTPUT INSERTED.[Id], INSERTED.[Title], INSERTED.[Type],
               INSERTED.[EventDate], INSERTED.[EventTime], INSERTED.[Location],
               INSERTED.[IsVirtual], INSERTED.[Description],
               INSERTED.[Attendees], INSERTED.[RegistrationEnabled], INSERTED.[Accent],
               CAST(0 AS INT) AS [RegistrationCount]
        VALUES
          (@Id, @Title, @Type, @EventDate, @EventTime, @Location,
           @IsVirtual, @Description, @RegistrationEnabled, @Accent, @Actor, @Actor);
      `);

    const created = result.recordset[0];
    if (!created) throw new Error("The event insert did not return the created event.");
    return toRecord(created);
  }

  async update(id: string, patch: EventUpdateRecord, actor: string): Promise<EventRecord | null> {
    const config = this.getConfig();
    const request = (await this.getPool(config.connectionString)).request().input("Id", sql.NVarChar(64), id);
    request.input("Actor", sql.NVarChar(320), actor);
    const assignments: string[] = [];
    const bind = (property: keyof EventUpdateRecord, column: string, type: sql.ISqlType, value: unknown) => {
      if (value === undefined) return;
      request.input(property, type, value);
      assignments.push(`[${column}] = @${property}`);
    };

    bind("title", "Title", sql.NVarChar(240), patch.title);
    bind("type", "Type", sql.NVarChar(100), patch.type);
    bind(
      "date",
      "EventDate",
      sql.Date(),
      patch.date === undefined ? undefined : new Date(`${patch.date}T00:00:00.000Z`),
    );
    bind("time", "EventTime", sql.NVarChar(120), patch.time);
    bind("location", "Location", sql.NVarChar(240), patch.location);
    bind("isVirtual", "IsVirtual", sql.Bit(), patch.isVirtual);
    bind("description", "Description", sql.NVarChar(sql.MAX), patch.description);
    bind("registrationEnabled", "RegistrationEnabled", sql.Bit(), patch.registrationEnabled);
    bind("accent", "Accent", sql.NVarChar(40), patch.accent);
    if (assignments.length === 0) throw new Error("An event update must include at least one field.");
    assignments.push("[UpdatedAt] = SYSUTCDATETIME()", "[UpdatedBy] = @Actor");

    const result = await request.query<EventRow>(`
      UPDATE ${getTableName(config)}
      SET ${assignments.join(", ")}
      OUTPUT INSERTED.[Id], INSERTED.[Title], INSERTED.[Type],
             INSERTED.[EventDate], INSERTED.[EventTime], INSERTED.[Location],
             INSERTED.[IsVirtual], INSERTED.[Description],
             INSERTED.[Attendees], INSERTED.[RegistrationEnabled], INSERTED.[Accent]
      WHERE [Id] = @Id;
    `);

    const updated = result.recordset[0];
    return updated ? this.getById(id) : null;
  }

  async delete(id: string): Promise<boolean> {
    const config = this.getConfig();
    const result = await (await this.getPool(config.connectionString))
      .request()
      .input("Id", sql.NVarChar(64), id)
      .query<{ Id: string }>(`
        DELETE FROM ${getTableName(config)}
        OUTPUT DELETED.[Id] AS [Id]
        WHERE [Id] = @Id;
      `);
    return result.recordset.length > 0;
  }
}
