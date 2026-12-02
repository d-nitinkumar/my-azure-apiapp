IF OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[MemberApplicationResponseTokens]', N'U') IS NULL
BEGIN
  CREATE TABLE [{{MSSQL_SCHEMA}}].[MemberApplicationResponseTokens] (
    [TokenHash] CHAR(64) NOT NULL
      CONSTRAINT [PK_MemberApplicationResponseTokens] PRIMARY KEY,
    [MemberApplicationId] BIGINT NOT NULL,
    [RequestHistoryId] BIGINT NOT NULL,
    [ExpiresAt] DATETIME2(3) NOT NULL,
    [ConsumedAt] DATETIME2(3) NULL,
    [CreatedAt] DATETIME2(3) NOT NULL
      CONSTRAINT [DF_MemberApplicationResponseTokens_CreatedAt] DEFAULT (SYSUTCDATETIME()),
    CONSTRAINT [FK_MemberApplicationResponseTokens_Application]
      FOREIGN KEY ([MemberApplicationId])
      REFERENCES [{{MSSQL_SCHEMA}}].[MemberApplications]([Id]),
    CONSTRAINT [FK_MemberApplicationResponseTokens_RequestHistory]
      FOREIGN KEY ([RequestHistoryId])
      REFERENCES [{{MSSQL_SCHEMA}}].[MemberApplicationApprovalHistory]([Id])
  );

  CREATE INDEX [IX_MemberApplicationResponseTokens_Application]
    ON [{{MSSQL_SCHEMA}}].[MemberApplicationResponseTokens]
      ([MemberApplicationId], [ExpiresAt]);
END;

ALTER TABLE [{{MSSQL_SCHEMA}}].[MemberApplicationApprovalHistory]
  ALTER COLUMN [Reason] NVARCHAR(MAX) NULL;
