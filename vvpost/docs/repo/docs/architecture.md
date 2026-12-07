**English** · [Português](architecture.pt-BR.md)

# Architecture and contracts

Reference for anyone contributing to the core, writing plugins or integrating VVPost: how the code
is split, the extension points the core offers, the authentication contract, and the inheritance
and versioning rules for workspace files.

## Overview

VVPost is an Electron app with three parts:

| Part | Where | What it does |
| --- | --- | --- |
| Engine (`@vvpost/core`) | `packages/core` | Plain Node, no Electron: connector inheritance, headless auth, HTTP dispatcher (Undici), scenarios, flows, Secret Sanitizer and dispatch policies. The app, the CLI, the MCP server and plugins all use the same engine. |
| Main process | `src/main` | Workspace and Git, local vault, Secret Engine, MCP server, webhook server, plugins in isolated processes, SQLite history and IPC with the UI. |
| UI | `src/renderer` | React, loaded on demand per module, on top of the design system in `src/renderer/src/design-system`. It talks to main only through the typed IPC in `src/shared/ipc.ts`. |

File formats live in `packages/schemas` ([JSON Schemas](../packages/schemas/README.md)), and the Open Backend
notation (`.obk`) in its own repository ([`@vvpost/open-backend`](https://github.com/victorverdoodt/open-backend)), with no dependency on VVPost. The folder
layout and commands are in [development.md](development.md).

### Areas of the code

Each box is a folder and each arrow an import between folders, read from the code every time the
documentation is generated (`{{> c4 components <folder>}}`), so the picture follows the code.

**Main process** (`src/main`):

{{> c4 components src/main}}

**Engine** (`packages/core/src`):

{{> c4 components packages/core/src}}

### What the code declares

The backend contract of VVPost itself, [`vvpost/contrato.obk`](../vvpost/contrato.obk), holds what the extractors read
from the code (routes of the local servers, tables, environment variables, error codes) with a summary written on top.
The tables below come from it, and `vvpost backend sync --check` in CI fails when the code moves ahead of it.

Routes of the local servers:

{{> facts route}}

Tables of the local history:

{{> facts table}}

Environment variables:

{{> facts config}}

## Extension points for the Enterprise module

VVPost is **local-first**: the core requires no backend at all, and the HTTP engine, the editor and
the `.vvpost` format don't depend on a server. An optional module (VVPost Enterprise, commercial)
can add corporate features, always through the contracts below, which are the only surface the
core exposes to it. Without a module, each point is empty and the app works in full.

| Extension point | Where | What the module provides |
| --- | --- | --- |
| Module loading | `src/main/secret-engine/backend.ts` (`EnterpriseSecretsModule`, `ENTERPRISE_API_VERSION`) | The `@vvpost/enterprise` package or a path in `VVPOST_ENTERPRISE_MODULE`; a different API version is rejected |
| Secrets backend | `SecretBackend` and `SecretAuditSink` (same file) | Where the Secret Engine reads from in `enterpriseProxy` mode, and the audit trail (fail-closed) |
| Identity | `registerIdentityProvider` in `src/main/identity.ts`, the `IdentityState` contract in `src/shared/ipc.ts` | Optional corporate login, organization, roles and policy shown in the context bar |
| Activity | `controlPlane.activity` in `src/main/enterprise/control-plane.ts` | Receives metadata about what happens on the desktop (never path, query, headers or body), best effort |
| Shared catalog | `controlPlane.catalog` and `setSharedConnectors` (`packages/core/src/connectors/shared.ts`) | Read-only connectors the workspace can extend through `extends` |
| Remote execution | `controlPlane.runs` in `src/main/enterprise/remote-runs.ts` | Sends the workspace without secrets to run off the machine and returns the CLI report |
| Disabled features | `controlPlane.features` in `src/main/enterprise/control-plane.ts`, enforced by `src/main/enterprise/features.ts` and `packages/core/src/policy/features.ts` | The list of features the organization turned off in the app, the CLI and MCP; it only turns things off, never on ([security model](security-model.md#disabled-features)) |
| Agent policy | `controlPlane.agent` in `src/main/enterprise/control-plane.ts`, enforced by `src/main/mcp/central.ts` | An MCP policy that only restricts local options (fail-closed without it), one event per tool call, and review of auth, destination and code approved outside the app ([mcp.md](mcp.md#central-policy-enterprise-module)) |

**Project rules:**
- The core only knows the contracts; none of the module's business rules belong here.
- Data crossing an extension point is copied field by field and never carries secrets, tokens or
  vault values to the renderer, logs or versioned files.
- Requests, flows and tests keep running locally; no extension point puts a server in the path of
  requests.

## Authentication contract

Connector authentication is a main-process service, not a UI one. The same engine
(`createAuthEngine` in `packages/core/src/connectors/auth.ts`, called by `sendHeadless`) serves Quick
Request, test scenarios, Flow Studio nodes, plugins, the MCP server and the command line, and it
imports nothing from Electron or the renderer (a test checks the import graph).

**Input:** the already-resolved connector (with the origin of the auth in the chain), the active
environment's variable scope, the interpolated `baseUrl` and the dispatcher's send function (with
the connector's mTLS). **Output:** only ready-to-use headers and query parameters, plus a `usage`
(`type`, `from`, `source`, `ms`, `expiresAt`) that never carries the credential or the token.

| Type | Where it goes | Runs a flow | Renewable | Fields that only accept `{{VAR}}` |
| --- | --- | --- | --- | --- |
| `bearer` | header (`header`, default `Authorization`) | no | no | `token` |
| `apiKey` | header or query (`in`) named `name` | no | no | `value` |
| `basic` | `Authorization` | no | no | `password` |
| `oauth2` | `Authorization` with the returned `token_type`; token request as form or JSON (`tokenRequestFormat`) | token endpoint | yes (refresh_token, or the grant again) | `clientSecret`, `password` |
| `login` | `inject` (default `Authorization: Bearer {{$token}}`) | login endpoint | yes | sensitive-named fields in the body and headers |
| `digest` | `Authorization: Digest`, in response to the server's 401 (MD5, SHA-256, `-sess`, qop `auth`) | no | no | `password` |
| `ntlm` | `Authorization: NTLM` (NTLMv2), negotiate and authenticate on the same connection | no | no | `password` |
| `awsSigV4` | `Authorization: AWS4-HMAC-SHA256` plus `X-Amz-Date` (and `X-Amz-Security-Token`; on S3, `X-Amz-Content-Sha256`), signing method, URL, headers and body | no | no | `secretAccessKey`, `sessionToken` |
| `oauth1` | `Authorization: OAuth` (HMAC-SHA1, HMAC-SHA256 or PLAINTEXT), signing the query and the urlencoded body | no | no | `consumerSecret`, `tokenSecret` |

Invariants, valid for every type (current and future) and checked by `test/auth-contract.test.ts`
for each type in the schema:
1. **No interaction, with one exception:** auth never opens a window or asks anything; a failure
   becomes `AUTH_FAILED` with the server's message. The exception is `oauth2` with
   `grantType: "authorization_code"`: the core opens a loopback server only for the duration of the
   login and asks its caller (the app, the CLI in a terminal) to open `authUrl` in the browser, with
   PKCE S256. Without that hook, or with a `RequestGuard` (MCP with a policy, webhook hooks), the
   login never opens and only the cached token and the `refresh_token` apply.
2. **Memory only:** obtained tokens live in RAM, keyed by the connector that defines the auth +
   workspace + environment + variable values; switching environments never reuses a token, and
   `clear()` discards them.
3. **One flow at a time:** concurrent requests with the same key share the same flow; cancelling
   one request doesn't cancel the flow serving others.
4. **Renewal:** the token expires 30 s before `expires_in`; a 401 with a cached token discards the
   token and retries the request exactly once.
5. **Precedence:** a header typed by the caller with the auth header's name replaces the whole auth
   (the flow doesn't even run); `overrides.headers: null` or removing that header turns auth off.
6. **Outside the policy:** the auth flow was written in the workspace and doesn't go through the
   [dispatch limits](security-model.md#dispatch-limits) policy; only the caller's request does.

A relative `tokenUrl` (or the login's `request.url`) is appended to the whole `baseUrl`, with its
path and without the `basePath`: with `baseUrl` `https://h/api/v1`, `/oauth/token` becomes
`https://h/api/v1/oauth/token`. For the host root, use the absolute URL. The `execute_dry_run`
plan shows the resolved URL and warns when the `baseUrl` has a path.

A new auth type goes in three places: the schema (`connector.json`), the `AUTH_CONTRACT` table
(`packages/core/src/connectors/auth-contract.ts`) and the engine. The contract test fails if the
schema and the table diverge.

## Inheritance precedence and conflicts

A request's effective configuration is built in layers, from the most generic to the most specific;
the upper layer wins (`resolveConnector` in `packages/core/src/connectors/resolve.ts`). A base flow
counts as a connector and a request flow as an endpoint
([Flow inheritance](flows.md#flow-inheritance)):

1. Root connector of the `extends` chain.
2. Each descendant, down to the connector in use.
3. Endpoint (`headers`, `query`, `path`).
4. Request: scenario overrides, Quick Request fields, the flow node's or the AI's.
5. Auth from the nearest connector that defines it, applied last.

| Field | Rule |
| --- | --- |
| `baseUrl` | Replaced by the most specific layer that defines it. |
| `basePath` | Concatenated from root to child, with no doubled slashes; the endpoint's `path` comes after. |
| `headers` | Merged by name, case-insensitively; the upper one wins. `null` in an override removes the header; `overrides.headers: null` removes every inherited header and the auth. |
| `auth` | Inherited whole, never field by field. A child that defines it replaces it; `{ "type": "none" }` turns it off for that child and its descendants, which can define another. |
| `tls` | Inherited whole; a child that defines it replaces it. |
| `endpoints` | Not inherited: each connector exposes its own. |
| Environment | Only layer 4 chooses it; variables are resolved at send time, after inheritance. |

Conflicts and what happens:

| Situation | Result |
| --- | --- |
| An `extends` cycle, a missing parent, more than 16 levels | Error on the connector (`CONFIG_ERROR` on send, flagged in the Catalog); the other connectors stay usable. |
| A header from a connector in the chain with the same name as the effective auth header | Error: "inheritance conflict". Remove the header or turn off the auth. Auth in the query doesn't conflict. |
| A header repeated with different casing in the same object | File validation error. |
| A request header (layer 4) with the auth header's name | Not a conflict: it explicitly replaces the auth ([authentication contract](#authentication-contract)). |
| A child changes the `baseUrl` origin and inherits auth defined for another origin | Warning in the Catalog ("as credenciais vão para a nova origem", the credentials go to the new origin); the request proceeds. No warning when the origin has `{{VAR}}`. |
| Two files with the same connector id, or environment id | The first in path order wins; the other becomes an issue and is left out. |
| A file with a newer schema or one for another type | Rejected ([versioning](#schema-versioning)). |

## Schema versioning

Each schema has a major version, which is in the `$id` URL
(`https://vvpost.dev/schemas/v1/connector.json`). Workspace files declare the version in
`"$schema"`, and `checkSchemaVersion` (`packages/schemas/src/versioning.ts`) runs before every
validation:

| The file's `"$schema"` | Result |
| --- | --- |
| absent | read at the current version |
| `https://vvpost.dev/schemas/vN/<type>.json` with N equal to the app's | validated |
| lower N | migrated in memory through `MIGRATIONS` (N → N+1 → ... → current) and validated; the file is only rewritten at the current version when the app saves it |
| higher N | rejected: the file uses schema vN, newer than this VVPost's; update the app |
| URL for another type (e.g. an environment read as a connector) | rejected |
| local path ending in `/<type>.json` | read at the current version (a copy of the schema for the editor) |
| any other value | rejected |

Evolution policy:
- **Same version:** only a new optional field, with a default that preserves the old behavior.
  Since the schemas reject unknown fields, an app older than the workspace reports "unknown field":
  the rule is that the app must be the same as or newer than the workspace.
- **New (major) version:** removing or renaming a field, changing a meaning or a default, or
  tightening a rule. It requires the migration from the previous version in `MIGRATIONS` (a test
  fails without it), the new schema in `schemas/` and an updated `CURRENT_SCHEMA_VERSION`.
- A connector's `version` (semver) is the version of the API it describes, not of the schema. A
  breaking API change gets a new id (`connector.billing.v3`), and children choose when to migrate
  through `extends`.
