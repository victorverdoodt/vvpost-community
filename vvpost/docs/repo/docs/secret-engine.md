**English** · [Português](secret-engine.pt-BR.md)

# Secret Engine: a local Secret Manager mock

VVPost emulates, on a local port, the APIs of **Azure Key Vault**, **AWS Secrets Manager** and
**HashiCorp Vault**. The application you're developing keeps using the provider's official SDK;
only the vault address changes to `http://localhost:4460`, and the values come from the
workspace's local secrets file, the same one Git Workspace uses.

## Turning it on and off

The **Secrets** button on the right of the status bar turns the mock on and off. It serves the
workspace open in the Git panel. Nothing loads until the first click: the server (Fastify) stays out
of app startup and, when on, adds about 17 MB to the main process. The server only listens on
`127.0.0.1`.

## Where the secrets come from

- **Values:** the folder's [local vault](security-model.md#local-vault), the same one used by Git
  Workspace and the Secrets module, or a JSON file `{ "<environment id>": { "<name>": "<value>" } }`
  in `localMock.storageFile` (in plain text; it must be in `.gitignore`). Edits apply immediately.
- **Served environment:** `localMock.activeEnvironment` in `.vvpost/secrets-engine.json`. Without
  that file, the first environment in `environments/` and port 4460 apply.
- **Writes:** the SDKs can create, change and delete secrets; everything goes to the same file, in
  the served environment.

## Environments, variables and secrets in the app

The **Secrets** module edits environments without opening the files:

- **New environment**, **Rename** and **Delete environment** write and delete `environments/<name>.env.obk` (the id becomes `env.<name>`).
  Deleting an environment doesn't touch its values in the local vault.
- **<environment> variables** lists every variable with its type and
  value. The value is only shown for variables that aren't secrets and don't have a credential-like
  name (`TOKEN`, `PASSWORD`, `API_KEY`...): those are masked and never leave the main process.
  **New variable**, the pencil and the trash can create, edit (type, value,
  `isSecret`, description) and delete. A variable marked as secret writes `__REQUIRED_SECRET__` to
  the versioned file and the value to the local vault.
- **Replace value**, in a configured secret's inspector, replaces the local vault
  value after a confirmation showing the environment and the impact (whatever uses `{{VAR}}` starts
  using the new value, and cached tokens are discarded). The old value isn't shown.
- **Generate**, in a missing secret's inspector, generates the value of a key the project itself defines and stores
  it in the local vault without showing it, under the rules of `vvpost secrets gen`: you pick the type (random bytes
  in hex, base64url or base64, password, UUID, HMAC SHA-256/384/512 key for JWT HS*, 128, 192 or 256-bit AES key,
  2048, 3072 or 4096-bit RSA pair, EC P-256, P-384 or P-521 pair, Ed25519 pair) and the size. For a pair, the private
  key goes to the vault and the public key is shown for copying. The secret gets the **Generated** badge, and
  **Generate another** replaces the value after a confirmation. A protected environment and a value saved by a person
  don't accept generation.
- An environment file that fails the schema (for example, a plain-text secret) shows up with the
  reason, and the app won't edit it until the file is fixed.
- **Sensitive fields in responses** lists the fields the project schemas mark with `x-sensitive`:
  `"secret"` is a credential the API returns (masked as `[REDACTED_SECRET]` by the Secret Sanitizer,
  like a vault secret) and the other values are personal data (`[REDACTED_PII:<type>]`). Two switches
  write `.vvpost/privacy.json`: pattern detection for the agent and masking for people in the app and
  the CLI ([security model](security-model.md#personal-data-and-the-agent)).

```json
{
  "$schema": "https://vvpost.dev/schemas/v1/secrets-engine.json",
  "port": 4460,
  "mode": "localMock",
  "localMock": { "activeEnvironment": "env.development" }
}
```

### Mock/Proxy toggle

When `.vvpost/secrets-engine.json` has an `enterpriseProxy` block, the status bar shows the
**Mock | Proxy** picker next to the **Secrets** button. It starts at the file's `mode`. Switching
with the engine on restarts it right away in the other mode, on the same port, and the label goes
from `Secrets: Local Mock :4460` to `Secrets: Cloud Proxy :4460`. With the engine off, the switch
only applies to the next click on **Secrets**. The choice lives in memory, per workspace, until the
app closes: the versioned file doesn't change, so nobody changes the team's mode with a click.
Without the block, the picker doesn't appear and `Proxy` won't start (the error says what's
missing). Cloud Proxy requires the VVPost Enterprise module; without it, the button shows an error
with the explanation and the picker goes back to Mock with one click.

## Azure Key Vault

```ts
import { SecretClient } from '@azure/keyvault-secrets'
import { DefaultAzureCredential } from '@azure/identity'

const client = new SecretClient('http://localhost:4460', new DefaultAzureCredential(), {
  allowInsecureConnection: true,
  disableChallengeResourceVerification: true
})
const { value } = await client.getSecret('DATABASE-URL')
```

- The Azure SDK rejects `http://` and checks that the authentication challenge comes from a parent
  domain of the vault. A vault on `localhost` can't pass those two checks, so the client needs
  `allowInsecureConnection` and `disableChallengeResourceVerification`. The same goes for the SDKs
  in other languages (the options have the same name in each).
- **Login:** any token works. For `DefaultAzureCredential` to work without an account, set
  `IDENTITY_ENDPOINT=http://localhost:4460/msi/token` and `IDENTITY_HEADER=vvpost`: the engine
  answers like App Service's managed identity endpoint.
- **Names:** Key Vault doesn't accept `_` and is case-insensitive. `database-url`, `DATABASE-URL`
  and `DATABASE_URL` find the same variable.
- **Operations:** get (with or without a version), set, list, versions (always one), properties
  update, delete with soft delete, recover and purge. Deleted items, tags and content type live in
  memory only while the mock runs.

## AWS Secrets Manager

```ts
import { SecretsManagerClient, GetSecretValueCommand } from '@aws-sdk/client-secrets-manager'

const client = new SecretsManagerClient({ endpoint: 'http://localhost:4460' })
const { SecretString } = await client.send(new GetSecretValueCommand({ SecretId: 'DATABASE_URL' }))
```

- With no code change: `AWS_ENDPOINT_URL_SECRETS_MANAGER=http://localhost:4460` (or
  `AWS_ENDPOINT_URL`). Current SDKs in every language read that variable.
- **Credentials:** any; the signature isn't checked. The region comes from the signature.
- **Operations:** `GetSecretValue`, `BatchGetSecretValue`, `DescribeSecret`, `ListSecrets` (with a
  `name` filter), `CreateSecret`, `PutSecretValue`, `UpdateSecret` and `DeleteSecret`. `SecretId`
  accepts a name or an ARN. `SecretString` only; `SecretBinary` comes back as
  `InvalidParameterException`.

## HashiCorp Vault

```sh
export VAULT_ADDR=http://localhost:4460 VAULT_TOKEN=anything
vault kv get secret/DATABASE_URL
```

- **KV v2** at `/v1/<mount>/data/...` and `/v1/<mount>/metadata/...`; **KV v1** at
  `/v1/<mount>/...`. Every mount shows the same environment.
- Each variable is a path. A text value appears as `{ "value": "..." }`; a value that's a JSON
  object appears with its own fields. Variables with `/` in the name (`payments/STRIPE_KEY`) become
  folders in the listing.
- Listing via `LIST` (hvac, node-vault) or `GET ?list=true` (CLI and the Go client).
- `sys/health`, `sys/seal-status`, `sys/mounts`, `sys/internal/ui/mounts` and
  `auth/token/lookup-self` also respond.

### Containers on this machine

With `"containers": true` in `.vvpost/secrets-engine.json`, the engine also serves the containers on this machine,
through `host.docker.internal`. That's how the VVBuilder worker in local mode reads the secrets its scenarios need.
On Linux the engine also listens on the `docker0` bridge address, which is what `host.docker.internal:host-gateway`
points to. Docker Desktop already routes `host.docker.internal` to loopback.

A container gets less than a local process. It can only read, only through the HashiCorp Vault API, and only with
the token that `vvpost secrets engine-token` prints. That token is created on first use, kept encrypted in the
folder's local vault, and never returned by any value read. `--rotate` replaces it; the old one stops working when
the engine restarts. Without the option, `host.docker.internal` gets a 403 like any non-local `Host`.

```sh
vvpost secrets engine-token          # goes into VVPOST_SECRETS_ENGINE_TOKEN in the VVBuilder .env
```

## Tested with

`@azure/keyvault-secrets` and `@azure/identity`, `@aws-sdk/client-secrets-manager`, `node-vault` and
`hvac` (Python), in `test/secret-engine.test.ts`. The E2E (`scripts/e2e-secret-engine.mjs`) turns on
the mock from the real app's status bar and reads the same secret through all three APIs.

## Security

The mock hands real development secrets to any local process, like every emulator. To reduce the
surface: it only listens on loopback, rejects a non-local `Host` (DNS rebinding) and rejects any
request with an `Origin`, which blocks pages open in the browser. With `containers`, a container on this machine also
gets read-only access to the Vault API, but only with the engine token (see [Containers on this
machine](#containers-on-this-machine)).

## Enterprise mode (Cloud Proxy)

The `enterpriseProxy` mode fetches secrets from the company's real vault, via corporate SSO, and
keeps them in memory only. Its logic lives in the **VVPost Enterprise** module, distributed under a
commercial license in a separate package. This repository (Apache 2.0) only defines the extension
points, in [`src/main/secret-engine/backend.ts`](../src/main/secret-engine/backend.ts):

- **`SecretBackend`**: where the emulators read from and write to (`list`, `get`, `set`, `delete`
  and `close`). `localMock` mode uses the local vault (or `localMock.storageFile`);
  `enterpriseProxy` mode uses the backend the module returns. SDKs keep pointing at
  `localhost:4460` with the same three APIs, with no code change.
- **`SecretAuditSink`**: receives a `SecretAuditEvent` per operation (mode, emulated API, action,
  secret name, environment and result), never the value. The event is written before the response
  goes out; if the trail fails, the operation fails (fail-closed).
- **`EnterpriseSecretsModule`**: the package contract, with `apiVersion`
  (`ENTERPRISE_API_VERSION`, currently 1), `createBackend(context)` and `audit(event)`. The context
  carries the workspace root, the already-validated `enterpriseProxy` block and `openExternal` for
  SSO login in the browser.

The engine loads the module from `VVPOST_ENTERPRISE_MODULE` (an absolute path or a package name)
or, without the variable, from the `@vvpost/enterprise` package if it's installed. With no module,
the engine won't start in `enterpriseProxy` and says what's missing; with a different
`apiVersion`, it rejects the module.

```json
{
  "mode": "enterpriseProxy",
  "enterpriseProxy": {
    "provider": "azureKeyVault",
    "upstreamVaultUrl": "https://corp-vault.vault.azure.net",
    "cacheTtlSeconds": 300,
    "enforceMemoryOnly": true
  }
}
```

### Optional Control Plane

The module can also bring a `controlPlane`
([extension points](architecture.md#extension-points-for-the-enterprise-module)), with
`activity(event)`: the core sends it the metadata of what happens on the desktop (requests with
method, host and status; scenario and flow runs; Secret Engine and MCP turned on or off), for
central auditing. The contract is in
[`src/main/enterprise/control-plane.ts`](../src/main/enterprise/control-plane.ts). No request goes
through the Control Plane.

`controlPlane` can also have `catalog()`: the organization's centralized catalog, with the
corporate connectors the module has already synced from the Control Plane (the core doesn't talk
to the server). The app registers these documents with `setSharedConnectors`
(`packages/core/src/connectors/shared.ts`), and every `loadWorkspace` loads them before the files
on disk, with the same schema validation and no literal credentials. They're read-only: the Catalog
shows their origin (`shared` in the summary), the editor refuses to open or save with their id, and
a local file with the same id is left out with a warning, so the workspace can't silently replace
the organization's connector. To customize, create a connector with `"extends"` pointing to the
shared one. The `.vvpost` format doesn't change, and without a module the list is empty.
`loadWorkspace(dir, { shared })` accepts the list directly, for the CLI and runners.
