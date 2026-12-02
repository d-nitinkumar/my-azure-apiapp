# B2C API

The API can be installed and run from this folder with Node.js and npm on
Windows, macOS, or Linux. This folder is the API repository root and does not
require files or packages from a sibling project.

## Requirements

- Node.js 22.9.0 or newer
- npm (included with Node.js)

## Install and run

From this folder:

1. Install dependencies with `npm ci` for a clean install from the lockfile.
2. Create a local `.env` file based on `.env.example`, then fill in the
   database, authentication, and CORS settings for your environment. Keep
   `.env` private and do not commit it.
3. Build with `npm run build`.
4. Start with `npm start`.

For development, `npm run dev` builds the API and starts it. Set `PORT` in
`.env` to choose the local listening port; the provided example uses `8080`.
If a hosting platform supplies `PORT` in the process environment, that value
takes precedence over `.env` so the platform can route requests to the API.

## Local HTTPS sign-in through the web app

The API listener serves HTTP on its configured `PORT` (the example uses `8080`).
When the web app is using local HTTPS, configure `API_PUBLIC_URL`,
`APPLICATION_BASE_URL`, and the External ID and Workforce callback URLs to use
the web app's HTTPS origin, typically `https://localhost:5173`. The web server
proxies `/api` requests to the local HTTP API, so Microsoft Entra callbacks
should return through that HTTPS web origin rather than directly to port `8080`.
Using `https://localhost:8080` for `API_PUBLIC_URL` causes
`ERR_SSL_PROTOCOL_ERROR`; the auth readiness check reports that local mismatch
as an invalid `API_PUBLIC_URL`.

## Useful commands

- `npm run typecheck` checks TypeScript.
- `npm run check:startup` starts the built API on a temporary configured port
  and verifies its health endpoint.
- `npm run db:test` runs database utility tests.
- `npm run auth:test` runs authentication tests.
- `npm run db:verify` checks the configured SQL Server schema.
- `npm run db:migrate` applies pending SQL Server migrations.

The API includes its own request/response schemas and TypeScript settings so
these commands work without files from sibling packages.

The API contract is maintained in `docs/openapi.yaml` in this directory. The
workspace's Orval configuration reads this file to generate client and
validation types.

The cross-platform portability workflow copies the documented API files to a
temporary directory and runs `npm ci`, typecheck, build, and the startup health
check there. This verifies the API does not depend on files outside this folder.
