-- Repair older ApplicationUsers tables created before IsActive was present.
-- Existing suspended accounts remain inactive; all other rows default active.
IF OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[ApplicationUsers]', N'U') IS NULL
  THROW 51020, 'ApplicationUsers is missing; apply the earlier auth migration before this migration.', 1;

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[ApplicationUsers]', N'IsActive') IS NULL
BEGIN
  ALTER TABLE [{{MSSQL_SCHEMA}}].[ApplicationUsers]
    ADD [IsActive] BIT NOT NULL
      CONSTRAINT [DF_ApplicationUsers_IsActive_v4] DEFAULT (1) WITH VALUES;
END;

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[ApplicationUsers]', N'ApprovalStatus') IS NOT NULL
BEGIN
  UPDATE [{{MSSQL_SCHEMA}}].[ApplicationUsers]
  SET [IsActive] = 0
  WHERE [ApprovalStatus] = N'SUSPENDED';
END;
