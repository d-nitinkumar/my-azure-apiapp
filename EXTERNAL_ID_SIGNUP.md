# Lock External ID to sign-in only

New member accounts must be created by the Admin approval path, not by an External ID sign-up page. The API already rejects an External ID identity unless it matches an approved, provisioned member record. This setup additionally disables self-service registration in the External ID user flow while keeping sign-in available to existing accounts.

## One-time tenant setup

1. In the External ID tenant, create a temporary app registration for this setup only. Add the Microsoft Graph **application** permission `EventListener.ReadWrite.All` and grant admin consent. Do not add this permission to the runtime member-provisioning app, which only needs `User.Create`.
2. Add the temporary app ID and secret to `.env`:

   ```env
   EXTERNAL_FLOW_ADMIN_CLIENT_ID=
   EXTERNAL_FLOW_ADMIN_CLIENT_SECRET=
   ```

   The script also uses `EXTERNAL_TENANT_ID` and `EXTERNAL_CLIENT_ID` already used by the External ID authentication configuration. It discovers the sign-up flow associated with `EXTERNAL_CLIENT_ID`. If discovery is ambiguous, set `EXTERNAL_USER_FLOW_ID` to the intended flow's ID.
3. Run:

   ```sh
   npm run external:lock-signup
   ```

   The command changes `onInteractiveAuthFlowStart.isSignUpAllowed` to `false`, reads the flow back, and fails unless the setting is verified as false. It refuses to alter a flow that is not linked to the configured External ID client application.
4. Remove the temporary `EXTERNAL_FLOW_ADMIN_CLIENT_SECRET` from `.env` after successful verification. The sign-up setting remains in the tenant. The optional `EXTERNAL_USER_FLOW_ID` is not a secret and may remain for future targeted verification.
5. Test the user flow: approved, pre-provisioned members can still sign in; a new email must not be offered self-service registration. To join, applicants use the portal form and wait for Admin approval.

## Read-only administrator status check

The Admin registrations workspace checks the linked flow and warns if self-service sign-up has been enabled again. The API only reads the flow; it never changes tenant settings. Status is limited to Admin and Super Admin users.

For this runtime check, create a separate app registration with the Microsoft Graph **application** permission `EventListener.Read.All` and admin consent. Do not reuse the provisioning app or the temporary flow-admin app. Configure these API secrets:

```env
EXTERNAL_FLOW_READ_CLIENT_ID=
EXTERNAL_FLOW_READ_CLIENT_SECRET=
```

The check also uses the existing `EXTERNAL_TENANT_ID` and `EXTERNAL_CLIENT_ID`, plus the optional `EXTERNAL_USER_FLOW_ID` when the linked flow must be selected explicitly. The dedicated read app is independent from `EXTERNAL_GRAPH_*` provisioning credentials and `EXTERNAL_FLOW_ADMIN_*` flow-lock credentials. Without the read app, Admins see that the check is not configured; Graph errors are reported as an unavailable check, not as a healthy result.

The status endpoint reports only `disabled`, `enabled`, `not_configured`, or `unavailable`. Microsoft documents `EventListener.Read.All` as the least-privileged application permission for listing External ID authentication event flows:

- [List authentication events flows and permissions](https://learn.microsoft.com/en-us/graph/api/identitycontainer-list-authenticationeventsflows?view=graph-rest-1.0)

Microsoft's guidance and API references:

- [Disable sign-up in an External ID user flow](https://learn.microsoft.com/en-us/entra/external-id/customers/how-to-disable-sign-up-user-flow)
- [Update an authentication events flow](https://learn.microsoft.com/en-us/graph/api/authenticationeventsflow-update?view=graph-rest-1.0)
- [List authentication events flows](https://learn.microsoft.com/en-us/graph/api/identitycontainer-list-authenticationeventsflows?view=graph-rest-1.0)

This tenant-side setting cannot be applied from this workspace until an External ID tenant administrator creates or authorizes the temporary Graph app. The runtime API never stores or uses the flow-admin credentials.
