IF COL_LENGTH(N'[{{MSSQL_SCHEMA}}].[AuthTransactions]', N'ExpectedEmail') IS NULL
BEGIN
  ALTER TABLE [{{MSSQL_SCHEMA}}].[AuthTransactions]
    ADD [ExpectedEmail] NVARCHAR(320) NOT NULL
      CONSTRAINT [DF_AuthTransactions_ExpectedEmail] DEFAULT (N'');

  ALTER TABLE [{{MSSQL_SCHEMA}}].[AuthTransactions]
    DROP CONSTRAINT [DF_AuthTransactions_ExpectedEmail];
END;
