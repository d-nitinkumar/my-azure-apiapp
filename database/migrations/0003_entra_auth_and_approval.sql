-- Additive auth migration. Existing portal tables and identity columns remain
-- untouched so existing records can be reconciled without data loss.
IF OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[ApplicationUsers]', N'U') IS NULL
BEGIN
  CREATE TABLE [{{MSSQL_SCHEMA}}].[ApplicationUsers] (
    [Id] BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_ApplicationUsers] PRIMARY KEY,
    [IdentityProvider] NVARCHAR(40) NOT NULL,
    [IdentityIssuer] NVARCHAR(500) NOT NULL,
    [TenantId] NVARCHAR(100) NOT NULL,
    [ObjectId] NVARCHAR(100) NULL,
    [SubjectId] NVARCHAR(255) NOT NULL,
    [UserType] NVARCHAR(20) NOT NULL,
    [ApplicationRole] NVARCHAR(30) NULL,
    [ApprovalStatus] NVARCHAR(20) NOT NULL,
    [Email] NVARCHAR(320) NULL,
    [FirstName] NVARCHAR(120) NULL,
    [LastName] NVARCHAR(120) NULL,
    [MobileNumber] NVARCHAR(40) NULL,
    [OrganizationName] NVARCHAR(200) NULL,
    [TermsAcceptedAt] DATETIME2(3) NULL,
    [RegistrationComplete] BIT NOT NULL CONSTRAINT [DF_ApplicationUsers_RegistrationComplete] DEFAULT (0),
    [IsActive] BIT NOT NULL CONSTRAINT [DF_ApplicationUsers_IsActive] DEFAULT (1),
    [ReviewedBy] BIGINT NULL,
    [ReviewedAt] DATETIME2(3) NULL,
    [RejectionReason] NVARCHAR(1000) NULL,
    [CreatedAt] DATETIME2(3) NOT NULL CONSTRAINT [DF_ApplicationUsers_CreatedAt] DEFAULT (SYSUTCDATETIME()),
    [UpdatedAt] DATETIME2(3) NOT NULL CONSTRAINT [DF_ApplicationUsers_UpdatedAt] DEFAULT (SYSUTCDATETIME()),
    [LastLoginAt] DATETIME2(3) NULL,
    CONSTRAINT [UQ_ApplicationUsers_EntraIdentity]
      UNIQUE ([IdentityProvider], [IdentityIssuer], [SubjectId]),
    CONSTRAINT [CK_ApplicationUsers_UserType]
      CHECK ([UserType] IN (N'EXTERNAL', N'INTERNAL')),
    CONSTRAINT [CK_ApplicationUsers_ApprovalStatus]
      CHECK ([ApprovalStatus] IN (N'PENDING', N'APPROVED', N'REJECTED', N'SUSPENDED')),
    CONSTRAINT [CK_ApplicationUsers_ApplicationRole]
      CHECK ([ApplicationRole] IS NULL OR [ApplicationRole] IN
        (N'SUPER_ADMIN', N'ADMIN', N'REVIEWER', N'SUPPORT')),
    CONSTRAINT [CK_ApplicationUsers_RoleScope]
      CHECK ([UserType] = N'INTERNAL' OR [ApplicationRole] IS NULL),
    CONSTRAINT [FK_ApplicationUsers_Reviewer]
      FOREIGN KEY ([ReviewedBy]) REFERENCES [{{MSSQL_SCHEMA}}].[ApplicationUsers]([Id])
  );
END;

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE [name] = N'IX_ApplicationUsers_ApprovalStatus'
    AND [object_id] = OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[ApplicationUsers]')
)
  CREATE INDEX [IX_ApplicationUsers_ApprovalStatus]
    ON [{{MSSQL_SCHEMA}}].[ApplicationUsers]([UserType], [ApprovalStatus], [CreatedAt]);

IF OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[AuthTransactions]', N'U') IS NULL
BEGIN
  CREATE TABLE [{{MSSQL_SCHEMA}}].[AuthTransactions] (
    [StateHash] CHAR(64) NOT NULL CONSTRAINT [PK_AuthTransactions] PRIMARY KEY,
    [Flow] NVARCHAR(20) NOT NULL,
    [CodeVerifier] NVARCHAR(256) NOT NULL,
    [Nonce] NVARCHAR(256) NOT NULL,
    [RedirectUri] NVARCHAR(1000) NOT NULL,
    [ExpiresAt] DATETIME2(3) NOT NULL,
    [CreatedAt] DATETIME2(3) NOT NULL CONSTRAINT [DF_AuthTransactions_CreatedAt] DEFAULT (SYSUTCDATETIME()),
    CONSTRAINT [CK_AuthTransactions_Flow]
      CHECK ([Flow] IN (N'customer', N'workforce', N'register'))
  );
END;

IF OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[AuthSessions]', N'U') IS NULL
BEGIN
  CREATE TABLE [{{MSSQL_SCHEMA}}].[AuthSessions] (
    [SessionIdHash] CHAR(64) NOT NULL CONSTRAINT [PK_AuthSessions] PRIMARY KEY,
    [ApplicationUserId] BIGINT NOT NULL,
    [TokenBundleCiphertext] VARBINARY(MAX) NOT NULL,
    [TokenBundleNonce] VARBINARY(12) NOT NULL,
    [TokenBundleAuthTag] VARBINARY(16) NOT NULL,
    [ExpiresAt] DATETIME2(3) NOT NULL,
    [CreatedAt] DATETIME2(3) NOT NULL CONSTRAINT [DF_AuthSessions_CreatedAt] DEFAULT (SYSUTCDATETIME()),
    [LastSeenAt] DATETIME2(3) NOT NULL CONSTRAINT [DF_AuthSessions_LastSeenAt] DEFAULT (SYSUTCDATETIME()),
    [RevokedAt] DATETIME2(3) NULL,
    CONSTRAINT [FK_AuthSessions_ApplicationUser]
      FOREIGN KEY ([ApplicationUserId]) REFERENCES [{{MSSQL_SCHEMA}}].[ApplicationUsers]([Id])
  );
  CREATE INDEX [IX_AuthSessions_ExpiresAt]
    ON [{{MSSQL_SCHEMA}}].[AuthSessions]([ExpiresAt])
    INCLUDE ([RevokedAt]);
END;

IF OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[RegistrationApprovalHistory]', N'U') IS NULL
BEGIN
  CREATE TABLE [{{MSSQL_SCHEMA}}].[RegistrationApprovalHistory] (
    [Id] BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT [PK_RegistrationApprovalHistory] PRIMARY KEY,
    [ApplicationUserId] BIGINT NOT NULL,
    [ActorUserId] BIGINT NULL,
    [Action] NVARCHAR(30) NOT NULL,
    [PreviousStatus] NVARCHAR(20) NULL,
    [NewStatus] NVARCHAR(20) NULL,
    [PreviousRole] NVARCHAR(30) NULL,
    [NewRole] NVARCHAR(30) NULL,
    [Reason] NVARCHAR(1000) NULL,
    [OccurredAt] DATETIME2(3) NOT NULL CONSTRAINT [DF_RegistrationApprovalHistory_OccurredAt] DEFAULT (SYSUTCDATETIME()),
    CONSTRAINT [FK_RegistrationApprovalHistory_User]
      FOREIGN KEY ([ApplicationUserId]) REFERENCES [{{MSSQL_SCHEMA}}].[ApplicationUsers]([Id]),
    CONSTRAINT [FK_RegistrationApprovalHistory_Actor]
      FOREIGN KEY ([ActorUserId]) REFERENCES [{{MSSQL_SCHEMA}}].[ApplicationUsers]([Id])
  );
  CREATE INDEX [IX_RegistrationApprovalHistory_User]
    ON [{{MSSQL_SCHEMA}}].[RegistrationApprovalHistory]([ApplicationUserId], [OccurredAt] DESC);
END;

-- Retain a deliberate crosswalk for records still keyed by the immutable
-- Clerk-era schema. No identity is linked automatically by matching email.
IF OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[LegacyIdentityMappings]', N'U') IS NULL
BEGIN
  CREATE TABLE [{{MSSQL_SCHEMA}}].[LegacyIdentityMappings] (
    [LegacyProvider] NVARCHAR(40) NOT NULL,
    [LegacySubjectId] NVARCHAR(255) NOT NULL,
    [ApplicationUserId] BIGINT NULL,
    [MappedByUserId] BIGINT NULL,
    [MappedAt] DATETIME2(3) NULL,
    [CreatedAt] DATETIME2(3) NOT NULL CONSTRAINT [DF_LegacyIdentityMappings_CreatedAt] DEFAULT (SYSUTCDATETIME()),
    CONSTRAINT [PK_LegacyIdentityMappings] PRIMARY KEY ([LegacyProvider], [LegacySubjectId]),
    CONSTRAINT [FK_LegacyIdentityMappings_ApplicationUser]
      FOREIGN KEY ([ApplicationUserId]) REFERENCES [{{MSSQL_SCHEMA}}].[ApplicationUsers]([Id]),
    CONSTRAINT [FK_LegacyIdentityMappings_MappedBy]
      FOREIGN KEY ([MappedByUserId]) REFERENCES [{{MSSQL_SCHEMA}}].[ApplicationUsers]([Id])
  );
END;
