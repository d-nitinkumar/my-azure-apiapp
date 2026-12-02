IF OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[MemberApplications]', N'U') IS NULL
BEGIN
  CREATE TABLE [{{MSSQL_SCHEMA}}].[MemberApplications] (
    [Id] BIGINT IDENTITY(1,1) NOT NULL
      CONSTRAINT [PK_MemberApplications] PRIMARY KEY,
    [Email] NVARCHAR(320) NOT NULL,
    [EmailNormalized] NVARCHAR(320) NOT NULL,
    [FirstName] NVARCHAR(120) NOT NULL,
    [LastName] NVARCHAR(120) NOT NULL,
    [MobileNumber] NVARCHAR(40) NOT NULL,
    [OrganizationName] NVARCHAR(200) NOT NULL,
    [TermsAcceptedAt] DATETIME2(3) NOT NULL,
    [ApprovalStatus] NVARCHAR(20) NOT NULL
      CONSTRAINT [DF_MemberApplications_ApprovalStatus] DEFAULT (N'PENDING'),
    [ProvisioningStatus] NVARCHAR(20) NOT NULL
      CONSTRAINT [DF_MemberApplications_ProvisioningStatus] DEFAULT (N'NOT_STARTED'),
    [ExternalObjectId] NVARCHAR(100) NULL,
    [ApplicationUserId] BIGINT NULL,
    [ReviewedBy] BIGINT NULL,
    [ReviewedAt] DATETIME2(3) NULL,
    [RejectionReason] NVARCHAR(1000) NULL,
    [CreatedAt] DATETIME2(3) NOT NULL
      CONSTRAINT [DF_MemberApplications_CreatedAt] DEFAULT (SYSUTCDATETIME()),
    [UpdatedAt] DATETIME2(3) NOT NULL
      CONSTRAINT [DF_MemberApplications_UpdatedAt] DEFAULT (SYSUTCDATETIME()),
    CONSTRAINT [CK_MemberApplications_ApprovalStatus]
      CHECK ([ApprovalStatus] IN (N'PENDING', N'APPROVED', N'REJECTED', N'SUSPENDED')),
    CONSTRAINT [CK_MemberApplications_ProvisioningStatus]
      CHECK ([ProvisioningStatus] IN (N'NOT_STARTED', N'IN_PROGRESS', N'FAILED', N'COMPLETED')),
    CONSTRAINT [FK_MemberApplications_ProvisionedUser]
      FOREIGN KEY ([ApplicationUserId]) REFERENCES [{{MSSQL_SCHEMA}}].[ApplicationUsers]([Id]),
    CONSTRAINT [FK_MemberApplications_Reviewer]
      FOREIGN KEY ([ReviewedBy]) REFERENCES [{{MSSQL_SCHEMA}}].[ApplicationUsers]([Id])
  );
END;

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE [name] = N'UX_MemberApplications_ActiveEmail'
    AND [object_id] = OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[MemberApplications]')
)
  CREATE UNIQUE INDEX [UX_MemberApplications_ActiveEmail]
    ON [{{MSSQL_SCHEMA}}].[MemberApplications]([EmailNormalized])
    WHERE [ApprovalStatus] <> N'REJECTED';

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE [name] = N'UX_MemberApplications_ExternalObjectId'
    AND [object_id] = OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[MemberApplications]')
)
  CREATE UNIQUE INDEX [UX_MemberApplications_ExternalObjectId]
    ON [{{MSSQL_SCHEMA}}].[MemberApplications]([ExternalObjectId])
    WHERE [ExternalObjectId] IS NOT NULL;

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE [name] = N'UX_MemberApplications_ApplicationUserId'
    AND [object_id] = OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[MemberApplications]')
)
  CREATE UNIQUE INDEX [UX_MemberApplications_ApplicationUserId]
    ON [{{MSSQL_SCHEMA}}].[MemberApplications]([ApplicationUserId])
    WHERE [ApplicationUserId] IS NOT NULL;

IF OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[MemberApplicationApprovalHistory]', N'U') IS NULL
BEGIN
  CREATE TABLE [{{MSSQL_SCHEMA}}].[MemberApplicationApprovalHistory] (
    [Id] BIGINT IDENTITY(1,1) NOT NULL
      CONSTRAINT [PK_MemberApplicationApprovalHistory] PRIMARY KEY,
    [MemberApplicationId] BIGINT NOT NULL,
    [ActorUserId] BIGINT NULL,
    [Action] NVARCHAR(30) NOT NULL,
    [PreviousStatus] NVARCHAR(20) NULL,
    [NewStatus] NVARCHAR(20) NULL,
    [Reason] NVARCHAR(1000) NULL,
    [OccurredAt] DATETIME2(3) NOT NULL
      CONSTRAINT [DF_MemberApplicationApprovalHistory_OccurredAt] DEFAULT (SYSUTCDATETIME()),
    CONSTRAINT [FK_MemberApplicationApprovalHistory_Application]
      FOREIGN KEY ([MemberApplicationId]) REFERENCES [{{MSSQL_SCHEMA}}].[MemberApplications]([Id]),
    CONSTRAINT [FK_MemberApplicationApprovalHistory_Actor]
      FOREIGN KEY ([ActorUserId]) REFERENCES [{{MSSQL_SCHEMA}}].[ApplicationUsers]([Id])
  );
  CREATE INDEX [IX_MemberApplicationApprovalHistory_Application]
    ON [{{MSSQL_SCHEMA}}].[MemberApplicationApprovalHistory]
      ([MemberApplicationId], [OccurredAt] DESC);
END;
