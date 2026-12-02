IF OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[MemberApplications]', N'U') IS NULL
  THROW 51030, 'MemberApplications is missing; apply earlier migrations before removing EmailNormalized.', 1;

IF EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE [name] = N'UX_MemberApplications_ActiveEmail'
    AND [object_id] = OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[MemberApplications]')
)
  DROP INDEX [UX_MemberApplications_ActiveEmail]
    ON [{{MSSQL_SCHEMA}}].[MemberApplications];

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[MemberApplications]', N'EmailNormalized') IS NOT NULL
  ALTER TABLE [{{MSSQL_SCHEMA}}].[MemberApplications]
    DROP COLUMN [EmailNormalized];
