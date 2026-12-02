IF OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[Events]', N'U') IS NULL
  THROW 51050, 'Events is missing; apply the baseline schema before adding event management fields.', 1;

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[Events]', N'RegistrationEnabled') IS NULL
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Events]
    ADD [RegistrationEnabled] BIT NOT NULL
      CONSTRAINT [DF_Events_RegistrationEnabled] DEFAULT (1);');
