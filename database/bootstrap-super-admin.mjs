import { getSqlPool } from "./connection.mjs";
import { getConfiguredSchemaName } from "./schema-config.mjs";

const userId = process.env.BOOTSTRAP_SUPER_ADMIN_USER_ID?.trim();
if (!userId || !/^\d+$/.test(userId)) {
  throw new Error(
    "Set BOOTSTRAP_SUPER_ADMIN_USER_ID to an existing Workforce-verified internal account ID.",
  );
}

const schema = getConfiguredSchemaName();
const pool = await getSqlPool();
const transaction = pool.transaction();
await transaction.begin();

try {
  const request = transaction
    .request()
    .input("userId", userId);
  await request.query(`
    IF EXISTS (
      SELECT 1 FROM [${schema}].[ApplicationUsers] WITH (UPDLOCK, HOLDLOCK)
      WHERE [UserType] = N'INTERNAL'
        AND [ApplicationRole] = N'SUPER_ADMIN'
        AND [IsActive] = 1
    )
      THROW 51005, 'An active super administrator already exists; no role was changed.', 1;

    IF NOT EXISTS (
      SELECT 1 FROM [${schema}].[ApplicationUsers] WITH (UPDLOCK, HOLDLOCK)
      WHERE [Id] = @userId
        AND [UserType] = N'INTERNAL'
        AND [IdentityProvider] = N'MICROSOFT_ENTRA_WORKFORCE'
        AND [ApplicationRole] IS NULL
        AND [IsActive] = 1
    )
      THROW 51006, 'The selected ID is not an active, unassigned Workforce account.', 1;

    UPDATE [${schema}].[ApplicationUsers]
    SET [ApplicationRole] = N'SUPER_ADMIN',
        [UpdatedAt] = SYSUTCDATETIME()
    WHERE [Id] = @userId;

    INSERT INTO [${schema}].[RegistrationApprovalHistory]
      ([ApplicationUserId], [ActorUserId], [Action], [PreviousRole], [NewRole], [Reason])
    VALUES
      (@userId, NULL, N'BOOTSTRAP_ROLE_ASSIGNED', NULL, N'SUPER_ADMIN',
       N'One-time first administrator bootstrap using the database deployment operator.');
  `);
  await transaction.commit();
  process.stdout.write("The first SUPER_ADMIN role was assigned and audited.\n");
} catch (error) {
  await transaction.rollback();
  throw error;
} finally {
  await pool.close();
}
