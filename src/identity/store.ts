import sql from "mssql";
import type { AuthConfig, AuthFlow, EntraIdentityProvider } from "../config/auth";
import { getInitialApplicationRole, type InternalApplicationRole } from "./roles";

export type ApplicationUser = {
  id: string;
  identityProvider: EntraIdentityProvider;
  objectId: string | null;
  userType: "EXTERNAL" | "INTERNAL";
  applicationRole: InternalApplicationRole | null;
  approvalStatus: "PENDING" | "APPROVED" | "REJECTED" | "SUSPENDED";
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  mobileNumber: string | null;
  organizationName: string | null;
  registrationComplete: boolean;
  isActive: boolean;
  issuer: string;
  tenantId: string;
  subjectId: string;
};

export type RegistrationRecord = {
  id: string;
  userType: "EXTERNAL";
  applicationRole: null;
  approvalStatus: ApplicationUser["approvalStatus"];
  email: string;
  firstName: string;
  lastName: string;
  mobileNumber: string;
  organizationName: string;
  registrationComplete: boolean;
  isActive: boolean;
  provisioningStatus: "NOT_STARTED" | "IN_PROGRESS" | "FAILED" | "COMPLETED" | "NOT_APPLICABLE";
  memberMatch: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    mobileNumber: string;
    organizationName: string;
    hasExternalId: boolean;
  } | null;
  localRecordMapping?: LocalRecordSummary | null;
  externalAccountMatch?: {
    status: "NO_MATCH" | "MATCH" | "AMBIGUOUS" | "UNAVAILABLE" | "LINKED";
    email: string;
    externalObjectId: string | null;
  };
};

export type LocalRecordSummary = {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  organizationName: string;
};

export type LocalRecordCandidate = LocalRecordSummary & {
  available: boolean;
  unavailableReason: string | null;
};

export class LocalRecordMappingError extends Error {
  constructor(
    readonly code: "REQUIRED" | "NOT_FOUND" | "ALREADY_MAPPED",
  ) {
    super(
      code === "REQUIRED"
        ? "Select a local record before approving this registration."
        : code === "NOT_FOUND"
          ? "The selected local record no longer exists. Refresh the registration and choose another record."
          : "The selected local record is already mapped to another registration. Choose a different record.",
    );
    this.name = "LocalRecordMappingError";
  }
}

type AdminRegistrationRecord = RegistrationRecord & {
  externalObjectId?: string | null;
};

export type MemberApplicationInput = {
  email: string;
  firstName: string;
  lastName: string;
  mobileNumber: string;
  organizationName: string;
};

export type MemberApplicationApprovalProfile = Pick<
  MemberApplicationInput,
  "firstName" | "lastName" | "mobileNumber" | "organizationName"
>;

export type MemberApplication = RegistrationRecord & {
  createdAt: Date;
  externalObjectId: string | null;
  applicationUserId: string | null;
  matchedMemberExternalObjectId: string | null;
};

export type MemberApplicationResponseRequest = {
  requestMessage: string;
  expiresAt: Date;
};

export type AuthTransaction = {
  stateHash: string;
  flow: AuthFlow;
  expectedEmail: string;
  codeVerifier: string;
  nonce: string;
  redirectUri: string;
};

export type StoredSession = {
  sessionIdHash: string;
  applicationUserId: string;
  ciphertext: Buffer;
  nonce: Buffer;
  authTag: Buffer;
  expiresAt: Date;
  user: ApplicationUser;
};

export type EntraIdentity = {
  identityProvider: EntraIdentityProvider;
  issuer: string;
  tenantId: string;
  objectId: string | null;
  subjectId: string;
  userType: "EXTERNAL" | "INTERNAL";
  email: string;
  firstName: string | null;
  lastName: string | null;
};

export type ApprovalHistoryItem = {
  id: string;
  actorUserId: string | null;
  action: string;
  previousStatus: string | null;
  newStatus: string | null;
  previousRole: string | null;
  newRole: string | null;
  reason: string | null;
  occurredAt: Date;
};

let poolPromise: Promise<sql.ConnectionPool> | undefined;

function table(config: AuthConfig, name: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(config.schema)) {
    throw new Error("MSSQL_SCHEMA must be a valid SQL Server schema identifier.");
  }
  return `[${config.schema}].[${name}]`;
}

async function getPool(config: AuthConfig): Promise<sql.ConnectionPool> {
  if (!poolPromise) {
    poolPromise = new sql.ConnectionPool(config.connectionString).connect().catch((error) => {
      poolPromise = undefined;
      throw error;
    });
  }
  return poolPromise;
}

export async function checkAuthDatabaseConnection(config: AuthConfig): Promise<void> {
  const pool = await getPool(config);
  await pool.request().query("SELECT 1 AS [Ready]");
}

function mapUser(row: Record<string, unknown>): ApplicationUser {
  const identityProvider = String(row.IdentityProvider);
  if (
    identityProvider !== "MICROSOFT_ENTRA_EXTERNAL" &&
    identityProvider !== "MICROSOFT_ENTRA_WORKFORCE"
  ) {
    throw new Error("Unsupported Microsoft Entra identity provider in the application database.");
  }
  return {
    id: String(row.Id),
    identityProvider,
    objectId: (row.ObjectId as string | null) ?? null,
    userType: row.UserType as ApplicationUser["userType"],
    applicationRole: (row.ApplicationRole as ApplicationUser["applicationRole"]) ?? null,
    approvalStatus: row.ApprovalStatus as ApplicationUser["approvalStatus"],
    email: (row.Email as string | null) ?? null,
    firstName: (row.FirstName as string | null) ?? null,
    lastName: (row.LastName as string | null) ?? null,
    mobileNumber: (row.MobileNumber as string | null) ?? null,
    organizationName: (row.OrganizationName as string | null) ?? null,
    registrationComplete: Boolean(row.RegistrationComplete),
    isActive: Boolean(row.IsActive),
    issuer: String(row.IdentityIssuer),
    tenantId: String(row.TenantId),
    subjectId: String(row.SubjectId),
  };
}

const userColumns = `
  [Id], [IdentityProvider], [IdentityIssuer], [TenantId], [ObjectId], [SubjectId], [UserType], [ApplicationRole],
  [ApprovalStatus], [Email], [FirstName], [LastName], [MobileNumber],
  [OrganizationName], [RegistrationComplete], [IsActive]
`;
const outputUserColumns = userColumns
  .split(",")
  .map((column) => `inserted.${column.trim()}`)
  .join(", ");
const memberApplicationColumns = `
  [Id], [Email], [FirstName], [LastName], [MobileNumber], [OrganizationName],
  [ApprovalStatus], [ProvisioningStatus], [ExternalObjectId], [ApplicationUserId],
  [CreatedAt]
`;
const memberApplicationWithMatchColumns = `
  application.[Id], application.[Email], application.[FirstName], application.[LastName],
  application.[MobileNumber], application.[OrganizationName], application.[ApprovalStatus],
  application.[ProvisioningStatus], application.[ExternalObjectId],
  application.[ApplicationUserId], application.[CreatedAt],
  member.[Id] AS [MatchedMemberId], member.[Email] AS [MatchedMemberEmail],
  member.[FirstName] AS [MatchedMemberFirstName], member.[LastName] AS [MatchedMemberLastName],
  member.[MobileNumber] AS [MatchedMemberMobileNumber],
  member.[OrganizationName] AS [MatchedMemberOrganizationName],
  member.[ExternalObjectId] AS [MatchedMemberExternalObjectId],
  localRecord.[id] AS [SelectedLocalRecordId],
  localRecord.[first_name] AS [SelectedLocalRecordFirstName],
  localRecord.[last_name] AS [SelectedLocalRecordLastName],
  localRecord.[email] AS [SelectedLocalRecordEmail],
  localRecord.[organization_name] AS [SelectedLocalRecordOrganizationName]
`;

function mapMemberApplication(row: Record<string, unknown>): MemberApplication {
  const approvalStatus = row.ApprovalStatus as ApplicationUser["approvalStatus"];
  const matchedMemberId = row.MatchedMemberId == null ? null : String(row.MatchedMemberId);
  return {
    id: `application:${String(row.Id)}`,
    userType: "EXTERNAL",
    applicationRole: null,
    approvalStatus,
    email: String(row.Email),
    firstName: String(row.FirstName),
    lastName: String(row.LastName),
    mobileNumber: String(row.MobileNumber),
    organizationName: String(row.OrganizationName),
    registrationComplete: true,
    isActive: approvalStatus === "APPROVED",
    provisioningStatus: row.ProvisioningStatus as MemberApplication["provisioningStatus"],
    createdAt: new Date(row.CreatedAt as string | number | Date),
    externalObjectId: (row.ExternalObjectId as string | null) ?? null,
    applicationUserId: row.ApplicationUserId == null ? null : String(row.ApplicationUserId),
    memberMatch: matchedMemberId
      ? {
          id: matchedMemberId,
          email: String(row.MatchedMemberEmail),
          firstName: String(row.MatchedMemberFirstName),
          lastName: String(row.MatchedMemberLastName),
          mobileNumber: String(row.MatchedMemberMobileNumber),
          organizationName: String(row.MatchedMemberOrganizationName),
          hasExternalId: row.MatchedMemberExternalObjectId != null,
        }
      : null,
    localRecordMapping: row.SelectedLocalRecordId == null
      ? null
      : {
          id: String(row.SelectedLocalRecordId),
          firstName: String(row.SelectedLocalRecordFirstName),
          lastName: String(row.SelectedLocalRecordLastName),
          email: String(row.SelectedLocalRecordEmail),
          organizationName: String(row.SelectedLocalRecordOrganizationName),
        },
    matchedMemberExternalObjectId: (row.MatchedMemberExternalObjectId as string | null) ?? null,
  };
}

function mapLocalRecordCandidate(row: Record<string, unknown>): LocalRecordCandidate {
  return {
    id: String(row.Id),
    firstName: String(row.FirstName),
    lastName: String(row.LastName),
    email: String(row.Email),
    organizationName: String(row.OrganizationName),
    available: Boolean(row.Available),
    unavailableReason: (row.UnavailableReason as string | null) ?? null,
  };
}

function memberApplicationDbId(id: string): string | null {
  const match = /^application:(\d+)$/.exec(id);
  return match?.[1] ?? null;
}

export async function createAuthTransaction(
  config: AuthConfig,
  transaction: AuthTransaction,
): Promise<void> {
  const pool = await getPool(config);
  await pool.request().query(`DELETE FROM ${table(config, "AuthTransactions")} WHERE [ExpiresAt] <= SYSUTCDATETIME();`);
  await pool
    .request()
    .input("stateHash", sql.Char(64), transaction.stateHash)
    .input("flow", sql.NVarChar(20), transaction.flow)
    .input("expectedEmail", sql.NVarChar(320), transaction.expectedEmail)
    .input("codeVerifier", sql.NVarChar(256), transaction.codeVerifier)
    .input("nonce", sql.NVarChar(256), transaction.nonce)
    .input("redirectUri", sql.NVarChar(1000), transaction.redirectUri)
    .query(`
      INSERT INTO ${table(config, "AuthTransactions")}
        ([StateHash], [Flow], [ExpectedEmail], [CodeVerifier], [Nonce], [RedirectUri], [ExpiresAt])
      VALUES (@stateHash, @flow, @expectedEmail, @codeVerifier, @nonce, @redirectUri, DATEADD(MINUTE, 10, SYSUTCDATETIME()));
    `);
}

export async function consumeAuthTransaction(
  config: AuthConfig,
  stateHash: string,
): Promise<AuthTransaction | null> {
  const pool = await getPool(config);
  const result = await pool
    .request()
    .input("stateHash", sql.Char(64), stateHash)
    .query(`
      DELETE FROM ${table(config, "AuthTransactions")}
      OUTPUT deleted.[StateHash], deleted.[Flow], deleted.[CodeVerifier],
             deleted.[Nonce], deleted.[RedirectUri], deleted.[ExpectedEmail]
      WHERE [StateHash] = @stateHash AND [ExpiresAt] > SYSUTCDATETIME();
    `);
  const row = result.recordset[0] as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    stateHash: String(row.StateHash),
    flow: row.Flow as AuthFlow,
    expectedEmail: String(row.ExpectedEmail),
    codeVerifier: String(row.CodeVerifier),
    nonce: String(row.Nonce),
    redirectUri: String(row.RedirectUri),
  };
}

export async function upsertApplicationUser(
  config: AuthConfig,
  identity: EntraIdentity,
): Promise<ApplicationUser> {
  const pool = await getPool(config);
  const transaction = new sql.Transaction(pool);
  await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
  try {
    const request = new sql.Request(transaction)
      .input("identityProvider", sql.NVarChar(40), identity.identityProvider)
      .input("issuer", sql.NVarChar(500), identity.issuer)
      .input("tenantId", sql.NVarChar(100), identity.tenantId)
      .input("objectId", sql.NVarChar(100), identity.objectId)
      .input("subjectId", sql.NVarChar(255), identity.subjectId)
      .input("userType", sql.NVarChar(20), identity.userType)
      .input(
        "applicationRole",
        sql.NVarChar(30),
        getInitialApplicationRole(identity.userType),
      )
      .input("email", sql.NVarChar(320), identity.email)
      .input("firstName", sql.NVarChar(120), identity.firstName)
      .input("lastName", sql.NVarChar(120), identity.lastName);
    const result = await request.query(`
      SELECT TOP (1) ${userColumns}
      FROM ${table(config, "ApplicationUsers")} WITH (UPDLOCK, HOLDLOCK)
      WHERE [IdentityProvider] = @identityProvider
        AND [IdentityIssuer] = @issuer
        AND [SubjectId] = @subjectId;
    `);
    let row = result.recordset[0] as Record<string, unknown> | undefined;
    if (!row && identity.userType === "EXTERNAL" && identity.objectId) {
      const provisioned = await new sql.Request(transaction)
        .input("identityProvider", sql.NVarChar(40), identity.identityProvider)
        .input("issuer", sql.NVarChar(500), identity.issuer)
        .input("objectId", sql.NVarChar(100), identity.objectId)
        .query(`
          SELECT TOP (1) ${userColumns}
          FROM ${table(config, "ApplicationUsers")} WITH (UPDLOCK, HOLDLOCK)
          WHERE [IdentityProvider] = @identityProvider
            AND [IdentityIssuer] = @issuer
            AND [ObjectId] = @objectId;
        `);
      row = provisioned.recordset[0] as Record<string, unknown> | undefined;
    }
    if (row && row.UserType !== identity.userType) {
      throw new Error(
        "This Entra identity changed classification. Review its trusted workforce claim before changing the account type.",
      );
    }

    if (!row) {
      if (identity.userType === "EXTERNAL") {
        throw new Error("No approved External ID account is provisioned for this identity.");
      }
      const insert = await request.query(`
        INSERT INTO ${table(config, "ApplicationUsers")}
          ([IdentityProvider], [IdentityIssuer], [TenantId], [ObjectId], [SubjectId],
           [UserType], [ApplicationRole], [ApprovalStatus], [Email], [FirstName], [LastName], [LastLoginAt])
        OUTPUT ${outputUserColumns}
        VALUES (
          @identityProvider, @issuer, @tenantId, @objectId, @subjectId, @userType,
          @applicationRole,
          CASE WHEN @userType = N'INTERNAL' THEN N'APPROVED' ELSE N'PENDING' END,
          @email, @firstName, @lastName, SYSUTCDATETIME()
        );
      `);
      row = insert.recordset[0] as Record<string, unknown>;
    } else {
      const updateRequest = new sql.Request(transaction)
        .input("tenantId", sql.NVarChar(100), identity.tenantId)
        .input("objectId", sql.NVarChar(100), identity.objectId)
        .input("email", sql.NVarChar(320), identity.email)
        .input("firstName", sql.NVarChar(120), identity.firstName)
        .input("lastName", sql.NVarChar(120), identity.lastName)
        .input("subjectId", sql.NVarChar(255), identity.subjectId)
        .input("id", sql.BigInt, row.Id);
      const update = await updateRequest.query(`
        UPDATE ${table(config, "ApplicationUsers")}
        SET [TenantId] = @tenantId,
            [ObjectId] = @objectId,
            [SubjectId] = @subjectId,
            [Email] = @email,
            [FirstName] = @firstName,
            [LastName] = @lastName,
            [LastLoginAt] = SYSUTCDATETIME(),
            [UpdatedAt] = SYSUTCDATETIME()
        OUTPUT ${outputUserColumns}
        WHERE [Id] = @id;
      `);
      row = update.recordset[0] as Record<string, unknown>;
    }
    await transaction.commit();
    return mapUser(row);
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}

export type ExternalUserEmailMatch =
  | { kind: "none" }
  | { kind: "match" }
  | { kind: "ambiguous" };

export async function findExternalUserByEmail(
  config: AuthConfig,
  email: string,
): Promise<ExternalUserEmailMatch> {
  const result = await (await getPool(config))
    .request()
    .input("email", sql.NVarChar(320), email.trim())
    .query(`
      SELECT TOP (2) [Id]
      FROM ${table(config, "ApplicationUsers")}
      WHERE [IdentityProvider] = N'MICROSOFT_ENTRA_EXTERNAL'
        AND [UserType] = N'EXTERNAL'
        AND LOWER(LTRIM(RTRIM([Email]))) = LOWER(@email);
    `);

  if (result.recordset.length === 0) return { kind: "none" };
  if (result.recordset.length > 1) return { kind: "ambiguous" };
  return { kind: "match" };
}

export async function getApplicationUserById(
  config: AuthConfig,
  id: string,
): Promise<ApplicationUser | null> {
  const result = await (await getPool(config))
    .request()
    .input("id", sql.BigInt, id)
    .query(`SELECT ${userColumns} FROM ${table(config, "ApplicationUsers")} WHERE [Id] = @id;`);
  const row = result.recordset[0] as Record<string, unknown> | undefined;
  return row ? mapUser(row) : null;
}

export async function createAuthSession(
  config: AuthConfig,
  sessionIdHash: string,
  applicationUserId: string,
  tokenBundle: { ciphertext: Buffer; nonce: Buffer; authTag: Buffer },
): Promise<void> {
  await (await getPool(config))
    .request()
    .input("sessionIdHash", sql.Char(64), sessionIdHash)
    .input("applicationUserId", sql.BigInt, applicationUserId)
    .input("ciphertext", sql.VarBinary(sql.MAX), tokenBundle.ciphertext)
    .input("nonce", sql.VarBinary(12), tokenBundle.nonce)
    .input("authTag", sql.VarBinary(16), tokenBundle.authTag)
    .query(`
      INSERT INTO ${table(config, "AuthSessions")}
        ([SessionIdHash], [ApplicationUserId], [TokenBundleCiphertext],
         [TokenBundleNonce], [TokenBundleAuthTag], [ExpiresAt])
      VALUES (@sessionIdHash, @applicationUserId, @ciphertext, @nonce, @authTag,
              DATEADD(HOUR, 8, SYSUTCDATETIME()));
    `);
}

export async function getAuthSession(
  config: AuthConfig,
  sessionIdHash: string,
): Promise<StoredSession | null> {
  const result = await (await getPool(config))
    .request()
    .input("sessionIdHash", sql.Char(64), sessionIdHash)
    .query(`
      SELECT s.[SessionIdHash], s.[ApplicationUserId], s.[TokenBundleCiphertext],
             s.[TokenBundleNonce], s.[TokenBundleAuthTag], s.[ExpiresAt],
             ${userColumns.split(",").map((column) => `u.${column.trim()}`).join(", ")}
      FROM ${table(config, "AuthSessions")} AS s
      INNER JOIN ${table(config, "ApplicationUsers")} AS u ON u.[Id] = s.[ApplicationUserId]
      WHERE s.[SessionIdHash] = @sessionIdHash
        AND s.[RevokedAt] IS NULL
        AND s.[ExpiresAt] > SYSUTCDATETIME();
      UPDATE ${table(config, "AuthSessions")}
      SET [LastSeenAt] = SYSUTCDATETIME()
      WHERE [SessionIdHash] = @sessionIdHash AND [RevokedAt] IS NULL;
    `);
  const row = result.recordset[0] as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    sessionIdHash: String(row.SessionIdHash),
    applicationUserId: String(row.ApplicationUserId),
    ciphertext: Buffer.from(row.TokenBundleCiphertext as Uint8Array),
    nonce: Buffer.from(row.TokenBundleNonce as Uint8Array),
    authTag: Buffer.from(row.TokenBundleAuthTag as Uint8Array),
    expiresAt: new Date(row.ExpiresAt as string | number | Date),
    user: mapUser(row),
  };
}

export async function updateAuthSessionTokens(
  config: AuthConfig,
  sessionIdHash: string,
  tokenBundle: { ciphertext: Buffer; nonce: Buffer; authTag: Buffer },
): Promise<void> {
  await (await getPool(config))
    .request()
    .input("sessionIdHash", sql.Char(64), sessionIdHash)
    .input("ciphertext", sql.VarBinary(sql.MAX), tokenBundle.ciphertext)
    .input("nonce", sql.VarBinary(12), tokenBundle.nonce)
    .input("authTag", sql.VarBinary(16), tokenBundle.authTag)
    .query(`
      UPDATE ${table(config, "AuthSessions")}
      SET [TokenBundleCiphertext] = @ciphertext,
          [TokenBundleNonce] = @nonce,
          [TokenBundleAuthTag] = @authTag,
          [ExpiresAt] = DATEADD(HOUR, 8, SYSUTCDATETIME()),
          [LastSeenAt] = SYSUTCDATETIME()
      WHERE [SessionIdHash] = @sessionIdHash AND [RevokedAt] IS NULL;
    `);
}

export async function revokeAuthSession(
  config: AuthConfig,
  sessionIdHash: string,
): Promise<void> {
  await (await getPool(config))
    .request()
    .input("sessionIdHash", sql.Char(64), sessionIdHash)
    .query(`
      UPDATE ${table(config, "AuthSessions")}
      SET [RevokedAt] = SYSUTCDATETIME()
      WHERE [SessionIdHash] = @sessionIdHash AND [RevokedAt] IS NULL;
    `);
}

export async function deleteAuthSession(
  config: AuthConfig,
  sessionIdHash: string,
): Promise<void> {
  await (await getPool(config))
    .request()
    .input("sessionIdHash", sql.Char(64), sessionIdHash)
    .query(`
      DELETE FROM ${table(config, "AuthSessions")}
      WHERE [SessionIdHash] = @sessionIdHash;
    `);
}

export async function updateExternalRegistration(
  config: AuthConfig,
  userId: string,
  input: { mobileNumber: string; organizationName: string },
): Promise<ApplicationUser | null> {
  const result = await (await getPool(config))
    .request()
    .input("id", sql.BigInt, userId)
    .input("mobileNumber", sql.NVarChar(40), input.mobileNumber)
    .input("organizationName", sql.NVarChar(200), input.organizationName)
    .query(`
      UPDATE ${table(config, "ApplicationUsers")}
      SET [MobileNumber] = @mobileNumber,
          [OrganizationName] = @organizationName,
          [TermsAcceptedAt] = COALESCE([TermsAcceptedAt], SYSUTCDATETIME()),
          [RegistrationComplete] = 1,
          [UpdatedAt] = SYSUTCDATETIME()
      OUTPUT ${outputUserColumns}
      WHERE [Id] = @id
        AND [UserType] = N'EXTERNAL'
        AND [ApprovalStatus] IN (N'PENDING', N'APPROVED')
        AND [RegistrationComplete] = 0
        AND [IsActive] = 1;
    `);
  const row = result.recordset[0] as Record<string, unknown> | undefined;
  return row ? mapUser(row) : null;
}

export async function listRegistrations(
  config: AuthConfig,
  status: string | undefined,
  search?: string,
): Promise<ApplicationUser[]> {
  const request = (await getPool(config)).request();
  const filters = [
    "[ApplicationUsers].[UserType] = N'EXTERNAL'",
    `NOT EXISTS (
      SELECT 1 FROM ${table(config, "MemberApplications")} AS [MemberApplication]
      WHERE [MemberApplication].[ApplicationUserId] = [ApplicationUsers].[Id]
    )`,
  ];
  if (status && status !== "ALL") {
    request.input("status", sql.NVarChar(20), status);
    filters.push("[ApplicationUsers].[ApprovalStatus] = @status");
  }
  if (search?.trim()) {
    request.input("search", sql.NVarChar(200), search.trim());
    filters.push(`CHARINDEX(LOWER(@search), LOWER(CONCAT(
      [ApplicationUsers].[FirstName], N' ',
      [ApplicationUsers].[LastName], N' ',
      [ApplicationUsers].[Email], N' ',
      [ApplicationUsers].[OrganizationName]
    ))) > 0`);
  }
  const result = await request.query(`
    SELECT ${userColumns}
    FROM ${table(config, "ApplicationUsers")}
    AS [ApplicationUsers]
    WHERE ${filters.join(" AND ")}
    ORDER BY CASE [ApprovalStatus] WHEN N'PENDING' THEN 0 ELSE 1 END, [CreatedAt] DESC;
  `);
  return (result.recordset as Record<string, unknown>[]).map(mapUser);
}

export async function listInternalUsers(config: AuthConfig): Promise<ApplicationUser[]> {
  const result = await (await getPool(config)).request().query(`
    SELECT ${userColumns}
    FROM ${table(config, "ApplicationUsers")}
    WHERE [UserType] = N'INTERNAL'
    ORDER BY CASE WHEN [ApplicationRole] = N'SUPER_ADMIN' THEN 0 ELSE 1 END,
             [ApplicationRole], [CreatedAt] ASC;
  `);
  return (result.recordset as Record<string, unknown>[]).map(mapUser);
}

export async function getRegistrationById(
  config: AuthConfig,
  id: string,
): Promise<ApplicationUser | null> {
  const result = await (await getPool(config))
    .request()
    .input("id", sql.BigInt, id)
    .query(`
      SELECT ${userColumns}
      FROM ${table(config, "ApplicationUsers")}
      WHERE [Id] = @id AND [UserType] = N'EXTERNAL';
    `);
  const row = result.recordset[0] as Record<string, unknown> | undefined;
  return row ? mapUser(row) : null;
}

export async function changeRegistrationStatus(
  config: AuthConfig,
  actorUserId: string,
  targetUserId: string,
  nextStatus: "APPROVED" | "REJECTED" | "SUSPENDED" | "PENDING",
  action: string,
  reason: string | null,
  expectedPreviousStatus: "PENDING" | "APPROVED" | "SUSPENDED",
): Promise<ApplicationUser | null> {
  const transaction = new sql.Transaction(await getPool(config));
  await transaction.begin();
  try {
    const request = new sql.Request(transaction)
      .input("id", sql.BigInt, targetUserId)
      .input("actorId", sql.BigInt, actorUserId)
      .input("nextStatus", sql.NVarChar(20), nextStatus)
      .input("action", sql.NVarChar(30), action)
      .input("reason", sql.NVarChar(1000), reason)
      .input("expectedPreviousStatus", sql.NVarChar(20), expectedPreviousStatus);
    const result = await request.query(`
      DECLARE @previousStatus NVARCHAR(20);
      DECLARE @registrationComplete BIT;
      SELECT @previousStatus = [ApprovalStatus],
             @registrationComplete = [RegistrationComplete]
      FROM ${table(config, "ApplicationUsers")} WITH (UPDLOCK, HOLDLOCK)
      WHERE [Id] = @id AND [UserType] = N'EXTERNAL';

      IF @previousStatus IS NULL
         OR @previousStatus <> @expectedPreviousStatus
         OR @registrationComplete <> 1
      BEGIN
        SELECT CAST(NULL AS BIGINT) AS [Id];
      END
      ELSE
      BEGIN
        UPDATE ${table(config, "ApplicationUsers")}
        SET [ApprovalStatus] = @nextStatus,
            [IsActive] = CASE WHEN @nextStatus = N'SUSPENDED' THEN 0 ELSE 1 END,
            [ReviewedBy] = @actorId,
            [ReviewedAt] = SYSUTCDATETIME(),
            [RejectionReason] = CASE WHEN @nextStatus = N'REJECTED' THEN @reason ELSE NULL END,
            [UpdatedAt] = SYSUTCDATETIME()
        WHERE [Id] = @id;

        INSERT INTO ${table(config, "RegistrationApprovalHistory")}
          ([ApplicationUserId], [ActorUserId], [Action], [PreviousStatus], [NewStatus], [Reason])
        VALUES (@id, @actorId, @action, @previousStatus, @nextStatus, @reason);

        SELECT ${userColumns} FROM ${table(config, "ApplicationUsers")} WHERE [Id] = @id;
      END;
    `);
    const row = result.recordset[result.recordset.length - 1] as Record<string, unknown> | undefined;
    await transaction.commit();
    return row?.Id ? mapUser(row) : null;
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}

export async function recordRegistrationReviewAction(
  config: AuthConfig,
  actorUserId: string,
  targetUserId: string,
  action: "RECOMMENDED_APPROVAL" | "RECOMMENDED_REJECTION" | "REQUESTED_INFORMATION",
  reason: string,
): Promise<ApplicationUser | null> {
  const transaction = new sql.Transaction(await getPool(config));
  await transaction.begin();
  try {
    const request = new sql.Request(transaction)
      .input("id", sql.BigInt, targetUserId)
      .input("actorId", sql.BigInt, actorUserId)
      .input("action", sql.NVarChar(30), action)
      .input("reason", sql.NVarChar(1000), reason);
    const result = await request.query(`
      DECLARE @currentStatus NVARCHAR(20);
      DECLARE @registrationComplete BIT;
      SELECT @currentStatus = [ApprovalStatus],
             @registrationComplete = [RegistrationComplete]
      FROM ${table(config, "ApplicationUsers")} WITH (UPDLOCK, HOLDLOCK)
      WHERE [Id] = @id AND [UserType] = N'EXTERNAL';

      IF @currentStatus IS NULL
         OR @currentStatus <> N'PENDING'
         OR @registrationComplete <> 1
      BEGIN
        SELECT CAST(NULL AS BIGINT) AS [Id];
      END
      ELSE
      BEGIN
        INSERT INTO ${table(config, "RegistrationApprovalHistory")}
          ([ApplicationUserId], [ActorUserId], [Action], [PreviousStatus], [NewStatus], [Reason])
        VALUES (@id, @actorId, @action, @currentStatus, @currentStatus, @reason);

        SELECT ${userColumns} FROM ${table(config, "ApplicationUsers")} WHERE [Id] = @id;
      END;
    `);
    const row = result.recordset[result.recordset.length - 1] as Record<string, unknown> | undefined;
    await transaction.commit();
    return row?.Id ? mapUser(row) : null;
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}

export async function assignInternalRole(
  config: AuthConfig,
  actorUserId: string,
  targetUserId: string,
  role: InternalApplicationRole | null,
  reason: string | null,
): Promise<ApplicationUser | null> {
  const transaction = new sql.Transaction(await getPool(config));
  await transaction.begin();
  try {
    const request = new sql.Request(transaction)
      .input("id", sql.BigInt, targetUserId)
      .input("actorId", sql.BigInt, actorUserId)
      .input("role", sql.NVarChar(30), role)
      .input("reason", sql.NVarChar(1000), reason);
    const result = await request.query(`
      DECLARE @previousRole NVARCHAR(30);
      SELECT @previousRole = [ApplicationRole]
      FROM ${table(config, "ApplicationUsers")} WITH (UPDLOCK, HOLDLOCK)
      WHERE [Id] = @id AND [UserType] = N'INTERNAL';

      IF @@ROWCOUNT = 0
      BEGIN
        SELECT CAST(NULL AS BIGINT) AS [Id];
      END
      ELSE IF @previousRole = N'SUPER_ADMIN'
        AND (@role IS NULL OR @role <> N'SUPER_ADMIN')
        AND NOT EXISTS (
          SELECT 1 FROM ${table(config, "ApplicationUsers")}
          WHERE [UserType] = N'INTERNAL' AND [ApplicationRole] = N'SUPER_ADMIN'
            AND [IsActive] = 1 AND [Id] <> @id
        )
      BEGIN
        THROW 51004, 'The last active super administrator cannot be removed.', 1;
      END
      ELSE
      BEGIN
        UPDATE ${table(config, "ApplicationUsers")}
        SET [ApplicationRole] = @role, [UpdatedAt] = SYSUTCDATETIME()
        WHERE [Id] = @id;

        INSERT INTO ${table(config, "RegistrationApprovalHistory")}
          ([ApplicationUserId], [ActorUserId], [Action], [PreviousRole], [NewRole], [Reason])
        VALUES (@id, @actorId, N'ROLE_ASSIGNED', @previousRole, @role, @reason);

        SELECT ${userColumns} FROM ${table(config, "ApplicationUsers")} WHERE [Id] = @id;
      END;
    `);
    const row = result.recordset[result.recordset.length - 1] as Record<string, unknown> | undefined;
    await transaction.commit();
    return row?.Id ? mapUser(row) : null;
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}

export async function getApprovalHistory(
  config: AuthConfig,
  userId: string,
): Promise<ApprovalHistoryItem[]> {
  const result = await (await getPool(config))
    .request()
    .input("userId", sql.BigInt, userId)
    .query(`
      SELECT [Id], [ActorUserId], [Action], [PreviousStatus], [NewStatus],
             [PreviousRole], [NewRole], [Reason], [OccurredAt]
      FROM ${table(config, "RegistrationApprovalHistory")}
      WHERE [ApplicationUserId] = @userId
      ORDER BY [OccurredAt] DESC, [Id] DESC;
    `);
  return (result.recordset as Record<string, unknown>[]).map((row) => ({
    id: String(row.Id),
    actorUserId: row.ActorUserId == null ? null : String(row.ActorUserId),
    action: String(row.Action),
    previousStatus: (row.PreviousStatus as string | null) ?? null,
    newStatus: (row.NewStatus as string | null) ?? null,
    previousRole: (row.PreviousRole as string | null) ?? null,
    newRole: (row.NewRole as string | null) ?? null,
    reason: (row.Reason as string | null) ?? null,
    occurredAt: new Date(row.OccurredAt as string | number | Date),
  }));
}

export async function createMemberApplication(
  config: AuthConfig,
  input: MemberApplicationInput,
): Promise<MemberApplication | null> {
  const email = input.email.trim();
  const emailNormalized = email.toLowerCase();
  const transaction = new sql.Transaction(await getPool(config));
  await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
  try {
    const result = await new sql.Request(transaction)
      .input("email", sql.NVarChar(320), email)
      .input("emailNormalized", sql.NVarChar(320), emailNormalized)
      .input("firstName", sql.NVarChar(120), input.firstName.trim())
      .input("lastName", sql.NVarChar(120), input.lastName.trim())
      .input("mobileNumber", sql.NVarChar(40), input.mobileNumber.trim())
      .input("organizationName", sql.NVarChar(200), input.organizationName.trim())
      .query(`
        IF EXISTS (
          SELECT 1
          FROM ${table(config, "Members")} WITH (UPDLOCK, HOLDLOCK)
          WHERE [EmailNormalized] = @emailNormalized

          UNION ALL

          SELECT 1
          FROM ${table(config, "ApplicationUsers")} WITH (UPDLOCK, HOLDLOCK)
          WHERE [UserType] = N'EXTERNAL'
            AND LOWER(LTRIM(RTRIM([Email]))) = @emailNormalized

          UNION ALL

          SELECT 1
          FROM ${table(config, "MemberApplications")} WITH (UPDLOCK, HOLDLOCK)
          WHERE [ApprovalStatus] <> N'REJECTED'
            AND LOWER(LTRIM(RTRIM([Email]))) = @emailNormalized
        )
          SELECT CAST(1 AS BIT) AS [AlreadyExists];
        ELSE
          INSERT INTO ${table(config, "MemberApplications")}
            ([Email], [FirstName], [LastName], [MobileNumber],
             [OrganizationName], [TermsAcceptedAt])
          OUTPUT inserted.[Id], inserted.[Email], inserted.[FirstName], inserted.[LastName],
                 inserted.[MobileNumber], inserted.[OrganizationName], inserted.[ApprovalStatus],
                 inserted.[ProvisioningStatus], inserted.[ExternalObjectId],
                 inserted.[ApplicationUserId], inserted.[CreatedAt]
          VALUES (
            @email, @firstName, @lastName, @mobileNumber,
            @organizationName, SYSUTCDATETIME()
          );
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    if (row?.AlreadyExists) {
      await transaction.rollback();
      return null;
    }
    await transaction.commit();
    return row ? mapMemberApplication(row) : null;
  } catch (error) {
    await transaction.rollback();
    const diagnostic = error as {
      number?: number;
      originalError?: { info?: { number?: number } };
    };
    const sqlNumber = diagnostic.number ?? diagnostic.originalError?.info?.number;
    if (sqlNumber === 2601 || sqlNumber === 2627) return null;
    throw error;
  }
}

export async function listAdminRegistrations(
  config: AuthConfig,
  status: string | undefined,
  search?: string,
): Promise<RegistrationRecord[]> {
  const request = (await getPool(config)).request();
  const filters: string[] = [];
  if (status && status !== "ALL") {
    request.input("status", sql.NVarChar(20), status);
    filters.push("application.[ApprovalStatus] = @status");
  }
  if (search?.trim()) {
    request.input("search", sql.NVarChar(200), search.trim());
    filters.push(`CHARINDEX(LOWER(@search), LOWER(CONCAT(
      application.[FirstName], N' ',
      application.[LastName], N' ',
      application.[Email], N' ',
      application.[OrganizationName]
    ))) > 0`);
  }
  const filter = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
  const result = await request.query(`
    SELECT ${memberApplicationWithMatchColumns}
    FROM ${table(config, "MemberApplications")} AS application
    LEFT JOIN ${table(config, "Members")} AS member
      ON member.[EmailNormalized] = LOWER(LTRIM(RTRIM(application.[Email])))
    LEFT JOIN ${table(config, "local_record")} AS localRecord
      ON localRecord.[id] = application.[LocalRecordId]
    ${filter}
    ORDER BY CASE application.[ApprovalStatus] WHEN N'PENDING' THEN 0 ELSE 1 END,
      application.[CreatedAt] DESC;
  `);
  const applications = (result.recordset as Record<string, unknown>[]).map(mapMemberApplication);
  const legacyUsers = await listRegistrations(config, status, search);
  return [
    ...applications,
    ...legacyUsers.map((user) => ({
      id: `legacy:${user.id}`,
      userType: "EXTERNAL" as const,
      applicationRole: null,
      approvalStatus: user.approvalStatus,
      email: user.email ?? "",
      firstName: user.firstName ?? "",
      lastName: user.lastName ?? "",
      mobileNumber: user.mobileNumber ?? "",
      organizationName: user.organizationName ?? "",
      registrationComplete: user.registrationComplete,
      isActive: user.isActive,
      provisioningStatus: "NOT_APPLICABLE" as const,
      memberMatch: null,
    })),
  ];
}

export async function getAdminRegistrationById(
  config: AuthConfig,
  id: string,
): Promise<AdminRegistrationRecord | null> {
  const applicationId = memberApplicationDbId(id);
  if (applicationId) {
    const result = await (await getPool(config))
      .request()
      .input("id", sql.BigInt, applicationId)
      .query(`
        SELECT ${memberApplicationWithMatchColumns}
        FROM ${table(config, "MemberApplications")} AS application
        LEFT JOIN ${table(config, "Members")} AS member
          ON member.[EmailNormalized] = LOWER(LTRIM(RTRIM(application.[Email])))
        LEFT JOIN ${table(config, "local_record")} AS localRecord
          ON localRecord.[id] = application.[LocalRecordId]
        WHERE application.[Id] = @id;
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapMemberApplication(row) : null;
  }

  const legacyId = /^legacy:(\d+)$/.exec(id)?.[1];
  if (!legacyId) return null;
  const user = await getRegistrationById(config, legacyId);
  if (!user) return null;
  return {
    id: `legacy:${user.id}`,
    userType: "EXTERNAL",
    applicationRole: null,
    approvalStatus: user.approvalStatus,
    email: user.email ?? "",
    firstName: user.firstName ?? "",
    lastName: user.lastName ?? "",
    mobileNumber: user.mobileNumber ?? "",
    organizationName: user.organizationName ?? "",
    registrationComplete: user.registrationComplete,
    isActive: user.isActive,
    provisioningStatus: "NOT_APPLICABLE",
    memberMatch: null,
  };
}

export async function listLocalRecordCandidates(
  config: AuthConfig,
  applicationId: string,
  search?: string,
): Promise<LocalRecordCandidate[]> {
  const dbId = memberApplicationDbId(applicationId);
  if (!dbId) return [];
  const normalizedSearch = search?.trim() || null;
  const result = await (await getPool(config))
    .request()
    .input("applicationId", sql.BigInt, dbId)
    .input("search", sql.NVarChar(320), normalizedSearch)
    .query(`
      SELECT TOP (20)
        localRecord.[id] AS [Id],
        localRecord.[first_name] AS [FirstName],
        localRecord.[last_name] AS [LastName],
        localRecord.[email] AS [Email],
        localRecord.[organization_name] AS [OrganizationName],
        CASE WHEN EXISTS (
          SELECT 1
          FROM ${table(config, "MemberApplications")} AS otherApplication
          WHERE otherApplication.[LocalRecordId] = localRecord.[id]
            AND otherApplication.[Id] <> application.[Id]
            AND otherApplication.[ApprovalStatus] <> N'REJECTED'
        ) THEN CAST(0 AS BIT) ELSE CAST(1 AS BIT) END AS [Available],
        CASE WHEN EXISTS (
          SELECT 1
          FROM ${table(config, "MemberApplications")} AS otherApplication
          WHERE otherApplication.[LocalRecordId] = localRecord.[id]
            AND otherApplication.[Id] <> application.[Id]
            AND otherApplication.[ApprovalStatus] <> N'REJECTED'
        ) THEN N'Already mapped to another registration' ELSE NULL END AS [UnavailableReason]
      FROM ${table(config, "MemberApplications")} AS application
      INNER JOIN ${table(config, "local_record")} AS localRecord
        ON (
          @search IS NULL
          AND localRecord.[email_normalized] = LOWER(LTRIM(RTRIM(application.[Email])))
        )
        OR (
          @search IS NOT NULL
          AND CHARINDEX(LOWER(LTRIM(RTRIM(@search))), localRecord.[email_normalized]) > 0
        )
      WHERE application.[Id] = @applicationId
        AND application.[ApprovalStatus] = N'PENDING'
      ORDER BY CASE
        WHEN localRecord.[email_normalized] = LOWER(LTRIM(RTRIM(application.[Email]))) THEN 0
        ELSE 1
      END, localRecord.[id];
    `);
  return (result.recordset as Record<string, unknown>[]).map(mapLocalRecordCandidate);
}

export async function getAdminApprovalHistory(
  config: AuthConfig,
  id: string,
): Promise<ApprovalHistoryItem[]> {
  const applicationId = memberApplicationDbId(id);
  if (!applicationId) {
    const legacyId = /^legacy:(\d+)$/.exec(id)?.[1];
    return legacyId ? getApprovalHistory(config, legacyId) : [];
  }
  const result = await (await getPool(config))
    .request()
    .input("applicationId", sql.BigInt, applicationId)
    .query(`
      SELECT [Id], [ActorUserId], [Action], [PreviousStatus], [NewStatus],
             CAST(NULL AS NVARCHAR(30)) AS [PreviousRole],
             CAST(NULL AS NVARCHAR(30)) AS [NewRole], [Reason], [OccurredAt]
      FROM ${table(config, "MemberApplicationApprovalHistory")}
      WHERE [MemberApplicationId] = @applicationId
      ORDER BY [OccurredAt] DESC, [Id] DESC;
    `);
  return (result.recordset as Record<string, unknown>[]).map((row) => ({
    id: String(row.Id),
    actorUserId: row.ActorUserId == null ? null : String(row.ActorUserId),
    action: String(row.Action),
    previousStatus: (row.PreviousStatus as string | null) ?? null,
    newStatus: (row.NewStatus as string | null) ?? null,
    previousRole: null,
    newRole: null,
    reason: (row.Reason as string | null) ?? null,
    occurredAt: new Date(row.OccurredAt as string | number | Date),
  }));
}

export async function recordMemberApplicationReviewAction(
  config: AuthConfig,
  actorUserId: string,
  applicationId: string,
  action: "RECOMMENDED_APPROVAL" | "RECOMMENDED_REJECTION" | "REQUESTED_INFORMATION",
  reason: string,
): Promise<MemberApplication | null> {
  const dbId = memberApplicationDbId(applicationId);
  if (!dbId) return null;
  const transaction = new sql.Transaction(await getPool(config));
  await transaction.begin();
  try {
    const result = await new sql.Request(transaction)
      .input("id", sql.BigInt, dbId)
      .input("actorId", sql.BigInt, actorUserId)
      .input("action", sql.NVarChar(30), action)
      .input("reason", sql.NVarChar(1000), reason)
      .query(`
        DECLARE @currentStatus NVARCHAR(20);
        SELECT @currentStatus = [ApprovalStatus]
        FROM ${table(config, "MemberApplications")} WITH (UPDLOCK, HOLDLOCK)
        WHERE [Id] = @id;

        IF @currentStatus IS NULL OR @currentStatus <> N'PENDING'
          SELECT CAST(NULL AS BIGINT) AS [Id];
        ELSE
        BEGIN
          INSERT INTO ${table(config, "MemberApplicationApprovalHistory")}
            ([MemberApplicationId], [ActorUserId], [Action], [PreviousStatus], [NewStatus], [Reason])
          VALUES (@id, @actorId, @action, @currentStatus, @currentStatus, @reason);

          SELECT ${memberApplicationColumns}
          FROM ${table(config, "MemberApplications")} WHERE [Id] = @id;
        END;
      `);
    const row = result.recordset[result.recordset.length - 1] as Record<string, unknown> | undefined;
    await transaction.commit();
    return row?.Id ? mapMemberApplication(row) : null;
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}

export async function recordMemberApplicationInformationRequest(
  config: AuthConfig,
  actorUserId: string,
  applicationId: string,
  reason: string,
  tokenHash: string,
): Promise<MemberApplication | null> {
  const dbId = memberApplicationDbId(applicationId);
  if (!dbId) return null;
  const transaction = new sql.Transaction(await getPool(config));
  await transaction.begin();
  try {
    const result = await new sql.Request(transaction)
      .input("id", sql.BigInt, dbId)
      .input("actorId", sql.BigInt, actorUserId)
      .input("reason", sql.NVarChar(1000), reason)
      .input("tokenHash", sql.Char(64), tokenHash)
      .input("expiresAt", sql.DateTime2(3), new Date(Date.now() + 7 * 24 * 60 * 60 * 1000))
      .query(`
        DECLARE @currentStatus NVARCHAR(20);
        DECLARE @historyId BIGINT;
        DECLARE @lockedTokenHash CHAR(64);
        SELECT @lockedTokenHash = [TokenHash]
        FROM ${table(config, "MemberApplicationResponseTokens")} WITH (UPDLOCK, HOLDLOCK)
        WHERE [MemberApplicationId] = @id AND [ConsumedAt] IS NULL;

        SELECT @currentStatus = [ApprovalStatus]
        FROM ${table(config, "MemberApplications")} WITH (UPDLOCK, HOLDLOCK)
        WHERE [Id] = @id;

        IF @currentStatus IS NULL OR @currentStatus <> N'PENDING'
          SELECT CAST(NULL AS BIGINT) AS [Id];
        ELSE
        BEGIN
          UPDATE ${table(config, "MemberApplicationResponseTokens")}
          SET [ConsumedAt] = SYSUTCDATETIME()
          WHERE [MemberApplicationId] = @id AND [ConsumedAt] IS NULL;

          INSERT INTO ${table(config, "MemberApplicationApprovalHistory")}
            ([MemberApplicationId], [ActorUserId], [Action], [PreviousStatus], [NewStatus], [Reason])
          VALUES (@id, @actorId, N'REQUESTED_INFORMATION', @currentStatus, @currentStatus, @reason);
          SET @historyId = CONVERT(BIGINT, SCOPE_IDENTITY());

          INSERT INTO ${table(config, "MemberApplicationResponseTokens")}
            ([TokenHash], [MemberApplicationId], [RequestHistoryId], [ExpiresAt])
          VALUES (@tokenHash, @id, @historyId, @expiresAt);

          SELECT ${memberApplicationColumns}
          FROM ${table(config, "MemberApplications")} WHERE [Id] = @id;
        END;
      `);
    const row = result.recordset[result.recordset.length - 1] as Record<string, unknown> | undefined;
    await transaction.commit();
    return row?.Id ? mapMemberApplication(row) : null;
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}

export async function getMemberApplicationResponseRequest(
  config: AuthConfig,
  tokenHash: string,
): Promise<MemberApplicationResponseRequest | null> {
  const result = await (await getPool(config))
    .request()
    .input("tokenHash", sql.Char(64), tokenHash)
    .query(`
      SELECT h.[Reason], t.[ExpiresAt]
      FROM ${table(config, "MemberApplicationResponseTokens")} AS t
      INNER JOIN ${table(config, "MemberApplications")} AS a
        ON a.[Id] = t.[MemberApplicationId]
      INNER JOIN ${table(config, "MemberApplicationApprovalHistory")} AS h
        ON h.[Id] = t.[RequestHistoryId]
      WHERE t.[TokenHash] = @tokenHash
        AND t.[ConsumedAt] IS NULL
        AND t.[ExpiresAt] > SYSUTCDATETIME()
        AND a.[ApprovalStatus] = N'PENDING';
    `);
  const row = result.recordset[0] as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    requestMessage: String(row.Reason),
    expiresAt: new Date(row.ExpiresAt as string | number | Date),
  };
}

export async function submitMemberApplicationResponse(
  config: AuthConfig,
  tokenHash: string,
  response: string,
): Promise<boolean> {
  const transaction = new sql.Transaction(await getPool(config));
  await transaction.begin();
  try {
    const result = await new sql.Request(transaction)
      .input("tokenHash", sql.Char(64), tokenHash)
      .input("response", sql.NVarChar(sql.MAX), response)
      .query(`
        DECLARE @applicationId BIGINT;
        SELECT @applicationId = t.[MemberApplicationId]
        FROM ${table(config, "MemberApplicationResponseTokens")} AS t WITH (UPDLOCK, HOLDLOCK)
        WHERE t.[TokenHash] = @tokenHash
          AND t.[ConsumedAt] IS NULL
          AND t.[ExpiresAt] > SYSUTCDATETIME();

        IF @applicationId IS NULL
          SELECT CAST(0 AS BIT) AS [Submitted];
        ELSE
        BEGIN
          DECLARE @currentStatus NVARCHAR(20);
          SELECT @currentStatus = [ApprovalStatus]
          FROM ${table(config, "MemberApplications")} WITH (UPDLOCK, HOLDLOCK)
          WHERE [Id] = @applicationId;

          IF @currentStatus <> N'PENDING'
            SELECT CAST(0 AS BIT) AS [Submitted];
          ELSE
          BEGIN
            UPDATE ${table(config, "MemberApplicationResponseTokens")}
            SET [ConsumedAt] = SYSUTCDATETIME()
            WHERE [TokenHash] = @tokenHash AND [ConsumedAt] IS NULL;

            IF @@ROWCOUNT = 1
            BEGIN
              INSERT INTO ${table(config, "MemberApplicationApprovalHistory")}
                ([MemberApplicationId], [ActorUserId], [Action], [PreviousStatus], [NewStatus], [Reason])
              VALUES (@applicationId, NULL, N'APPLICANT_RESPONDED', N'PENDING', N'PENDING', @response);
              UPDATE ${table(config, "MemberApplications")}
              SET [UpdatedAt] = SYSUTCDATETIME()
              WHERE [Id] = @applicationId AND [ApprovalStatus] = N'PENDING';
              SELECT CAST(1 AS BIT) AS [Submitted];
            END
            ELSE
              SELECT CAST(0 AS BIT) AS [Submitted];
          END
        END;
      `);
    const row = result.recordset[result.recordset.length - 1] as Record<string, unknown> | undefined;
    await transaction.commit();
    return Boolean(row?.Submitted);
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}

export async function invalidateMemberApplicationResponseToken(
  config: AuthConfig,
  tokenHash: string,
): Promise<void> {
  await (await getPool(config))
    .request()
    .input("tokenHash", sql.Char(64), tokenHash)
    .query(`
      UPDATE ${table(config, "MemberApplicationResponseTokens")}
      SET [ConsumedAt] = SYSUTCDATETIME()
      WHERE [TokenHash] = @tokenHash AND [ConsumedAt] IS NULL;
    `);
}

export async function claimMemberApplicationProvisioning(
  config: AuthConfig,
  actorUserId: string,
  applicationId: string,
  profile: MemberApplicationApprovalProfile,
  localRecordId: string | null,
  existingExternalObjectId: string | null = null,
): Promise<MemberApplication | null> {
  const dbId = memberApplicationDbId(applicationId);
  if (!dbId) return null;
  if (!localRecordId) throw new LocalRecordMappingError("REQUIRED");
  const transaction = new sql.Transaction(await getPool(config));
  await transaction.begin();
  let mappingError: LocalRecordMappingError["code"] | null = null;
  let row: Record<string, unknown> | undefined;
  try {
    const result = await new sql.Request(transaction)
      .input("id", sql.BigInt, dbId)
      .input("actorId", sql.BigInt, actorUserId)
      .input("localRecordId", sql.BigInt, localRecordId)
      .input("firstName", sql.NVarChar(120), profile.firstName.trim())
      .input("lastName", sql.NVarChar(120), profile.lastName.trim())
      .input("mobileNumber", sql.NVarChar(40), profile.mobileNumber.trim())
      .input("organizationName", sql.NVarChar(200), profile.organizationName.trim())
      .input("existingExternalObjectId", sql.NVarChar(100), existingExternalObjectId)
      .query(`
        DECLARE @currentStatus NVARCHAR(20);
        DECLARE @provisioningStatus NVARCHAR(20);
        SELECT @currentStatus = [ApprovalStatus],
               @provisioningStatus = [ProvisioningStatus]
        FROM ${table(config, "MemberApplications")} WITH (UPDLOCK, HOLDLOCK)
        WHERE [Id] = @id;

        IF @currentStatus IS NULL
           OR @currentStatus <> N'PENDING'
           OR @provisioningStatus NOT IN (N'NOT_STARTED', N'FAILED')
        BEGIN
          SELECT CAST(NULL AS BIGINT) AS [Id];
        END
        ELSE IF NOT EXISTS (
          SELECT 1
          FROM ${table(config, "local_record")} WITH (UPDLOCK, HOLDLOCK)
          WHERE [id] = @localRecordId
        )
        BEGIN
          SELECT CAST(N'NOT_FOUND' AS NVARCHAR(30)) AS [MappingError];
        END
        ELSE IF EXISTS (
          SELECT 1
          FROM ${table(config, "MemberApplications")} WITH (UPDLOCK, HOLDLOCK)
          WHERE [LocalRecordId] = @localRecordId
            AND [Id] <> @id
            AND [ApprovalStatus] <> N'REJECTED'
        )
        BEGIN
          SELECT CAST(N'ALREADY_MAPPED' AS NVARCHAR(30)) AS [MappingError];
        END
        ELSE
        BEGIN
          UPDATE ${table(config, "MemberApplications")}
          SET [FirstName] = @firstName,
              [LastName] = @lastName,
              [MobileNumber] = @mobileNumber,
              [OrganizationName] = @organizationName,
              [LocalRecordId] = @localRecordId,
              [ExternalObjectId] = COALESCE(@existingExternalObjectId, [ExternalObjectId]),
              [ProvisioningStatus] = N'IN_PROGRESS',
              [ReviewedBy] = @actorId,
              [UpdatedAt] = SYSUTCDATETIME()
          WHERE [Id] = @id;

          INSERT INTO ${table(config, "MemberApplicationApprovalHistory")}
            ([MemberApplicationId], [ActorUserId], [Action], [PreviousStatus], [NewStatus])
          VALUES (@id, @actorId, N'PROVISIONING_STARTED', @currentStatus, @currentStatus);

          SELECT ${memberApplicationWithMatchColumns}
          FROM ${table(config, "MemberApplications")} AS application
          LEFT JOIN ${table(config, "Members")} AS member
            ON member.[EmailNormalized] = LOWER(LTRIM(RTRIM(application.[Email])))
          LEFT JOIN ${table(config, "local_record")} AS localRecord
            ON localRecord.[id] = application.[LocalRecordId]
          WHERE application.[Id] = @id;
        END;
      `);
    row = result.recordset[result.recordset.length - 1] as Record<string, unknown> | undefined;
    mappingError =
      row?.MappingError === "NOT_FOUND" || row?.MappingError === "ALREADY_MAPPED"
        ? row.MappingError
        : null;
    await transaction.commit();
  } catch (error) {
    await transaction.rollback();
    const diagnostic = error as {
      number?: number;
      originalError?: { info?: { number?: number } };
    };
    const sqlNumber = diagnostic.number ?? diagnostic.originalError?.info?.number;
    if (sqlNumber === 2601 || sqlNumber === 2627) {
      throw new LocalRecordMappingError("ALREADY_MAPPED");
    }
    throw error;
  }
  if (mappingError) throw new LocalRecordMappingError(mappingError);
  return row?.Id ? mapMemberApplication(row) : null;
}

export async function failMemberApplicationProvisioning(
  config: AuthConfig,
  actorUserId: string,
  applicationId: string,
  failureCode: string,
): Promise<void> {
  const dbId = memberApplicationDbId(applicationId);
  if (!dbId) return;
  const safeCode = failureCode.slice(0, 80);
  await (await getPool(config))
    .request()
    .input("id", sql.BigInt, dbId)
    .input("actorId", sql.BigInt, actorUserId)
    .input("reason", sql.NVarChar(1000), safeCode)
    .query(`
      BEGIN TRANSACTION;
      DECLARE @currentStatus NVARCHAR(20);
      UPDATE ${table(config, "MemberApplications")} WITH (UPDLOCK, ROWLOCK)
      SET [ProvisioningStatus] = N'FAILED',
          [UpdatedAt] = SYSUTCDATETIME()
      WHERE [Id] = @id AND [ApprovalStatus] = N'PENDING'
        AND [ProvisioningStatus] = N'IN_PROGRESS';
      IF @@ROWCOUNT = 1
      BEGIN
        SELECT @currentStatus = [ApprovalStatus]
        FROM ${table(config, "MemberApplications")} WHERE [Id] = @id;
        INSERT INTO ${table(config, "MemberApplicationApprovalHistory")}
          ([MemberApplicationId], [ActorUserId], [Action], [PreviousStatus], [NewStatus], [Reason])
        VALUES (@id, @actorId, N'PROVISIONING_FAILED', @currentStatus, @currentStatus, @reason);
      END;
      COMMIT TRANSACTION;
    `);
}

export async function saveMemberApplicationExternalObjectId(
  config: AuthConfig,
  applicationId: string,
  externalObjectId: string,
): Promise<boolean> {
  const dbId = memberApplicationDbId(applicationId);
  if (!dbId) return false;
  const result = await (await getPool(config))
    .request()
    .input("id", sql.BigInt, dbId)
    .input("externalObjectId", sql.NVarChar(100), externalObjectId)
    .query(`
      UPDATE ${table(config, "MemberApplications")}
      SET [ExternalObjectId] = @externalObjectId,
          [UpdatedAt] = SYSUTCDATETIME()
      WHERE [Id] = @id AND [ApprovalStatus] = N'PENDING'
        AND [ProvisioningStatus] = N'IN_PROGRESS';
    `);
  return result.rowsAffected[0] === 1;
}

export async function completeMemberApplicationApproval(
  config: AuthConfig,
  actorUserId: string,
  applicationId: string,
  externalObjectId: string,
  reason: string | null,
): Promise<MemberApplication | null> {
  const dbId = memberApplicationDbId(applicationId);
  if (!dbId) return null;
  const transaction = new sql.Transaction(await getPool(config));
  await transaction.begin();
  try {
    const result = await new sql.Request(transaction)
      .input("id", sql.BigInt, dbId)
      .input("actorId", sql.BigInt, actorUserId)
      .input("externalObjectId", sql.NVarChar(100), externalObjectId)
      .input("reason", sql.NVarChar(1000), reason)
      .input("issuer", sql.NVarChar(500), config.external.issuer)
      .input("tenantId", sql.NVarChar(100), config.external.tenantId)
      .query(`
        DECLARE @applicationUserId BIGINT;
        DECLARE @approvalStatus NVARCHAR(20);
        DECLARE @provisioningStatus NVARCHAR(20);
        DECLARE @email NVARCHAR(320);
        DECLARE @firstName NVARCHAR(120);
        DECLARE @lastName NVARCHAR(120);
        DECLARE @mobileNumber NVARCHAR(40);
        DECLARE @organizationName NVARCHAR(200);
        DECLARE @termsAcceptedAt DATETIME2(3);
        DECLARE @emailNormalized NVARCHAR(320);
        DECLARE @memberId BIGINT;

        SELECT @approvalStatus = [ApprovalStatus],
               @provisioningStatus = [ProvisioningStatus],
               @email = [Email],
               @firstName = [FirstName],
               @lastName = [LastName],
               @mobileNumber = [MobileNumber],
               @organizationName = [OrganizationName],
               @emailNormalized = LOWER(LTRIM(RTRIM([Email]))),
               @termsAcceptedAt = [TermsAcceptedAt],
               @applicationUserId = [ApplicationUserId]
        FROM ${table(config, "MemberApplications")} WITH (UPDLOCK, HOLDLOCK)
        WHERE [Id] = @id;

        IF @approvalStatus <> N'PENDING' OR @provisioningStatus <> N'IN_PROGRESS'
        BEGIN
          SELECT CAST(NULL AS BIGINT) AS [Id];
        END
        ELSE
        BEGIN
          IF @applicationUserId IS NULL
          BEGIN
            SELECT @applicationUserId = [Id]
            FROM ${table(config, "ApplicationUsers")} WITH (UPDLOCK, HOLDLOCK)
            WHERE [IdentityProvider] = N'MICROSOFT_ENTRA_EXTERNAL'
              AND [IdentityIssuer] = @issuer AND [ObjectId] = @externalObjectId;
          END;

          IF @applicationUserId IS NULL
          BEGIN
            INSERT INTO ${table(config, "ApplicationUsers")}
              ([IdentityProvider], [IdentityIssuer], [TenantId], [ObjectId], [SubjectId],
               [UserType], [ApplicationRole], [ApprovalStatus], [Email], [FirstName],
               [LastName], [MobileNumber], [OrganizationName], [TermsAcceptedAt],
               [RegistrationComplete], [IsActive], [ReviewedBy], [ReviewedAt])
            VALUES (
              N'MICROSOFT_ENTRA_EXTERNAL', @issuer, @tenantId, @externalObjectId,
              @externalObjectId, N'EXTERNAL', NULL, N'APPROVED', @email, @firstName,
              @lastName, @mobileNumber, @organizationName, @termsAcceptedAt,
              1, 1, @actorId, SYSUTCDATETIME()
            );
            SET @applicationUserId = CONVERT(BIGINT, SCOPE_IDENTITY());
          END
          ELSE
          BEGIN
            UPDATE ${table(config, "ApplicationUsers")}
            SET [ObjectId] = @externalObjectId,
                [Email] = @email,
                [FirstName] = @firstName,
                [LastName] = @lastName,
                [MobileNumber] = @mobileNumber,
                [OrganizationName] = @organizationName,
                [TermsAcceptedAt] = @termsAcceptedAt,
                [RegistrationComplete] = 1,
                [ApprovalStatus] = N'APPROVED',
                [IsActive] = 1,
                [ReviewedBy] = @actorId,
                [ReviewedAt] = SYSUTCDATETIME(),
                [UpdatedAt] = SYSUTCDATETIME()
            WHERE [Id] = @applicationUserId AND [UserType] = N'EXTERNAL';
          END;

          SELECT @memberId = [Id]
          FROM ${table(config, "Members")} WITH (UPDLOCK, HOLDLOCK)
          WHERE [EmailNormalized] = @emailNormalized;

          IF @memberId IS NULL
          BEGIN
            INSERT INTO ${table(config, "Members")}
              ([Email], [EmailNormalized], [FirstName], [LastName], [MobileNumber],
               [OrganizationName], [ExternalObjectId], [ApplicationUserId])
            VALUES
              (@email, @emailNormalized, @firstName, @lastName, @mobileNumber,
               @organizationName, @externalObjectId, @applicationUserId);
            SET @memberId = CONVERT(BIGINT, SCOPE_IDENTITY());
          END
          ELSE
          BEGIN
            UPDATE ${table(config, "Members")}
            SET [Email] = @email,
                [FirstName] = @firstName,
                [LastName] = @lastName,
                [MobileNumber] = @mobileNumber,
                [OrganizationName] = @organizationName,
                [ExternalObjectId] = @externalObjectId,
                [ApplicationUserId] = @applicationUserId,
                [UpdatedAt] = SYSUTCDATETIME()
            WHERE [Id] = @memberId;
          END;

          IF NOT EXISTS (
            SELECT 1
            FROM ${table(config, "MemberProfiles")} WITH (UPDLOCK, HOLDLOCK)
            WHERE [ClerkUserId] = CONVERT(NVARCHAR(128), @applicationUserId)
          )
          BEGIN
            INSERT INTO ${table(config, "MemberProfiles")}
              ([ClerkUserId], [Name], [Role], [Location], [Bio], [InterestsJson],
               [GraduationYear], [AvatarUrl], [Completion], [Context])
            VALUES
              (CONVERT(NVARCHAR(128), @applicationUserId),
               LEFT(LTRIM(RTRIM(CONCAT(@firstName, N' ', @lastName))), 160),
               N'Member', N'', N'', N'[]', NULL, NULL, 0, N'JKCF community member');
          END;

          UPDATE ${table(config, "MemberApplications")}
          SET [ApprovalStatus] = N'APPROVED',
              [ProvisioningStatus] = N'COMPLETED',
              [ExternalObjectId] = @externalObjectId,
              [ApplicationUserId] = @applicationUserId,
              [MemberId] = @memberId,
              [ReviewedBy] = @actorId,
              [ReviewedAt] = SYSUTCDATETIME(),
              [UpdatedAt] = SYSUTCDATETIME()
          WHERE [Id] = @id;

          INSERT INTO ${table(config, "MemberApplicationApprovalHistory")}
            ([MemberApplicationId], [ActorUserId], [Action], [PreviousStatus], [NewStatus], [Reason])
          VALUES (@id, @actorId, N'APPROVED', N'PENDING', N'APPROVED', @reason);

          SELECT ${memberApplicationWithMatchColumns}
          FROM ${table(config, "MemberApplications")} AS application
          LEFT JOIN ${table(config, "Members")} AS member
            ON member.[Id] = application.[MemberId]
          LEFT JOIN ${table(config, "local_record")} AS localRecord
            ON localRecord.[id] = application.[LocalRecordId]
          WHERE application.[Id] = @id;
        END;
      `);
    const row = result.recordset[result.recordset.length - 1] as Record<string, unknown> | undefined;
    await transaction.commit();
    return row?.Id ? mapMemberApplication(row) : null;
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}

export type DeleteMemberApplicationResult =
  | "deleted"
  | "not_found"
  | "provisioning_in_progress"
  | "non_external_account"
  | "inconsistent_links";

export async function deleteMemberApplication(
  config: AuthConfig,
  applicationId: string,
): Promise<DeleteMemberApplicationResult> {
  const id = memberApplicationDbId(applicationId);
  if (!id) return "not_found";

  const transaction = new sql.Transaction(await getPool(config));
  await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
  try {
    const result = await new sql.Request(transaction)
      .input("id", sql.BigInt, id)
      .query(`
        SELECT application.[Id],
               application.[ApplicationUserId],
               application.[MemberId],
               application.[ProvisioningStatus],
               member.[ApplicationUserId] AS [MemberApplicationUserId]
        FROM ${table(config, "MemberApplications")} AS application WITH (UPDLOCK, HOLDLOCK)
        LEFT JOIN ${table(config, "Members")} AS member WITH (UPDLOCK, HOLDLOCK)
          ON member.[Id] = application.[MemberId]
        WHERE application.[Id] = @id;
      `);
    const application = result.recordset[0] as Record<string, unknown> | undefined;
    if (!application) {
      await transaction.rollback();
      return "not_found";
    }
    if (application.ProvisioningStatus === "IN_PROGRESS") {
      await transaction.rollback();
      return "provisioning_in_progress";
    }

    const applicationUserId = application.ApplicationUserId
      ? String(application.ApplicationUserId)
      : null;
    const memberUserId = application.MemberApplicationUserId
      ? String(application.MemberApplicationUserId)
      : null;
    if (applicationUserId && memberUserId && applicationUserId !== memberUserId) {
      await transaction.rollback();
      return "inconsistent_links";
    }
    const userId = applicationUserId ?? memberUserId;
    let memberId = application.MemberId ? String(application.MemberId) : null;

    if (!memberId && userId) {
      const memberResult = await new sql.Request(transaction)
        .input("userId", sql.BigInt, userId)
        .query(`
          SELECT TOP (1) [Id]
          FROM ${table(config, "Members")} WITH (UPDLOCK, HOLDLOCK)
          WHERE [ApplicationUserId] = @userId;
        `);
      const member = memberResult.recordset[0] as Record<string, unknown> | undefined;
      if (member) memberId = String(member.Id);
    }

    if (userId) {
      const userResult = await new sql.Request(transaction)
        .input("userId", sql.BigInt, userId)
        .query(`
          SELECT [UserType], [IdentityProvider]
          FROM ${table(config, "ApplicationUsers")} WITH (UPDLOCK, HOLDLOCK)
          WHERE [Id] = @userId;
        `);
      const user = userResult.recordset[0] as Record<string, unknown> | undefined;
      if (
        !user ||
        user.UserType !== "EXTERNAL" ||
        user.IdentityProvider !== "MICROSOFT_ENTRA_EXTERNAL"
      ) {
        await transaction.rollback();
        return "non_external_account";
      }
    }

    await new sql.Request(transaction)
      .input("id", sql.BigInt, id)
      .query(`
        DELETE FROM ${table(config, "MemberApplicationResponseTokens")}
        WHERE [MemberApplicationId] = @id
           OR [RequestHistoryId] IN (
             SELECT [Id]
             FROM ${table(config, "MemberApplicationApprovalHistory")}
             WHERE [MemberApplicationId] = @id
           );
        DELETE FROM ${table(config, "MemberApplicationApprovalHistory")}
        WHERE [MemberApplicationId] = @id;
      `);

    if (userId) {
      await new sql.Request(transaction)
        .input("id", sql.BigInt, id)
        .input("userId", sql.BigInt, userId)
        .query(`
          UPDATE ${table(config, "MemberApplications")}
          SET [ApplicationUserId] = NULL
          WHERE [ApplicationUserId] = @userId AND [Id] <> @id;

          UPDATE ${table(config, "MemberApplications")}
          SET [ReviewedBy] = NULL
          WHERE [ReviewedBy] = @userId AND [Id] <> @id;

          UPDATE ${table(config, "MemberApplicationApprovalHistory")}
          SET [ActorUserId] = NULL
          WHERE [ActorUserId] = @userId AND [MemberApplicationId] <> @id;

          UPDATE ${table(config, "ApplicationUsers")}
          SET [ReviewedBy] = NULL
          WHERE [ReviewedBy] = @userId AND [Id] <> @userId;

          UPDATE ${table(config, "RegistrationApprovalHistory")}
          SET [ActorUserId] = NULL
          WHERE [ActorUserId] = @userId AND [ApplicationUserId] <> @userId;

          UPDATE ${table(config, "LegacyIdentityMappings")}
          SET [MappedByUserId] = NULL
          WHERE [MappedByUserId] = @userId;

          DELETE FROM ${table(config, "AuthSessions")}
          WHERE [ApplicationUserId] = @userId;

          DELETE FROM ${table(config, "RegistrationApprovalHistory")}
          WHERE [ApplicationUserId] = @userId;

          DELETE FROM ${table(config, "LegacyIdentityMappings")}
          WHERE [ApplicationUserId] = @userId;
        `);
    }

    if (memberId) {
      await new sql.Request(transaction)
        .input("id", sql.BigInt, id)
        .input("memberId", sql.BigInt, memberId)
        .query(`
          UPDATE ${table(config, "MemberApplications")}
          SET [MemberId] = NULL
          WHERE [MemberId] = @memberId AND [Id] <> @id;
        `);
    }

    await new sql.Request(transaction)
      .input("id", sql.BigInt, id)
      .query(`
        DELETE FROM ${table(config, "MemberApplications")}
        WHERE [Id] = @id;
      `);

    const memberDelete = new sql.Request(transaction)
      .input("memberId", sql.BigInt, memberId)
      .input("userId", sql.BigInt, userId);
    await memberDelete.query(`
      DELETE FROM ${table(config, "Members")}
      WHERE (@memberId IS NOT NULL AND [Id] = @memberId)
         OR (@userId IS NOT NULL AND [ApplicationUserId] = @userId);
    `);

    if (userId) {
      await new sql.Request(transaction)
        .input("userId", sql.BigInt, userId)
        .query(`
          DELETE FROM ${table(config, "ApplicationUsers")}
          WHERE [Id] = @userId
            AND [UserType] = N'EXTERNAL'
            AND [IdentityProvider] = N'MICROSOFT_ENTRA_EXTERNAL';
        `);
    }

    await transaction.commit();
    return "deleted";
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}

export async function changeMemberApplicationStatus(
  config: AuthConfig,
  actorUserId: string,
  applicationId: string,
  nextStatus: "REJECTED" | "SUSPENDED" | "APPROVED",
  action: string,
  reason: string | null,
  expectedPreviousStatus: "PENDING" | "APPROVED" | "SUSPENDED",
): Promise<MemberApplication | null> {
  const dbId = memberApplicationDbId(applicationId);
  if (!dbId) return null;
  const transaction = new sql.Transaction(await getPool(config));
  await transaction.begin();
  try {
    const result = await new sql.Request(transaction)
      .input("id", sql.BigInt, dbId)
      .input("actorId", sql.BigInt, actorUserId)
      .input("nextStatus", sql.NVarChar(20), nextStatus)
      .input("action", sql.NVarChar(30), action)
      .input("reason", sql.NVarChar(1000), reason)
      .input("expectedPreviousStatus", sql.NVarChar(20), expectedPreviousStatus)
      .query(`
        DECLARE @previousStatus NVARCHAR(20);
        DECLARE @applicationUserId BIGINT;
        SELECT @previousStatus = [ApprovalStatus],
               @applicationUserId = [ApplicationUserId]
        FROM ${table(config, "MemberApplications")} WITH (UPDLOCK, HOLDLOCK)
        WHERE [Id] = @id;

        IF @previousStatus IS NULL OR @previousStatus <> @expectedPreviousStatus
          SELECT CAST(NULL AS BIGINT) AS [Id];
        ELSE
        BEGIN
          UPDATE ${table(config, "MemberApplications")}
          SET [ApprovalStatus] = @nextStatus,
              [LocalRecordId] = CASE WHEN @nextStatus = N'REJECTED' THEN NULL ELSE [LocalRecordId] END,
              [ReviewedBy] = @actorId,
              [ReviewedAt] = SYSUTCDATETIME(),
              [RejectionReason] = CASE WHEN @nextStatus = N'REJECTED' THEN @reason ELSE NULL END,
              [UpdatedAt] = SYSUTCDATETIME()
          WHERE [Id] = @id;

          IF @applicationUserId IS NOT NULL
            UPDATE ${table(config, "ApplicationUsers")}
            SET [ApprovalStatus] = @nextStatus,
                [IsActive] = CASE WHEN @nextStatus = N'APPROVED' THEN 1 ELSE 0 END,
                [ReviewedBy] = @actorId,
                [ReviewedAt] = SYSUTCDATETIME(),
                [RejectionReason] = CASE WHEN @nextStatus = N'REJECTED' THEN @reason ELSE NULL END,
                [UpdatedAt] = SYSUTCDATETIME()
            WHERE [Id] = @applicationUserId;

          INSERT INTO ${table(config, "MemberApplicationApprovalHistory")}
            ([MemberApplicationId], [ActorUserId], [Action], [PreviousStatus], [NewStatus], [Reason])
          VALUES (@id, @actorId, @action, @previousStatus, @nextStatus, @reason);

          SELECT ${memberApplicationWithMatchColumns}
          FROM ${table(config, "MemberApplications")} AS application
          LEFT JOIN ${table(config, "Members")} AS member
            ON member.[Id] = application.[MemberId]
          LEFT JOIN ${table(config, "local_record")} AS localRecord
            ON localRecord.[id] = application.[LocalRecordId]
          WHERE application.[Id] = @id;
        END;
      `);
    const row = result.recordset[result.recordset.length - 1] as Record<string, unknown> | undefined;
    await transaction.commit();
    return row?.Id ? mapMemberApplication(row) : null;
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}
