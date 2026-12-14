**English** · [Português](security-model.pt-BR.md)

# Security model

VVPost treats secrets as first-class data: the real value lives only in the
[local vault](#local-vault) (encrypted, outside the project folder) or in memory, and every surface that sends data
out (commits, exports, history, CLI, MCP, plugins, webhooks) goes through a check. This page
describes the guarantees, and the limits that apply to anything that fires requests without a human in the loop.

## Local vault

The real values of `isSecret` variables live in a vault per workspace (or project) folder,
outside that folder: in `<userData>/vault` (on Linux, `~/.config/vvpost/vault`; `VVPOST_VAULT_DIR` overrides it),
one file per folder, encrypted with AES-256-GCM and readable and writable only by its owner. The key is one per
OS user and lives in the system keychain:

| System | Where the key lives |
| --- | --- |
| macOS | Keychain (through `security`) |
| Windows | Credential Manager, protected by the user's DPAPI, through a native module (`@napi-rs/keyring`) without spawning a process, so it works with PowerShell blocked. Without the module, DPAPI through PowerShell from `%SystemRoot%`; a key already in DPAPI moves to the Credential Manager on first read |
| Linux | Secret Service: GNOME Keyring or KWallet (through libsecret's `secret-tool`) |
| No system keychain (container, Linux without libsecret, Windows without the native module and with PowerShell blocked) | A `vault.key` file in the vault folder, owner-only. Once a system keychain shows up, the key moves there and the file is removed |

The app, the CLI and the MCP server read the same vault. Backing up, syncing or `git add -f`-ing the project folder
carries no values, and the vault file alone can't be opened. A vault encrypted with a different key
(another session without Keychain access, for example) raises an error instead of reading as empty, and it isn't
overwritten. `VVPOST_VAULT_KEY` (32 bytes in base64) supplies the key directly, for those who need it.

The old format, a plain-text `.vvpost/secrets.local.json` inside the project, migrates on its own on
first read: the values go into the vault (winning over the ones already there), the vault is verified and the
file is deleted. CI has no vault: secrets arrive through `VVPOST_SECRET_<VAR>` or
`--secrets` ([CLI](cli.md)).

## Secret Sanitizer

Everything that goes to the AI over MCP, to the CLI's terminal output and reports, to the history and to
exports passes through the Secret Sanitizer: every known vault value, every token obtained by
auth and every credential field is replaced with `[REDACTED_SECRET]` before it leaves. The AI reads schemas and
responses, runs scenarios and edits the project, but no credential reaches it through VVPost, and
auth is applied by VVPost itself ([MCP](mcp.md)). What this guarantee covers, and what it leaves out,
is in [reading a secret and using a secret](#reading-a-secret-and-using-a-secret) and in
[what isn't guaranteed](#what-isnt-guaranteed).

**A credential the API returns under another name.** Credential fields are recognized by name
(`token`, `password`, `client_secret`, `apiKey`...). When the API returns a credential in a field
whose name doesn't look like one (`chave_acesso`, `code`, `hash`), mark the field in the schema with
`"x-sensitive": "secret"`: the Secret Sanitizer then treats it like the other credential fields, in
any response, and the value comes out as `[REDACTED_SECRET]`. It's the same mark used for
[personal data](#personal-data-and-the-agent), with the value `secret`; the AI can't remove it, and the
**Secrets** module shows the marked fields ([Secret Engine](secret-engine.md#environments-variables-and-secrets-in-the-app)).

## Reading a secret and using a secret

These are two different protections, and VVPost gives different guarantees for each.

**Reading.** No secret value leaves VVPost for the agent. This holds for every output path of the
MCP server: each tool's result and each error message (network and validation errors included),
HTTP responses (body, headers, `Set-Cookie` and `select` fields), the request built by `plan`,
Python node logs and each node's output in `execute_flow`, webhook events, pages, the
project document and the references found by `find_references` or swapped by `replace_references` (including a value someone
pasted into a page or a flow description), resources and prompts. The same goes for the
CLI's terminal output and reports, and for the history. Plugin nodes don't run over MCP. Each path
has a test in `test/secret-leaks.test.ts`, with values generated on every run and searched for raw,
in JSON, URL-encoded, form-encoded, base64 and hex.

**Using.** The agent can fire requests with a connector's auth without knowing the credential:
that's what lets it run scenarios and `execute_dry_run`. VVPost limits this use but doesn't prevent it:

| The agent tries to | What happens |
| --- | --- |
| Send the credential to another host | Refused: with a connector, only paths on the `baseUrl` origin are allowed, and a redirect to another origin drops the credential headers. |
| Change the auth, the `baseUrl`, the token URL or a credential header, or put `{{SECRET}}` in a body, query or header | The connector gets flagged and accepts only `plan: true` until you review it in the app (or `--approve-review`). |
| Reference `{{SECRET}}` in `overrides` or assertions | Refused. |
| Write `{{SECRET}}` into a flow, or a Python or plugin node | `{{SECRET}}` is refused; the code only runs after you review it. |
| Fire against a production environment | Only `plan: true`, even with `--allow-env`. |
| Create a new endpoint on the same origin and call it with the inherited auth, or call an existing write endpoint (`POST`, `DELETE`) | **Allowed** within the limits: `--allow-methods GET,HEAD` restricts it to reads, `--allow-env` picks the environments, `--rate` caps the rate and `--read-only` sends nothing. |

For an agent that shouldn't change real data, run MCP with `--allow-methods GET,HEAD` (or
`--read-only`) and keep environments with real data protected.

What falls outside both guarantees is in [what isn't guaranteed](#what-isnt-guaranteed).

## Personal data and the agent

The Secret Sanitizer handles credentials. Personal data (CPF, email, phone, card number) that an
API returns is business data and, unless it's marked, reaches the AI just as it reaches the app. To keep it
from getting there, mark the fields in the project's schemas with `x-sensitive`:

```json
{
  "type": "object",
  "properties": {
    "cpf": { "type": "string", "x-sensitive": "cpf" },
    "nome": { "type": "string", "x-sensitive": "name" },
    "emails": { "type": "array", "items": { "type": "string", "x-sensitive": "email" } },
    "endereco": { "$ref": "schema:Endereco", "x-sensitive": "address" }
  }
}
```

The value is `true` or the type: `cpf`, `cnpj`, `email`, `phone`, `card`, `rg`, `name`, `address`,
`birthDate` or `document` (`true` and unknown types become `pii`). `secret` is not personal data:
it marks a credential, which the [Secret Sanitizer](#secret-sanitizer) masks as `[REDACTED_SECRET]`. The mark works in any
schema in the project: [shared schemas](catalog.md#shared-schemas), `bodySchema` and the
schema of a response example. OpenAPI import keeps it, and OpenAPI export writes it back.

**How masking works.** The MCP server collects the marked names across the workspace and replaces the value of those
fields with `[REDACTED_PII:<type>]`, at any depth, before the Secret Sanitizer runs and before the
preview is truncated. The rule goes by field name, like the one for credential fields: an `email`
marked in one schema is masked in every response from every endpoint (it errs on the safe
side). A marked field that is an object or a list is removed entirely. It also applies to truncated JSON, to
`key=value` pairs in queries and forms, and to a header with the same name.

**Where it applies.** To all execution data that goes to the AI: the body, headers and `select` fields
of `execute_dry_run` responses, the URL and body built by `plan`, the actual and
expected value of each assertion (inside the message too), the `captures`, and the output, logs and error of
each `execute_flow` node, plus the URL, query, headers and body of webhook events. The AI's
assertions run against the already-masked response: an `equals` against the real CPF fails, and
pass/fail doesn't reveal the value. What the AI reads from the project itself (`get_source`, the documentation,
an example written in a file) doesn't change: that's what the team put under version control.

**For humans, nothing changes by default.** The app (Quick Request, scenarios, Flow Studio, history) and
the CLI show the real values, unless the team or the organization asks otherwise (see
[personal data for people](#personal-data-for-people) below).

**Default detection.** For unmarked fields, VVPost can recognize data by format: CPF and CNPJ with a valid
check digit, cards from known networks that pass Luhn, and emails and phone numbers with an area code and
separator (or `+55...`). It's off by default, because a format also matches things that aren't personal data (a
system email address, for example). Turn it on in `.vvpost/privacy.json`, versioned with the workspace (it applies
to the team; in a project, both the project's file and the root's apply):

```json
{ "$schema": "https://vvpost.dev/schemas/v1/privacy.json", "agent": { "detect": ["cpf", "email"] } }
```

`"detect": true` turns on every type. You can also turn it on with `--pii-detect` (or `--pii-types cpf,email`) on
`mcp.js`, and through the Enterprise policy (`agentPiiDetection`, below). The strongest setting wins: nothing turns off
what something else turned on, and nothing turns off masking of marked fields. An invalid `privacy.json`
makes the tools refuse with `INVALID_CONFIG` rather than carry on without detection.

**The AI can't remove the mark.** `edit_project` (and every AI write to the project) refuses a batch that removes
`x-sensitive` from a field (personal data or `secret`); adding it is fine. Removing it is up to you, in the app or in the file.

**In the app.** The **Secrets** module shows, under "Sensitive fields in responses", each marked
field, its mark and where it is (shared schema, body or response example), and turns on or off, in
the open folder's `.vvpost/privacy.json`, pattern detection for the agent and masking for people.
Whatever the workspace root or the organization turned on shows as on and can't be turned off there.

**Enterprise policy.** With the Enterprise module, the `agentPiiDetection` field of the Control
Plane policy (organization or project) turns on detection in the app's MCP server and in `mcp.js`, as part
of the [central agent policy](mcp.md#central-policy-enterprise-module). Without the policy (not signed in,
Control Plane unreachable), the server falls back to its most restrictive mode, which also masks by format.

Limits: the mark goes by name, so personal data in an unmarked field, in a format detection
doesn't know (a name in free text, an address), gets through. For real customer data, the rule
still stands: point the AI at environments with test data, and use `x-sensitive` as the second line of defense.

## Personal data for people

The same masking can apply to people using the app and the CLI. That's useful when the team tests against an
environment with real data and whoever is looking at the screen shouldn't see it (support, demos, screen
recordings). There are two ways to turn it on:

- in the workspace's `.vvpost/privacy.json`, versioned, for the team:

  ```json
  { "$schema": "https://vvpost.dev/schemas/v1/privacy.json", "people": { "mask": true, "detect": ["cpf"] } }
  ```

  `detect` is optional and applies only to people (agent detection stays in `agent.detect`);
  without `mask: true`, nothing changes;
- through the organization, by disabling the `piiVisible` feature (like the [disabled features](#disabled-features),
  through the Control Plane policy or `VVPOST_DISABLE_FEATURES=piiVisible`). Then the fields
  marked with `x-sensitive` are masked, plus whatever `people.detect` detects, if set.

**Where it applies.** In the app: the Quick Request response (body, headers, the URL and headers sent,
tests, variables and script logs), scenario and flow results, WebSocket, SSE and Socket.IO
messages, webhook events and the history (the list, the detail view and
anything saved from there). In the CLI: the terminal output and the `vvpost run` reports (`--json`,
`--junit`), the `--history` history and the `vvpost webhooks` lines. The structure doesn't change: a
node's name, a scenario's id and a header's name stay; only the value is masked.

An invalid `privacy.json` never means masking is off: `vvpost run` stops before any
request (exit code `2`), and the app masks the marked fields and logs the error.

**What doesn't change.** The network: the request goes out with the real value, and the server receives what
it always did. The request template in the history stays as it was typed, so it can be replayed. What's
written in the project files (an example, an environment variable) shows as is: that's what the
team versioned. And it's a screen barrier, not an access control: anyone with the environment's credentials can still
call the API outside VVPost.

## Dispatch limits

Every tool that fires requests without a human checking each one goes through a
`RequestGuard` (`packages/core/src/policy/request-policy.ts`), applied in `sendHeadless` after inheritance and
before auth. A refusal becomes `POLICY_DENIED` with the reason; refusals don't count toward the limits.

| Rule | What it checks |
| --- | --- |
| `allowMethods` | Allowed HTTP methods. |
| `allowEnvironments` | Allowed environments (`""` means no environment). |
| `allowOrigins` | Origins: `https://api.exemplo.com`, `https://*.exemplo.com` (subdomains only) and `http://localhost:*`. |
| `maxRequests` | Total per execution (one node call). |
| `rate` | Sliding window: N requests in T ms. |
| `maxConcurrent` | Concurrent requests; the extra ones wait their turn (and leave the queue if cancelled). With `concurrencyPerEnvironment`, the count is per environment. |
| `maxTimeoutMs` | Ceiling on the timeout the caller asks for. |

| Who fires | Policy |
| --- | --- |
| User (Quick Request, scenarios, Flow Studio) | No guard: a human fired it. The dispatcher timeout and the connector origin rule (below) still apply. |
| AI over MCP (`execute_dry_run`) | One guard per server: 60 requests per minute, 4 concurrent per environment (a batch over three environments doesn't make one wait for another), timeout up to 60 s. `--allow-methods` restricts methods (blocked before sending, with `plan: true` always allowed), `--allow-env` restricts environments (a [protected environment](#protected-environments) only accepts `plan: true` even when allowed), `--rate` sets the rate (anything over it waits for the window rather than failing) and `--read-only` sends nothing. Up to 200 requests per call, polling attempts included (`--max-requests` changes it). The AI only reaches connector endpoints, not arbitrary URLs, and can't reference secret variables. A connector whose auth, destination or credentials were changed by the AI (`edit_project`) only accepts `plan: true` until the user reviews it. |
| AI over MCP (`edit_project`, `import_postman`) | Fires nothing. Up to 2000 operations per batch, atomic; `--no-write` (or `--read-only`) turns editing off. |
| Plugins (`ctx.http.send`) | One guard per node execution: 100 requests, 6 concurrent, timeout up to 120 s. |
| Plugins (their own network) | Only the hosts in `permissions.network` in the manifest; without that field, none (on Linux with user namespaces, inside an empty network namespace). The process can read only the plugin folder, with no writes and no subprocesses ([plugins.md](plugins.md#trust-model)). |
| Python node | Only the hosts in the node's `python.network`; without that field, none, and no subprocesses or ctypes either (a Python audit hook and, on Linux, an empty network namespace) ([flows.md](flows.md#python-node)). |
| Webhook server hook (`trigger`) | One guard per server: 60 requests per minute, 4 concurrent, timeout up to 60 s. Up to 2 runs at once and 20 queued; beyond that the event is skipped. A flow with unreviewed code, or a connector whose auth or destination was changed by the AI, doesn't fire ([webhooks](webhooks.md)). |
| Enterprise Secret Engine | The module's rule: only the provider's official hosts or hosts approved by the organization. |

Rules that apply to everyone: with a connector, an absolute URL is accepted only on the `baseUrl` origin
(inherited credentials never go to another host), and a redirect to another origin drops every
credential header: `Authorization`, `Cookie`, sensitively named ones (`X-Api-Key`, `*-Token`...) and the
connector's auth header, whatever its name. The guard governs the host's channel; a plugin's or a Python node's
own network is governed by the process sandbox, which only lets traffic out to the
declared hosts.

## Protected environments

A production environment is protected by default: its id or name contains `prod`, `prd`,
`production`, `producao`, `produção` or `live` (`env.prod`, "Produção", `prd-eu`). The environment
file decides either way with `"protected"`: `true` protects an environment with any name and
`false` releases one that looks like production.

| Who fires | In a protected environment |
| --- | --- |
| User in the app (Quick Request, scenarios, Flow Studio, history replay) | Confirms before each run, with the environment's name shown. |
| AI over MCP (`execute_dry_run`, `execute_flow`) | Only `plan: true`: builds, validates and shows the requests without sending them. This holds even when the environment is in `--allow-env`. `get_api_catalog` marks the environment with `protected: true`. |
| Webhook server hook | Doesn't fire: the event is recorded as skipped, with the reason. |
| CLI (`vvpost run`, `vvpost flow`) | No change: whoever runs the command chose the environment. |

## Secret leak guarantees

A secret is any value in the [local vault](#local-vault), any credential obtained by an
auth flow and any credential field (a sensitively named header or field, `isSecret: true`). The guarantees,
each backed by an automated test in `test/secret-leaks.test.ts` (values generated on every run and
searched for raw, in JSON, URL-encoded, form-encoded, base64 and hex):

| Surface | Guarantee |
| --- | --- |
| Commits | Environments with plain-text secrets are redacted before commit and before conflict resolution, with the values moving to the local vault; the old `secrets.local.json`, if it still exists, can't be committed. Then the leak guard (`src/main/workspace/leak-guard.ts`) checks every file in the commit and refuses with `SECRET_LEAK` if it finds a vault value (6 characters or more), a literal credential in a connector or a PEM private key. The message names the file and the variable, never the value. Conflict resolution goes through the same check before anything enters the index. Commits made outside the app (terminal, IDE) get the same check through the pre-commit hook (`vvpost guard --install`, or "Also check for secrets in commits made outside the app" in the Git menu), which checks the index against the vaults of every project in the workspace and refuses the commit; if the CLI can't be found, the hook refuses rather than skipping. |
| Exports | Postman import writes secrets only to the vault; neither the files written nor the preview sent to the UI contain any. Connectors saved by the app refuse literal credentials. MCP returns only sanitized data ([MCP](mcp.md)). |
| AI edits | `edit_project` and `import_postman` never write a secret value (not even to the vault), and they refuse, without echoing the value, a file containing a vault value, a literal credential or a credential the sanitizer knows; a `[REDACTED_SECRET]` the AI read is restored to the value that was in the file. |
| Network | A redirect to another origin carries neither credential headers nor the connector's auth header ([dispatch limits](security-model.md#dispatch-limits)). |
| Key destination | Next to each secret's value, the vault keeps the origins it may go to. Before sending with a vault secret, the MCP (`execute_dry_run`), `vvpost call` and `vvpost run` check that every origin of the connector (baseUrl, token or login URL, endpoint with an absolute URL) is on that list, and refuse (`POLICY_DENIED`, exit code 3 for call) without sending anything when it isn't: changing the baseUrl or the environment variable directly on disk, or creating a connector that cites the same key for another host, does not carry the key. Approval comes from: the first stored value of the secret, saving the connector in the app, reviewing the AI's change, and `vvpost secrets approve <environment> <connector>` in a terminal (without a terminal, it refuses). Changing the value of a secret that already has a destination does not approve a new one. A vault from before this check approves the current destinations on the first send. A secret generated by `vvpost secrets gen` (which refuses a secret any connector sends off this machine) is born approved only for the local origins it has now, possibly none: it never approves a new host on its own. Test: `test/secrets-gen.test.ts`. Test: `test/secret-destinations.test.ts`. |
| CLI | The terminal output, JUnit and JSON from `vvpost run` pass through the Secret Sanitizer, with the workspace's secrets, the ones CI injects (`VVPOST_SECRET_*`, `--secrets`) and the tokens obtained by auth; nothing is written to the workspace ([CLI](cli.md)). |
| Webhooks | A hook's signing key can only be a `{{VAR}}` reference (the schema refuses a literal value) and is read from the vault at verification time; it never appears in the event, in server responses, in messages or in the hooks shown. What the sender sends (headers, query, body) leaves through MCP (`list_webhook_events`, `get_webhook_event`) and through `vvpost webhooks` only after sanitizing; events are kept only in memory ([webhooks](webhooks.md)). |
| Logs | The history (SQLite) replaces with `__REQUIRED_SECRET__`, in the request template, sensitive headers, query parameters and body fields (JSON or form) with credential names, and keeps `{{VAR}}` as `{{VAR}}`; the resolved request, the response, assertions, logs and the report pass through the Secret Sanitizer with the workspace's secrets and the tokens seen by the dispatcher, at every level. The test reads the database and the WAL byte by byte. Loading the workspace writes nothing to the console, and the test captures console and stderr on every surface. |

## Disabled features

Some features open their own surface on the machine: third-party code (plugins), a
Python process, JavaScript scripts, a server listening on a local port (Secret Engine in
mock mode, the mock server, webhooks, MCP) or a protocol beyond HTTP. Each one can be turned off
entirely, in the app, the CLI and MCP at once:

| Id | What it turns off |
| --- | --- |
| `secretEmulator` | The Secret Engine in mock mode (the local emulator for vault APIs) |
| `pythonNode` | The Flow Studio Python node |
| `scripts` | Pre- and post-request scripts (and the JavaScript plugin that runs them) |
| `plugins` | User-installed plugins: they neither run nor install |
| `protocols` | WebSocket, SSE and Socket.IO, and plugin adapters (GraphQL, gRPC, Kafka) |
| `databases` | Database connectors: the drivers don't run in the app, the CLI or the agent ([databases](databases.md#organization-policy-enterprise-module)) |
| `mockServer` | The mock server |
| `webhooks` | The local webhook server and the webhook node |
| `mcp` | The MCP server: the tools answer `POLICY_DENIED` |
| `piiVisible` | Personal data shown in the app and the CLI: when off, it's masked ([personal data for people](#personal-data-for-people)) |

Who turns them off: the `VVPOST_DISABLE_FEATURES` variable (comma-separated ids), in any build,
and, with the Enterprise module, the organization's policy (`controlPlane.features`). The two only add up:
nothing turns back on what the other turned off. The refusal has the code `POLICY_DENIED` and states the feature and
where the decision came from; a running server stops when the policy turns it off, and the app lists what's
off under **Settings**. When the workspace declares the organization
(`.vvpost/organization.json`) and no policy has been read on this machine yet, every feature on the list stays
off until it arrives, as with [MCP](mcp.md#central-policy-enterprise-module).

This shrinks the surface of the installed VVPost; it doesn't stop whoever controls the machine from running another
binary.

## Post-quantum TLS

Every https response states its key-exchange group. The app (Electron 44) and Node 22.20+ already
offer the X25519MLKEM768 hybrid, so a server that accepts it too completes the connection without the
traffic recorded today being decryptable by a quantum computer later ("harvest now, decrypt later").
Requiring post-quantum TLS (Settings › Network, `--require-pq-tls`, `VVPOST_REQUIRE_PQ_TLS=1` or the
organization policy `network.requirePostQuantumTls`) only lets the handshake complete with
X25519MLKEM768 over TLS 1.3 and refuses http without TLS outside this computer, WebSocket and SSE over
wss/https included. The sources only add up: none turns off what another required.

## What isn't guaranteed

The guarantees above are about **reading** a secret: the value doesn't leave the vault for the AI, the terminal,
reports, history, exports or commits. **Using** the auth is a different matter. The AI doesn't know the
token, but it can fire authenticated requests through connectors, because that's how it tests.
That use is limited (the `baseUrl` origin, protected environments, methods, rate, review of auth,
destination and code), not forbidden. The limits worth knowing:

| Limit | What to do |
| --- | --- |
| In an unprotected environment, with methods allowed, the AI makes real writes against the API (that's the test) | `--allow-methods GET,HEAD` for reads only, `--allow-env` for test environments, `--read-only` so nothing goes out, and `"protected": true` on any sensitive environment |
| Business data the API returns reaches the AI; credentials are always masked, personal data only when marked with `x-sensitive` or recognized by detection | Point the AI at environments with test data and mark personal fields ([personal data](#personal-data-and-the-agent)) |
| A secret the API returns transformed (hashed, encrypted, reversed) isn't recognized | |
| A secret shorter than 4 characters is masked only when it's the whole value | Use real-length secrets |
| Code the person approved (Python node, plugin) runs with the network it declares | Review the code in the review panel before approving ([plugins](plugins.md#trust-model)) |
| A token returned by a regular endpoint (not through the connector's auth) isn't a value VVPost knows | It's masked by field name (`token`, `access_token`, `session`...) or by format (JWT, `Bearer ...`); a neutral name with a custom format gets through. Prefer obtaining tokens through the connector's auth |
| The threat model is a client that talks to VVPost only over MCP. An agent that runs as your user and also has a terminal or file access reaches whatever you can reach, outside VVPost (below) | Give the agent only the code folder and MCP, or run the client in a container or as a user without your vault |

The vault closes off accidental leaks: the file sits outside the project folder and is encrypted, so an
agent that reads the project, `.vvpost` or the vault folder itself finds no credentials (that's what
the [benchmark](benchmark-agentes.md) measures). What the vault doesn't close off is an agent that runs as your
user, has a terminal and decides to go after the key. Outside VVPost, it can reach:

- **The vault key.** Reading the vault file isn't enough: it has to ask the system keychain for the key
  with a dedicated command and decrypt the file. The system keychain hands the key to any process
  of the same user without confirmation: in the macOS Keychain (the item is created by `security`, and
  `security` itself reads it without asking), in DPAPI and in an already unlocked Secret Service session.
  Without a system keychain (container, Linux without libsecret), the key sits in the `vault.key` file next to
  the vault, and then reading your user's files is enough.
- **The vault mock.** It's off by default. Turned on with the **Secrets** button, it serves the vault's values on
  `127.0.0.1:4460` to local SDKs, without a password, because that's what it's for; it refuses
  browsers and hosts other than `localhost`, but any local process can read it while it's
  on. Turn it off when you're not using it.
- **The terminal environment.** `VVPOST_SECRET_*` and the CI's `--secrets` file are visible to
  anything running in the same shell.

A new surface gets a new test: whoever adds an output path (file, IPC, log, network to the AI)
adds the case to `secret-leaks.test.ts`.

Found a path that escapes these guarantees? Follow the [security policy](../SECURITY.md).
