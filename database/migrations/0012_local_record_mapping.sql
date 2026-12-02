IF OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[local_record]', N'U') IS NULL
BEGIN
  CREATE TABLE [{{MSSQL_SCHEMA}}].[local_record] (
    [id] BIGINT IDENTITY(1,1) NOT NULL
      CONSTRAINT [PK_local_record] PRIMARY KEY,
    [first_name] NVARCHAR(120) NOT NULL,
    [last_name] NVARCHAR(120) NOT NULL,
    [email] NVARCHAR(320) NOT NULL,
    [organization_name] NVARCHAR(200) NOT NULL,
    [email_normalized] AS LOWER(LTRIM(RTRIM([email]))) PERSISTED
  );
END;

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE [name] = N'UX_local_record_email_normalized'
    AND [object_id] = OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[local_record]')
)
  EXEC(N'CREATE UNIQUE INDEX [UX_local_record_email_normalized]
    ON [{{MSSQL_SCHEMA}}].[local_record]([email_normalized]);');

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[MemberApplications]', N'LocalRecordId') IS NULL
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[MemberApplications] ADD [LocalRecordId] BIGINT NULL;');

-- Defer DDL binding: SQL Server compiles a migration batch before evaluating these guards.
IF NOT EXISTS (
  SELECT 1 FROM sys.foreign_keys
  WHERE [name] = N'FK_MemberApplications_local_record'
    AND [parent_object_id] = OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[MemberApplications]')
)
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[MemberApplications]
    ADD CONSTRAINT [FK_MemberApplications_local_record]
      FOREIGN KEY ([LocalRecordId]) REFERENCES [{{MSSQL_SCHEMA}}].[local_record]([id]);');

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE [name] = N'UX_MemberApplications_LocalRecordId'
    AND [object_id] = OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[MemberApplications]')
)
  EXEC(N'CREATE UNIQUE INDEX [UX_MemberApplications_LocalRecordId]
    ON [{{MSSQL_SCHEMA}}].[MemberApplications]([LocalRecordId])
    WHERE [LocalRecordId] IS NOT NULL;');
