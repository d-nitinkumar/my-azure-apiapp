IF OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[OpportunityApplications]', N'U') IS NULL
BEGIN
  CREATE TABLE [{{MSSQL_SCHEMA}}].[OpportunityApplications] (
    [OpportunityId] NVARCHAR(64) NOT NULL,
    [ApplicationUserId] BIGINT NOT NULL,
    [AppliedAt] DATETIME2(3) NOT NULL
      CONSTRAINT [DF_OpportunityApplications_AppliedAt] DEFAULT SYSUTCDATETIME(),
    CONSTRAINT [PK_OpportunityApplications]
      PRIMARY KEY ([OpportunityId], [ApplicationUserId])
  );
END;

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE [name] = N'IX_OpportunityApplications_Opportunity_AppliedAt'
    AND [object_id] = OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[OpportunityApplications]')
)
  CREATE INDEX [IX_OpportunityApplications_Opportunity_AppliedAt]
    ON [{{MSSQL_SCHEMA}}].[OpportunityApplications]([OpportunityId], [AppliedAt] DESC);
