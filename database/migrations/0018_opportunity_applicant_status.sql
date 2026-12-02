IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[OpportunityApplications]', N'Status') IS NULL
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[OpportunityApplications]
    ADD [Status] NVARCHAR(20) NOT NULL
      CONSTRAINT [DF_OpportunityApplications_Status] DEFAULT N''APPLIED'';');

IF NOT EXISTS (
  SELECT 1 FROM sys.check_constraints
  WHERE [name] = N'CK_OpportunityApplications_Status'
    AND [parent_object_id] = OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[OpportunityApplications]')
)
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[OpportunityApplications]
    ADD CONSTRAINT [CK_OpportunityApplications_Status]
      CHECK ([Status] IN (N''APPLIED'', N''REVIEWING'', N''SHORTLISTED'', N''REJECTED''));');
