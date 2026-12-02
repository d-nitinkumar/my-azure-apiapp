IF OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[AuthTransactions]', N'U') IS NULL
  THROW 51040, 'AuthTransactions is missing; apply earlier migrations before binding sign-in to an email.', 1;

IF COL_LENGTH(N'{{MSSQL_SCHEMA}}.AuthTransactions', N'ExpectedEmail') IS NULL
BEGIN
  -- Login transactions are short-lived; invalidate any started before this check existed.
  DELETE FROM [{{MSSQL_SCHEMA}}].[AuthTransactions];

  ALTER TABLE [{{MSSQL_SCHEMA}}].[AuthTransactions]
    ADD [ExpectedEmail] NVARCHAR(320) NOT NULL;
END;
