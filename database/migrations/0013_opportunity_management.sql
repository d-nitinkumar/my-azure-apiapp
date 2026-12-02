IF OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[Opportunities]', N'U') IS NULL
  THROW 51040, 'Opportunities is missing; apply the baseline schema before adding management fields.', 1;

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[Opportunities]', N'Status') IS NULL
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Opportunities]
    ADD [Status] NVARCHAR(20) NOT NULL
      CONSTRAINT [DF_Opportunities_Status] DEFAULT N''PUBLISHED'';');

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[Opportunities]', N'CompanyLogoUrl') IS NULL
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Opportunities] ADD [CompanyLogoUrl] NVARCHAR(2048) NULL;');

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[Opportunities]', N'Category') IS NULL
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Opportunities] ADD [Category] NVARCHAR(120) NULL;');

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[Opportunities]', N'WorkMode') IS NULL
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Opportunities] ADD [WorkMode] NVARCHAR(20) NULL;');

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[Opportunities]', N'Summary') IS NULL
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Opportunities] ADD [Summary] NVARCHAR(1000) NULL;');

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[Opportunities]', N'Vacancies') IS NULL
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Opportunities] ADD [Vacancies] INT NULL;');

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[Opportunities]', N'ResponsibilitiesJson') IS NULL
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Opportunities]
    ADD [ResponsibilitiesJson] NVARCHAR(MAX) NOT NULL
      CONSTRAINT [DF_Opportunities_Responsibilities] DEFAULT N''[]'';');

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[Opportunities]', N'RequiredSkillsJson') IS NULL
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Opportunities]
    ADD [RequiredSkillsJson] NVARCHAR(MAX) NOT NULL
      CONSTRAINT [DF_Opportunities_RequiredSkills] DEFAULT N''[]'';');

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[Opportunities]', N'Education') IS NULL
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Opportunities] ADD [Education] NVARCHAR(500) NULL;');

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[Opportunities]', N'MinExperienceYears') IS NULL
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Opportunities] ADD [MinExperienceYears] DECIMAL(5,2) NULL;');

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[Opportunities]', N'MaxExperienceYears') IS NULL
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Opportunities] ADD [MaxExperienceYears] DECIMAL(5,2) NULL;');

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[Opportunities]', N'SalaryMin') IS NULL
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Opportunities] ADD [SalaryMin] DECIMAL(18,2) NULL;');

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[Opportunities]', N'SalaryMax') IS NULL
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Opportunities] ADD [SalaryMax] DECIMAL(18,2) NULL;');

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[Opportunities]', N'SalaryCurrency') IS NULL
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Opportunities] ADD [SalaryCurrency] NVARCHAR(3) NULL;');

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[Opportunities]', N'BenefitsJson') IS NULL
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Opportunities]
    ADD [BenefitsJson] NVARCHAR(MAX) NOT NULL
      CONSTRAINT [DF_Opportunities_Benefits] DEFAULT N''[]'';');

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[Opportunities]', N'ApplicationStartDate') IS NULL
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Opportunities] ADD [ApplicationStartDate] DATE NULL;');

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[Opportunities]', N'ApplicationDeadline') IS NULL
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Opportunities] ADD [ApplicationDeadline] DATE NULL;');

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[Opportunities]', N'ContactEmail') IS NULL
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Opportunities] ADD [ContactEmail] NVARCHAR(320) NULL;');

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[Opportunities]', N'ApplicationInstructions') IS NULL
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Opportunities] ADD [ApplicationInstructions] NVARCHAR(2000) NULL;');

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[Opportunities]', N'Featured') IS NULL
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Opportunities]
    ADD [Featured] BIT NOT NULL CONSTRAINT [DF_Opportunities_Featured] DEFAULT (0);');

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[Opportunities]', N'CreatedAt') IS NULL
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Opportunities]
    ADD [CreatedAt] DATETIME2(3) NOT NULL
      CONSTRAINT [DF_Opportunities_CreatedAt] DEFAULT SYSUTCDATETIME();');

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[Opportunities]', N'CreatedBy') IS NULL
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Opportunities] ADD [CreatedBy] NVARCHAR(128) NULL;');

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[Opportunities]', N'UpdatedAt') IS NULL
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Opportunities]
    ADD [UpdatedAt] DATETIME2(3) NOT NULL
      CONSTRAINT [DF_Opportunities_UpdatedAt] DEFAULT SYSUTCDATETIME();');

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[Opportunities]', N'UpdatedBy') IS NULL
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Opportunities] ADD [UpdatedBy] NVARCHAR(128) NULL;');

IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[Opportunities]', N'PublishedAt') IS NULL
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Opportunities] ADD [PublishedAt] DATETIME2(3) NULL;');

IF NOT EXISTS (
  SELECT 1 FROM sys.check_constraints
  WHERE [name] = N'CK_Opportunities_Status'
    AND [parent_object_id] = OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[Opportunities]')
)
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Opportunities]
    WITH CHECK ADD CONSTRAINT [CK_Opportunities_Status]
    CHECK ([Status] IN (N''DRAFT'', N''PUBLISHED'', N''CLOSED''));');

IF NOT EXISTS (
  SELECT 1 FROM sys.check_constraints
  WHERE [name] = N'CK_Opportunities_WorkMode'
    AND [parent_object_id] = OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[Opportunities]')
)
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Opportunities]
    WITH CHECK ADD CONSTRAINT [CK_Opportunities_WorkMode]
    CHECK ([WorkMode] IS NULL OR [WorkMode] IN (N''ON_SITE'', N''REMOTE'', N''HYBRID''));');

IF NOT EXISTS (
  SELECT 1 FROM sys.check_constraints
  WHERE [name] = N'CK_Opportunities_ExperienceRange'
    AND [parent_object_id] = OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[Opportunities]')
)
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Opportunities]
    WITH CHECK ADD CONSTRAINT [CK_Opportunities_ExperienceRange]
    CHECK ([MinExperienceYears] IS NULL OR [MaxExperienceYears] IS NULL OR [MinExperienceYears] <= [MaxExperienceYears]);');

IF NOT EXISTS (
  SELECT 1 FROM sys.check_constraints
  WHERE [name] = N'CK_Opportunities_SalaryRange'
    AND [parent_object_id] = OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[Opportunities]')
)
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[Opportunities]
    WITH CHECK ADD CONSTRAINT [CK_Opportunities_SalaryRange]
    CHECK ([SalaryMin] IS NULL OR [SalaryMax] IS NULL OR [SalaryMin] <= [SalaryMax]);');

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE [name] = N'IX_Opportunities_Status_Deadline'
    AND [object_id] = OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[Opportunities]')
)
  EXEC(N'CREATE INDEX [IX_Opportunities_Status_Deadline]
    ON [{{MSSQL_SCHEMA}}].[Opportunities]([Status], [ApplicationDeadline], [CreatedAt]);');
