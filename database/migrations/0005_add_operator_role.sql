IF OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[ApplicationUsers]', N'U') IS NULL
  THROW 51010, 'ApplicationUsers must exist before adding internal roles.', 1;

IF EXISTS (
  SELECT 1 FROM sys.check_constraints
  WHERE [name] = N'CK_ApplicationUsers_ApplicationRole'
    AND [parent_object_id] = OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[ApplicationUsers]')
)
  ALTER TABLE [{{MSSQL_SCHEMA}}].[ApplicationUsers]
    DROP CONSTRAINT [CK_ApplicationUsers_ApplicationRole];

ALTER TABLE [{{MSSQL_SCHEMA}}].[ApplicationUsers]
  ADD CONSTRAINT [CK_ApplicationUsers_ApplicationRole]
  CHECK ([ApplicationRole] IS NULL OR [ApplicationRole] IN
    (N'SUPER_ADMIN', N'ADMIN', N'OPERATOR', N'REVIEWER', N'SUPPORT'));
