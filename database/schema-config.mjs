const schemaNamePattern = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;

export function validateSchemaName(value) {
  if (typeof value !== "string" || !schemaNamePattern.test(value)) {
    throw new Error(
      "MSSQL_SCHEMA must be a SQL Server identifier containing only letters, digits, and underscores, and must start with a letter or underscore.",
    );
  }

  return value;
}

export function getConfiguredSchemaName(value = process.env.MSSQL_SCHEMA) {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error("MSSQL_SCHEMA is required in the API environment configuration.");
  }

  return validateSchemaName(value.trim());
}

export function quoteSchemaIdentifier(value) {
  return `[${validateSchemaName(value)}]`;
}

export function replaceBaselineSchema(sqlText, schemaName) {
  const quotedSchema = quoteSchemaIdentifier(schemaName);
  return sqlText.replaceAll("dbo.", `${quotedSchema}.`);
}
