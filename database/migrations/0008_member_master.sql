IF OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[Members]', N'U') IS NULL
BEGIN
  CREATE TABLE [{{MSSQL_SCHEMA}}].[Members] (
    [Id] BIGINT IDENTITY(1,1) NOT NULL
      CONSTRAINT [PK_Members] PRIMARY KEY,
    [Email] NVARCHAR(320) NOT NULL,
    [EmailNormalized] NVARCHAR(320) NOT NULL,
    [FirstName] NVARCHAR(120) NOT NULL,
    [LastName] NVARCHAR(120) NOT NULL,
    [MobileNumber] NVARCHAR(40) NOT NULL,
    [OrganizationName] NVARCHAR(200) NOT NULL,
    [ExternalObjectId] NVARCHAR(100) NULL,
    [ApplicationUserId] BIGINT NULL,
    [CreatedAt] DATETIME2(3) NOT NULL
      CONSTRAINT [DF_Members_CreatedAt] DEFAULT (SYSUTCDATETIME()),
    [UpdatedAt] DATETIME2(3) NOT NULL
      CONSTRAINT [DF_Members_UpdatedAt] DEFAULT (SYSUTCDATETIME()),
    CONSTRAINT [FK_Members_ApplicationUser]
      FOREIGN KEY ([ApplicationUserId]) REFERENCES [{{MSSQL_SCHEMA}}].[ApplicationUsers]([Id])
  );
END;

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE [name] = N'UX_Members_EmailNormalized'
    AND [object_id] = OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[Members]')
)
  CREATE UNIQUE INDEX [UX_Members_EmailNormalized]
    ON [{{MSSQL_SCHEMA}}].[Members]([EmailNormalized]);

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE [name] = N'UX_Members_ExternalObjectId'
    AND [object_id] = OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[Members]')
)
  CREATE UNIQUE INDEX [UX_Members_ExternalObjectId]
    ON [{{MSSQL_SCHEMA}}].[Members]([ExternalObjectId])
    WHERE [ExternalObjectId] IS NOT NULL;

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE [name] = N'UX_Members_ApplicationUserId'
    AND [object_id] = OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[Members]')
)
  CREATE UNIQUE INDEX [UX_Members_ApplicationUserId]
    ON [{{MSSQL_SCHEMA}}].[Members]([ApplicationUserId])
    WHERE [ApplicationUserId] IS NOT NULL;

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[MemberApplications]', N'MemberId') IS NULL
  ALTER TABLE [{{MSSQL_SCHEMA}}].[MemberApplications] ADD [MemberId] BIGINT NULL;

IF NOT EXISTS (
  SELECT 1 FROM sys.foreign_keys
  WHERE [name] = N'FK_MemberApplications_Member'
    AND [parent_object_id] = OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[MemberApplications]')
)
  ALTER TABLE [{{MSSQL_SCHEMA}}].[MemberApplications]
    ADD CONSTRAINT [FK_MemberApplications_Member]
      FOREIGN KEY ([MemberId]) REFERENCES [{{MSSQL_SCHEMA}}].[Members]([Id]);

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE [name] = N'IX_MemberApplications_MemberId'
    AND [object_id] = OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[MemberApplications]')
)
  CREATE INDEX [IX_MemberApplications_MemberId]
    ON [{{MSSQL_SCHEMA}}].[MemberApplications]([MemberId]);

INSERT INTO [{{MSSQL_SCHEMA}}].[Members]
  ([Email], [EmailNormalized], [FirstName], [LastName], [MobileNumber],
   [OrganizationName], [ExternalObjectId], [ApplicationUserId])
SELECT
  application.[Email],
  LOWER(LTRIM(RTRIM(application.[Email]))),
  application.[FirstName],
  application.[LastName],
  application.[MobileNumber],
  application.[OrganizationName],
  application.[ExternalObjectId],
  application.[ApplicationUserId]
FROM [{{MSSQL_SCHEMA}}].[MemberApplications] AS application
WHERE application.[ApprovalStatus] = N'APPROVED'
  AND NOT EXISTS (
    SELECT 1
    FROM [{{MSSQL_SCHEMA}}].[Members] AS member
    WHERE member.[EmailNormalized] = LOWER(LTRIM(RTRIM(application.[Email])))
  );

INSERT INTO [{{MSSQL_SCHEMA}}].[Members]
  ([Email], [EmailNormalized], [FirstName], [LastName], [MobileNumber],
   [OrganizationName], [ExternalObjectId], [ApplicationUserId])
SELECT
  userRecord.[Email],
  LOWER(LTRIM(RTRIM(userRecord.[Email]))),
  COALESCE(userRecord.[FirstName], N''),
  COALESCE(userRecord.[LastName], N''),
  COALESCE(userRecord.[MobileNumber], N''),
  COALESCE(userRecord.[OrganizationName], N''),
  userRecord.[ObjectId],
  userRecord.[Id]
FROM [{{MSSQL_SCHEMA}}].[ApplicationUsers] AS userRecord
WHERE userRecord.[IdentityProvider] = N'MICROSOFT_ENTRA_EXTERNAL'
  AND userRecord.[ApprovalStatus] = N'APPROVED'
  AND userRecord.[RegistrationComplete] = 1
  AND userRecord.[IsActive] = 1
  AND userRecord.[Email] IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM [{{MSSQL_SCHEMA}}].[Members] AS member
    WHERE member.[EmailNormalized] = LOWER(LTRIM(RTRIM(userRecord.[Email])))
  );

UPDATE application
SET application.[MemberId] = member.[Id]
FROM [{{MSSQL_SCHEMA}}].[MemberApplications] AS application
INNER JOIN [{{MSSQL_SCHEMA}}].[Members] AS member
  ON member.[EmailNormalized] = LOWER(LTRIM(RTRIM(application.[Email])))
WHERE application.[MemberId] IS NULL;
