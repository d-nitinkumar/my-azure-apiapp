IF OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[Events]', N'U') IS NULL
  THROW 51060, 'Events is missing; apply the baseline schema before adding event audit metadata.', 1;

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[Events]', N'CreatedAt') IS NULL
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Events]
    ADD [CreatedAt] DATETIME2(3) NOT NULL
      CONSTRAINT [DF_Events_CreatedAt] DEFAULT SYSUTCDATETIME();');

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[Events]', N'CreatedBy') IS NULL
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Events] ADD [CreatedBy] NVARCHAR(320) NULL;');

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[Events]', N'UpdatedAt') IS NULL
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Events]
    ADD [UpdatedAt] DATETIME2(3) NOT NULL
      CONSTRAINT [DF_Events_UpdatedAt] DEFAULT SYSUTCDATETIME();');

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[Events]', N'UpdatedBy') IS NULL
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Events] ADD [UpdatedBy] NVARCHAR(320) NULL;');

IF OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[EventRegistrations]', N'U') IS NULL
  THROW 51061, 'EventRegistrations is missing; apply the baseline schema before adding its event index.', 1;

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE [name] = N'IX_EventRegistrations_EventId'
    AND [object_id] = OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[EventRegistrations]')
)
  CREATE INDEX [IX_EventRegistrations_EventId]
    ON [{{MSSQL_SCHEMA}}].[EventRegistrations] ([EventId]);
