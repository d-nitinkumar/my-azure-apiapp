-- Migration version 1 baseline. Keep this file immutable after deployment.
-- Add future schema changes as numbered SQL files under database/migrations/.

IF OBJECT_ID(N'dbo.MemberProfiles', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.MemberProfiles (
    ClerkUserId NVARCHAR(128) NOT NULL PRIMARY KEY,
    Name NVARCHAR(160) NOT NULL,
    Role NVARCHAR(100) NOT NULL,
    Location NVARCHAR(160) NOT NULL,
    Bio NVARCHAR(MAX) NOT NULL CONSTRAINT DF_MemberProfiles_Bio DEFAULT N'',
    InterestsJson NVARCHAR(MAX) NOT NULL CONSTRAINT DF_MemberProfiles_Interests DEFAULT N'[]',
    GraduationYear SMALLINT NULL,
    AvatarUrl NVARCHAR(2048) NULL,
    Completion TINYINT NOT NULL CONSTRAINT DF_MemberProfiles_Completion DEFAULT 0,
    Context NVARCHAR(240) NULL,
    UpdatedAt DATETIME2(3) NOT NULL CONSTRAINT DF_MemberProfiles_UpdatedAt DEFAULT SYSUTCDATETIME(),
    CONSTRAINT CK_MemberProfiles_Completion CHECK (Completion BETWEEN 0 AND 100)
  );
END;

IF OBJECT_ID(N'dbo.DirectoryMembers', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.DirectoryMembers (
    Id NVARCHAR(64) NOT NULL PRIMARY KEY,
    Name NVARCHAR(160) NOT NULL,
    Role NVARCHAR(100) NOT NULL,
    Location NVARCHAR(160) NOT NULL,
    Bio NVARCHAR(MAX) NOT NULL,
    GraduationYear SMALLINT NOT NULL,
    AvatarUrl NVARCHAR(2048) NULL,
    Verified BIT NOT NULL CONSTRAINT DF_DirectoryMembers_Verified DEFAULT 0,
    Latitude DECIMAL(9, 6) NULL,
    Longitude DECIMAL(9, 6) NULL,
    Distance DECIMAL(8, 2) NULL,
    FocusJson NVARCHAR(MAX) NOT NULL CONSTRAINT DF_DirectoryMembers_Focus DEFAULT N'[]'
  );
END;

IF OBJECT_ID(N'dbo.Events', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.Events (
    Id NVARCHAR(64) NOT NULL PRIMARY KEY,
    Title NVARCHAR(240) NOT NULL,
    Type NVARCHAR(100) NOT NULL,
    EventDate DATE NOT NULL,
    EventTime NVARCHAR(120) NOT NULL,
    Location NVARCHAR(240) NOT NULL,
    IsVirtual BIT NOT NULL CONSTRAINT DF_Events_IsVirtual DEFAULT 0,
    Description NVARCHAR(MAX) NOT NULL,
    Attendees INT NOT NULL CONSTRAINT DF_Events_Attendees DEFAULT 0,
    Accent NVARCHAR(40) NULL,
    CONSTRAINT CK_Events_Attendees CHECK (Attendees >= 0)
  );
END;

IF OBJECT_ID(N'dbo.Opportunities', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.Opportunities (
    Id NVARCHAR(64) NOT NULL PRIMARY KEY,
    Title NVARCHAR(240) NOT NULL,
    Company NVARCHAR(200) NOT NULL,
    Location NVARCHAR(240) NOT NULL,
    Type NVARCHAR(100) NOT NULL,
    Posted NVARCHAR(80) NOT NULL,
    Description NVARCHAR(MAX) NOT NULL,
    TagsJson NVARCHAR(MAX) NOT NULL CONSTRAINT DF_Opportunities_Tags DEFAULT N'[]',
    Logo NVARCHAR(40) NOT NULL,
    ApplicationUrl NVARCHAR(2048) NULL
  );
END;

IF OBJECT_ID(N'dbo.EventRegistrations', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.EventRegistrations (
    ClerkUserId NVARCHAR(128) NOT NULL,
    EventId NVARCHAR(64) NOT NULL,
    RegisteredAt DATETIME2(3) NOT NULL CONSTRAINT DF_EventRegistrations_RegisteredAt DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_EventRegistrations PRIMARY KEY (ClerkUserId, EventId),
    CONSTRAINT FK_EventRegistrations_Profile FOREIGN KEY (ClerkUserId)
      REFERENCES dbo.MemberProfiles (ClerkUserId) ON DELETE CASCADE,
    CONSTRAINT FK_EventRegistrations_Event FOREIGN KEY (EventId)
      REFERENCES dbo.Events (Id) ON DELETE CASCADE
  );
END;

IF OBJECT_ID(N'dbo.SavedOpportunities', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.SavedOpportunities (
    ClerkUserId NVARCHAR(128) NOT NULL,
    OpportunityId NVARCHAR(64) NOT NULL,
    SavedAt DATETIME2(3) NOT NULL CONSTRAINT DF_SavedOpportunities_SavedAt DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_SavedOpportunities PRIMARY KEY (ClerkUserId, OpportunityId),
    CONSTRAINT FK_SavedOpportunities_Profile FOREIGN KEY (ClerkUserId)
      REFERENCES dbo.MemberProfiles (ClerkUserId) ON DELETE CASCADE,
    CONSTRAINT FK_SavedOpportunities_Opportunity FOREIGN KEY (OpportunityId)
      REFERENCES dbo.Opportunities (Id) ON DELETE CASCADE
  );
END;

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = N'IX_DirectoryMembers_Location_Role'
    AND object_id = OBJECT_ID(N'dbo.DirectoryMembers')
)
BEGIN
  CREATE INDEX IX_DirectoryMembers_Location_Role
    ON dbo.DirectoryMembers (Location, Role);
END;

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = N'IX_Events_EventDate'
    AND object_id = OBJECT_ID(N'dbo.Events')
)
BEGIN
  CREATE INDEX IX_Events_EventDate ON dbo.Events (EventDate);
END;

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = N'IX_Opportunities_Type_Location'
    AND object_id = OBJECT_ID(N'dbo.Opportunities')
)
BEGIN
  CREATE INDEX IX_Opportunities_Type_Location
    ON dbo.Opportunities (Type, Location);
END;
