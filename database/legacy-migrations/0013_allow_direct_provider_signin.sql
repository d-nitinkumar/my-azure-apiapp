DECLARE @authTransactionsObjectId INT =
  OBJECT_ID(N'[{{MSSQL_SCHEMA}}].[AuthTransactions]', N'U');

IF @authTransactionsObjectId IS NOT NULL
   AND EXISTS (
     SELECT 1
     FROM sys.columns
     WHERE [object_id] = @authTransactionsObjectId
       AND [name] = N'ExpectedEmail'
       AND [is_nullable] = 0
   )
BEGIN
  EXEC(N'ALTER TABLE [{{MSSQL_SCHEMA}}].[AuthTransactions]
    ALTER COLUMN [ExpectedEmail] NVARCHAR(320) NULL;');
END;
