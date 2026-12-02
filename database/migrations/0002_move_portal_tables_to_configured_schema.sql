-- Migration 1 is the immutable dbo baseline. Move its tables, preserving
-- their rows, into the configured application schema.
DECLARE @TargetSchema sysname = N'{{MSSQL_SCHEMA}}';
DECLARE @MoveSql nvarchar(max);

IF @TargetSchema <> N'dbo'
BEGIN
  IF SCHEMA_ID(@TargetSchema) IS NULL
  BEGIN
    SET @MoveSql = N'CREATE SCHEMA ' + QUOTENAME(@TargetSchema) + N';';
    EXEC sys.sp_executesql @MoveSql;
  END;

  IF OBJECT_ID(N'dbo.MemberProfiles', N'U') IS NOT NULL
  BEGIN
    IF OBJECT_ID(QUOTENAME(@TargetSchema) + N'.[MemberProfiles]', N'U') IS NOT NULL
      THROW 51002, 'Both dbo and the configured schema contain MemberProfiles; no tables were moved.', 1;
    SET @MoveSql = N'ALTER SCHEMA ' + QUOTENAME(@TargetSchema) + N' TRANSFER [dbo].[MemberProfiles];';
    EXEC sys.sp_executesql @MoveSql;
  END;

  IF OBJECT_ID(N'dbo.DirectoryMembers', N'U') IS NOT NULL
  BEGIN
    IF OBJECT_ID(QUOTENAME(@TargetSchema) + N'.[DirectoryMembers]', N'U') IS NOT NULL
      THROW 51002, 'Both dbo and the configured schema contain DirectoryMembers; no tables were moved.', 1;
    SET @MoveSql = N'ALTER SCHEMA ' + QUOTENAME(@TargetSchema) + N' TRANSFER [dbo].[DirectoryMembers];';
    EXEC sys.sp_executesql @MoveSql;
  END;

  IF OBJECT_ID(N'dbo.Events', N'U') IS NOT NULL
  BEGIN
    IF OBJECT_ID(QUOTENAME(@TargetSchema) + N'.[Events]', N'U') IS NOT NULL
      THROW 51002, 'Both dbo and the configured schema contain Events; no tables were moved.', 1;
    SET @MoveSql = N'ALTER SCHEMA ' + QUOTENAME(@TargetSchema) + N' TRANSFER [dbo].[Events];';
    EXEC sys.sp_executesql @MoveSql;
  END;

  IF OBJECT_ID(N'dbo.Opportunities', N'U') IS NOT NULL
  BEGIN
    IF OBJECT_ID(QUOTENAME(@TargetSchema) + N'.[Opportunities]', N'U') IS NOT NULL
      THROW 51002, 'Both dbo and the configured schema contain Opportunities; no tables were moved.', 1;
    SET @MoveSql = N'ALTER SCHEMA ' + QUOTENAME(@TargetSchema) + N' TRANSFER [dbo].[Opportunities];';
    EXEC sys.sp_executesql @MoveSql;
  END;

  IF OBJECT_ID(N'dbo.EventRegistrations', N'U') IS NOT NULL
  BEGIN
    IF OBJECT_ID(QUOTENAME(@TargetSchema) + N'.[EventRegistrations]', N'U') IS NOT NULL
      THROW 51002, 'Both dbo and the configured schema contain EventRegistrations; no tables were moved.', 1;
    SET @MoveSql = N'ALTER SCHEMA ' + QUOTENAME(@TargetSchema) + N' TRANSFER [dbo].[EventRegistrations];';
    EXEC sys.sp_executesql @MoveSql;
  END;

  IF OBJECT_ID(N'dbo.SavedOpportunities', N'U') IS NOT NULL
  BEGIN
    IF OBJECT_ID(QUOTENAME(@TargetSchema) + N'.[SavedOpportunities]', N'U') IS NOT NULL
      THROW 51002, 'Both dbo and the configured schema contain SavedOpportunities; no tables were moved.', 1;
    SET @MoveSql = N'ALTER SCHEMA ' + QUOTENAME(@TargetSchema) + N' TRANSFER [dbo].[SavedOpportunities];';
    EXEC sys.sp_executesql @MoveSql;
  END;
END;
