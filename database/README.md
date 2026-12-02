# SQL Server database

`MSSQL_SCHEMA` selects the schema for portal tables and migration history. It
is required and is validated as a SQL Server identifier before it is used in
SQL. The example configuration uses `b2c`.

For local development, the API starts Node with its native `.env` loader.
`.env.example` shows the expected variables. The actual `.env` file is
ignored by Git and excluded from deployment. Do not commit credentials. For a
production Container App, configure secrets and environment variables in the
Azure Container App settings. The image does not include local `.env` values.

The example uses the database host, database name, username, and schema already
provided for this project. Replace its password placeholder locally; do not
commit the resulting `.env`. The client origin is
`https://b2c.iqctlab.com`, and its API origin is
`https://b2c-api.iqctlab.com`.

## Microsoft Entra configuration

The API `.env.example` lists the server-only values. Authentication remains
disabled until External ID tenant/app settings, the exact registered callback,
API audience and scope, email/name claim mappings, an External ID local email
flow that requires OTP verification at sign-up, and SQL access are configured.
The API trusts that fixed External ID flow for local email verification because
`email_verified` is not a user-flow attribute. The optional post-logout URI must
also be registered in the client application. Employees authenticate directly
against the separate Workforce tenant, while community members use External ID.
The API validates each provider's configured issuer and tenant; internal roles
are assigned only in the application database. Never infer identity or access
from an email domain or from the sign-in button. Do not place client secrets or
SQL credentials in the web client's `.env` file.

Signing out deletes the current `AuthSessions` row, clears the browser cookie,
and starts sign-out at the same Entra tenant when an ID token and provider
post-logout URI are configured. Set both provider post-logout URIs to the
application home URL and register each exact URI with its Entra app. If provider
logout is unavailable, the portal still clears its local session and returns
the browser home; Microsoft may retain its own single-sign-on session.

In production, use the deployment's protected environment/secrets settings for
API-only credentials. Local `.env` files are ignored and excluded from deploys.

After configuring the connection, run
`npm run db:migrate`.
The migration account needs `CREATE TABLE` permission in the database and
`ALTER` permission on the configured schema. Keep runtime application access
least-privileged; use a separate migration account when the app login must not
have DDL permissions.

Run `npm run db:test` for the local connection
configuration, migration-order, idempotency, and error-message tests. With a
reachable SQL Server configured, run
`npm run db:verify` to apply pending migrations
twice and confirm the configured schema, existing portal tables, added Entra
authentication tables, and migration history exist.

The schema covers member profiles, directory members, events, opportunities,
event registrations, and saved opportunities. Event listing and creation use the
configured SQL Server `Events` table. Profiles, directory entries, and
opportunities still use in-memory repositories; event registrations and saved
opportunities remain client-side interactions.
event registrations, and saved opportunities. Opportunity browsing and
administration use the configured SQL Server database; the other community
features still use their existing repositories.

## Schema and migrations

`schema.sql` is migration version 1 and is an immutable historical baseline.
It originally creates objects in `dbo`; the migration loader applies that
baseline to the configured schema while keeping the original checksum.
Migration version 2 transfers portal tables left in `dbo` by earlier installs
into the configured schema without dropping their rows. The migration history
is kept in the configured schema as well; an existing `dbo` migration history
table is transferred there so its checksums and versions are retained.

Migration version 3 adds the Entra application-user, one-time OIDC transaction,
encrypted session, approval-history, and legacy-identity-mapping tables. It is
additive: existing `MemberProfiles` and dependent rows are not dropped or
automatically linked by email. `ClerkUserId` remains only in the immutable
historical schema and existing data; the application no longer authenticates
through Clerk.

Migration version 4 adds the missing `ApplicationUsers.IsActive` column to
existing auth tables, defaulting existing users to active while preserving
suspended accounts as inactive.

Migration version 7 stores one-way hashes of expiring, one-use applicant
response links and expands review-history comments to hold applicant replies.
Information-request emails use the connected Replit Resend API integration;
`community@jkcf.org` must be a verified sender for that Resend account.

Migration version 9 removes the derived `MemberApplications.EmailNormalized`
column and its filtered unique index. The backend now normalizes email values
when checking for duplicate applications; `Members.EmailNormalized` remains
unchanged.

## Member application lifecycle

External registration submissions are stored in `MemberApplications` while they
are pending. On approval, the backend provisions or links the External ID
identity, then creates or updates the `ApplicationUsers` and `Members` records
and links their IDs in one database transaction.

## Admin local-record mapping

Migration 12 adds a separate `local_record` reference table with `id`,
`first_name`, `last_name`, `email`, and `organization_name`. It also adds the
optional `MemberApplications.LocalRecordId` relationship. This table is not
seeded by the migration; load the organization’s approved local user/business
records before using the Admin mapping flow. Normalized email addresses are
unique in `local_record`.

Migration version 13 adds management and public-listing fields to
`Opportunities`. Existing rows remain published and retain their original
application URL and tags. Admins can create, update, publish, close, or delete
opportunities; member sessions can only read published opportunities whose
application window is currently open. Deleting an opportunity also removes
saved-opportunity rows through the existing SQL Server cascade.

To populate a development database with three clearly labeled demonstration
listings, run `npm run db:seed-samples`. The
script uses the configured schema, marks listings as published, and skips a
sample when it already exists. These fictional listings use `example.org` and
must not be treated as real job openings or application destinations.

To add nine upcoming demonstration events, run
`npm run db:seed-sample-events`. The script uses
the configured schema, enables registration for testing, marks each event as a
sample, and skips events already added by title.

When an Admin opens a pending application, the existing registration-details
API suggests the exact email match. Admins can search local records by email
using its `localRecordSearch` query parameter and select another available
record when needed. The existing approval request includes `localRecordId`.
Approval requires an available selection and transactionally prevents that
record from being linked to another non-rejected application. Rejected
applications release their mapping. This relation is separate from `Members`:
it does not rewrite local-record data or replace the provisioned portal member.

Keep the foreign-key constraints in place. Admins delete an application and its
linked portal member through `DELETE /api/v1/admin/registrations/{id}`; the
backend removes dependent sessions, response links, and review records in one
transaction. Deletion is blocked while External ID provisioning is in progress.
This removes the portal account but does not delete the identity from the
Microsoft External ID tenant.

If the same portal table exists in both `dbo` and the configured schema, the
migration stops and rolls back instead of replacing either copy. Review those
tables before resolving the conflict.

For each later change, add one SQL file in `database/migrations/` with the next
four-digit version and a short name, for example
`0003_add_member_status.sql`. Do not edit `schema.sql` or an already-applied
migration; add a new version instead. Versions must be contiguous. Later SQL
files may use `{{MSSQL_SCHEMA}}`; the runner substitutes the validated schema
name while keeping a stable checksum for the migration template. Choose the
schema before the first migration and keep it consistent across environments.
The runner records each version, name, SHA-256 checksum, and application time
in one SQL Server transaction, and uses a transaction-scoped application lock
to prevent two deploys from applying the same change at once. A failed
migration rolls back its DDL and history record; rerunning skips versions
already recorded. Checksums normalize Windows and Unix line endings, and older
recorded checksums are accepted when the only difference is line endings;
changes to the SQL itself are still rejected.

Migration SQL files must not contain the client-only `GO` batch separator.
Keep forward migrations additive and data-preserving; do not drop or truncate
existing portal tables as part of a schema upgrade.

## Backup and isolated restore check

The API currently keeps portal records in memory, so it does not yet create
backups containing live member or community records. To exercise SQL Server
backup/restore safely, use a disposable test database with the portal schema
and sample rows—not a production database. Store the connection string in the
`MSSQL_CONNECTION_STRING` secret; never put credentials in these commands or
this file. The SQL Server service must be able to read and write the backup and
data-file paths.

Point `MSSQL_CONNECTION_STRING` only at the disposable source database, then run
`npm run db:migrate` before inserting the fixture
rows below. Do not use a production connection for this exercise.

Seed test-only rows in the disposable source database:

```sql
-- Replace [b2c] if MSSQL_SCHEMA is configured to another value.
-- Legacy-baseline fixture only; this field is retained for data preservation.
INSERT INTO [b2c].MemberProfiles (ClerkUserId, Name, Role, Location, Bio)
VALUES (N'backup-test-user', N'Backup Test Member', N'Alumni', N'Test City', N'Test record');

INSERT INTO [b2c].DirectoryMembers (Id, Name, Role, Location, Bio, GraduationYear)
VALUES (N'backup-member-1', N'Backup Test Member', N'Alumni', N'Test City', N'Test record', 2020);

INSERT INTO [b2c].Events (Id, Title, Type, EventDate, EventTime, Location, Description)
VALUES (N'backup-event-1', N'Backup Test Event', N'Community', '2030-01-01', N'12:00 PM UTC', N'Test City', N'Test record');

INSERT INTO [b2c].Opportunities (Id, Title, Company, Location, Type, Posted, Description, Logo)
VALUES (N'backup-opportunity-1', N'Backup Test Opportunity', N'Test Organization', N'Test City', N'Fellowship', N'Test', N'Test record', N'BT');
```

Create a new backup file for each run; do not reuse a path that may contain a
different backup:

```sql
BACKUP DATABASE [PortalBackupSource]
TO DISK = N'<SQL Server-visible unique backup path>\portal-test-<run-id>.bak'
WITH COPY_ONLY, CHECKSUM, STATS = 10;
```

Inspect the backup's logical file names, then choose a new restore database
name and separate destination paths. Replace the placeholders using the
`RESTORE FILELISTONLY` output. Include one `MOVE` clause for every data and
log file returned; do not use `REPLACE` or restore over an existing database.

```sql
RESTORE FILELISTONLY
FROM DISK = N'<SQL Server-visible backup path>\portal-test-<run-id>.bak';

IF DB_ID(N'PortalRestoreTest_<run-id>') IS NOT NULL
  THROW 51000, 'Choose a new isolated restore database name.', 1;

RESTORE DATABASE [PortalRestoreTest_<run-id>]
FROM DISK = N'<SQL Server-visible backup path>\portal-test-<run-id>.bak'
WITH
  MOVE N'<logical data file>' TO N'<SQL Server data directory>\PortalRestoreTest_<run-id>.mdf',
  MOVE N'<logical log file>' TO N'<SQL Server log directory>\PortalRestoreTest_<run-id>.ldf',
  RECOVERY,
  STATS = 10;
```

After restore, run read-only checks in the restored database:

```sql
USE [PortalRestoreTest_<run-id>];

SELECT t.name
FROM sys.tables AS t
INNER JOIN sys.schemas AS s ON s.schema_id = t.schema_id
WHERE s.name = N'b2c'
  AND t.name IN (N'MemberProfiles', N'DirectoryMembers', N'Events',
                 N'Opportunities', N'EventRegistrations', N'SavedOpportunities');

SELECT i.name
FROM sys.indexes AS i
INNER JOIN sys.tables AS t ON t.object_id = i.object_id
INNER JOIN sys.schemas AS s ON s.schema_id = t.schema_id
WHERE s.name = N'b2c'
  AND i.name IN (N'IX_DirectoryMembers_Location_Role', N'IX_Events_EventDate',
                 N'IX_Opportunities_Type_Location');

SELECT N'MemberProfiles' AS TableName, COUNT_BIG(*) AS RecordCount FROM [b2c].MemberProfiles
UNION ALL SELECT N'DirectoryMembers', COUNT_BIG(*) FROM [b2c].DirectoryMembers
UNION ALL SELECT N'Events', COUNT_BIG(*) FROM [b2c].Events
UNION ALL SELECT N'Opportunities', COUNT_BIG(*) FROM [b2c].Opportunities;
```

Confirm all six tables and three indexes are listed, and the four sample-row
counts are non-zero. Remove the isolated restore database only after recording
the results and confirming its name; never run cleanup commands against the
source or production database.
