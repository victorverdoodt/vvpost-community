**English** · [Português](README.pt-BR.md)

# @vvpost/schemas

v1 JSON Schemas for VVPost workspace files, TypeScript types generated from them, and validators
ready to use in the main process.

| Schema | Workspace file | Type |
| --- | --- | --- |
| [`connector.json`](schemas/connector.json) | `*.connector.vvpost.json` | `Connector` |
| [`environment.json`](schemas/environment.json) | `environments/*.env.json` | `Environment` |
| [`secrets-engine.json`](schemas/secrets-engine.json) | `.vvpost/secrets-engine.json` | `SecretsEngineConfig` |
| [`flow.json`](schemas/flow.json) | `*.flow.vvpost.json` | `Flow` |
| [`plugin.json`](schemas/plugin.json) | `vvpost-plugin.json` (plugin manifest, [docs/plugins.md](../../docs/plugins.md)) | `PluginManifest` |
| [`bundle.json`](schemas/bundle.json) | `*.vvpost.bundle.json` (import and export bundle, [docs/import-export.md](../../docs/import-export.md)) | `Bundle` |
| [`project.json`](schemas/project.json) | `vvpost.project.json` (a workspace subfolder that is a project, [docs/git-workspace.md](../../docs/git-workspace.md#projects)) | `Project` |

The schemas use JSON Schema 2020-12, and each one's `$id` is the URL that files put in
`"$schema"` (e.g. `https://vvpost.dev/schemas/v1/connector.json`).

```ts
import { validateConnector, type Connector } from '@vvpost/schemas'

const result = validateConnector(JSON.parse(text))
if (!result.ok) console.error(result.issues) // [{ path: '/endpoints/0/method', message: '...' }]
```

## Versions

Each schema's major version is in the URL (`/v1/`), and each file declares its own in `"$schema"`.
Every `validate*` checks the version before the shape (`checkSchemaVersion`): with no `"$schema"`,
the current version applies; a version newer than the package's is rejected with "update the app";
an older one goes through the `MIGRATIONS` and comes out already at the current version; a URL for
a different type is rejected. A local path ending in `/<type>.json` (a copy of the schema for the
editor) is accepted. A new optional field doesn't change the version; removing, renaming, changing
the meaning of, or tightening a rule creates `v2`, with a migration from `v1`.

```ts
import { CURRENT_SCHEMA_VERSION, checkSchemaVersion, schemaUrl } from '@vvpost/schemas'

schemaUrl('connector') // https://vvpost.dev/schemas/v1/connector.json
checkSchemaVersion(doc, 'environment') // { ok, version, doc, migrated } or { ok: false, issues }
```

## Rules beyond shape

- **Environment:** a variable with `isSecret: true` may only hold the value `__REQUIRED_SECRET__`
  (the real value lives in the encrypted local vault, outside the project). A real secret in a
  committed file fails validation, and so does the placeholder in a non-secret variable. The
  `value` must match the declared `type`.
- **Connector:** endpoint ids unique within the connector, scenario ids unique within the
  endpoint, no header repeated with different casing in the same object, and a connector can't
  inherit from itself. Cycles between different connectors and a missing parent depend on the
  whole catalog: the app's inheritance resolver (`packages/core/src/connectors/resolve.ts`) flags
  the error on the connector and the Catalog shows it, along with the inheritance conflicts
  ([precedence](../../docs/architecture.md#inheritance-precedence-and-conflicts)) (a chain header
  with the same name as the auth header, more than 16 levels). Assertions: `exists`/`notExists`
  take no `expected`, comparisons require a number, `matchesSchema` requires a schema, and
  `status`/`responseTimeMs` don't accept text operators.
- **Connector auth:** one type per `type`, and the error points only to the chosen type. OAuth2
  `password` requires `username` and `password`; login accepts a single body (`json`, `form` or
  `body`); mTLS requires `cert` and `key` together, or `pfx` on its own.
- **Secret engine:** the chosen mode requires its matching section, `storageFile` is a `.json`
  relative to the workspace (no `..` and no absolute path), the vault URL is HTTPS, and
  `enforceMemoryOnly` only accepts `true` (Zero-Disk Footprint).
- **Plugin manifest:** `main` is relative and inside the plugin folder (no `..` and no absolute
  path), at least one contribution, node types and protocols unique within the plugin, unique field
  keys, `select` with `options` and its `default` among them. Node types are namespaced
  (`acme.greet`), and `http`/`https` aren't adapter protocols.
- **Flow with inheritance:** a flow doesn't inherit from itself, `defaults` headers aren't repeated
  with different casing, scenario ids are unique, and `"basePath": false` is only valid on the login
  node (with `cache`). `defaults.auth`, `defaults.tls`, `scenarios` and `examples` use the same
  definitions as the connector (the `$ref` points to the `$id` of `connector.json`). Whether the
  base exists and the login has the expected shape only the whole workspace can tell: `compileFlows`
  (`packages/core/src/flows/inherit.ts`) flags the problem in the file
  ([docs/flows.md](../../docs/flows.md#flow-inheritance)).
- **Plugin node in a flow:** `plugin.node` or `plugin.adapter`; `connector` and `ignoreHttpErrors`
  only with `adapter`. Whether the contribution exists and the config matches its fields only the
  app knows (it depends on the installed plugins): the node fails with `PLUGIN_UNAVAILABLE` or
  `CONFIG_ERROR`.

## Authentication and mTLS

`config.auth` and `config.tls` are inherited whole along the `extends` chain: a child that defines
`auth` replaces the parent's (`{ "type": "none" }` turns it off), with no field-by-field merging.
Every string accepts `{{VAR}}` from the active environment, and secrets should come from variables
with `isSecret: true`. Quick Request runs auth in the main process.

```jsonc
"auth": { "type": "bearer", "token": "{{ACCESS_TOKEN}}" }              // header/prefix optional
"auth": { "type": "apiKey", "name": "X-Api-Key", "value": "{{API_KEY}}", "in": "header" }
"auth": { "type": "basic", "username": "{{USER}}", "password": "{{PASSWORD}}" }
"auth": {
  "type": "oauth2",
  "grantType": "client_credentials",          // or "password", with username/password
  "tokenUrl": "/oauth/token",                 // absolute or relative to baseUrl
  "clientId": "{{CLIENT_ID}}",
  "clientSecret": "{{CLIENT_SECRET}}",
  "scope": "billing.read",
  "clientAuthentication": "basic",            // or "body"
  // optional: where the access_token goes. Default: Authorization with "{{$tokenType}} {{$token}}".
  // "{{$token}}" alone drops the Bearer prefix; "in": "query" sends it as a query parameter.
  "inject": { "in": "header", "name": "X-Access-Token", "value": "{{$token}}" }
}
"auth": {
  "type": "login",
  "request": { "url": "/auth/login", "json": { "user": "{{USER}}", "password": "{{PASSWORD}}", "otp": "{{$totp:MFA_SEED}}" } },
  "token": "body.data.accessToken",           // or headers.<name>
  "expiresIn": "body.data.expiresIn",         // or a fixed ttlSeconds
  "inject": { "in": "header", "name": "Authorization", "value": "Bearer {{$token}}" }
}
"auth": {
  "type": "oauth2",
  "grantType": "authorization_code",          // login in the system browser
  "authUrl": "https://login.example.com/authorize",
  "tokenUrl": "https://login.example.com/token",
  "clientId": "{{CLIENT_ID}}",
  "redirectUri": "http://127.0.0.1:8765/callback", // optional; default: a free port on /callback
  "pkce": true                                // default
}
"auth": { "type": "digest", "username": "{{USER}}", "password": "{{PASSWORD}}" }
"auth": { "type": "ntlm", "username": "{{USER}}", "password": "{{PASSWORD}}", "domain": "CORP" }
"auth": {
  "type": "awsSigV4",
  "accessKeyId": "{{AWS_ACCESS_KEY_ID}}",
  "secretAccessKey": "{{AWS_SECRET_ACCESS_KEY}}",
  "sessionToken": "{{AWS_SESSION_TOKEN}}",    // optional
  "region": "sa-east-1",
  "service": "execute-api"                    // s3, lambda...
}
"auth": {
  "type": "oauth1",
  "consumerKey": "{{CONSUMER_KEY}}",
  "consumerSecret": "{{CONSUMER_SECRET}}",
  "token": "{{TOKEN}}",
  "tokenSecret": "{{TOKEN_SECRET}}",
  "signatureMethod": "HMAC-SHA1"              // or HMAC-SHA256, PLAINTEXT
}
"tls": { "cert": "certs/client.crt", "key": "{{CLIENT_KEY_PATH}}", "ca": "certs/ca.pem" }
```

`tls` paths are relative to the workspace folder (or absolute). Private keys shouldn't be
committed: point `key` to a variable holding the local path.

### Ignoring server certificate errors

For staging with a self-signed (or expired, or other-host) certificate, a request can skip
verifying the server certificate, like `curl -k`. Three levels, the most specific wins:

```jsonc
"config": { "tls": { "insecure": true } }         // connector (and flow-base defaults.tls): every endpoint of it and of its children
{ "id": "health", "insecureTls": true, ... }      // endpoint: true skips, false verifies even with tls.insecure inherited
"request": { "url": "/health", "insecureTls": true } // flow request node (and the Quick Request tab, in the Inspector)
```

`tls.insecure` follows the `tls` rule (a child that redefines `tls` redefines all of it). The
connector's auth flow (token, login) goes with the same setting as the request. Every result over
https without verification carries `insecureTls` and shows a "TLS not verified" warning (app,
`vvpost run`, MCP). When the AI turns it on through MCP, the connector or flow is marked for review,
as with auth changes. The global switch (Settings > Network, `vvpost --insecure`) still applies to
every request.

## Pre and post scripts

`config.scripts` (on the connector, inherited along the chain) and `scripts` (on the endpoint) have
`pre` and `post`, JavaScript with the `vv` API
([docs/quick-request.md](../../docs/quick-request.md#pre-and-post-scripts)):

```jsonc
"scripts": {
  "pre": "vv.request.headers['X-Tenant'] = vv.variables.get('TENANT')",
  "post": "vv.test('status 200', () => vv.expect(vv.response.status).to.equal(200))"
}
```

In a flow, the request node accepts `"scripts": false` (skips the connector's and the endpoint's
scripts), `"fromScript": "<node>"` (the request goes out as a `javascript.request-script` node left
it), and `"requestScripts": { "pre", "post" }`, the node's own scripts, which run after the
connector's and the endpoint's, like those of a Quick Request request saved as a flow.

## Development

Requires Node {{> value packages/schemas/package.json#engines.node version}}+ (tests run TypeScript directly, with no build).

```bash
npm install
npm run generate   # regenerates src/types/*.ts from schemas/*.json
npm run verify     # generated types up to date + typecheck + tests
```

The files in `src/types/` are generated: change the schema and run `npm run generate`.
`npm run verify` fails if someone forgets.

Schemas are compiled on demand, on the first validation of each type, so they don't weigh on the
app's startup.
