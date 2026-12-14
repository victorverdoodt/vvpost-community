**English** · [Português](readiness.pt-BR.md)

# Readiness: what keeps it from running

A workspace can look healthy and still be unable to run anything. The catalog loads fine, the
connectors resolve, the endpoints show up on screen, and every scenario fails minutes later because
the secret has no value on this machine, the environment doesn't define a variable used in the
`baseUrl`, or the local API isn't up. Whoever finds out by running the scenarios loses time, and an
AI agent tends to read the failure as a bug in the code.

Readiness checks this up front, per environment, and returns **every blocker at once**, each with
the next step. The idea came from `check_readiness` in NVIDIA's Auto-Ontology, which separates "the
catalog loads" from "something can actually run".

## How to use it

| Where | How |
| --- | --- |
| Terminal and CI | `vvpost doctor` (`--env dev`, `--no-probe`, `--json -`). Exits with 0 when ready and 2 when something blocks. CI secrets (`VVPOST_SECRET_*`, `--secrets`, `--var`) are loaded before the check, as in `vvpost run`. |
| App | **Secrets** module, **Readiness** section: **Check** (with the probe) or **Without probing**, every environment at once with the one on screen highlighted, each finding with its next step and, when it is a variable, a shortcut to it. Uses the app's proxy settings. |
| Agent (MCP) | `check_readiness` (`environmentIds`, `probe`, and `flowId` or `connectorId`/`endpointId` for a single test). The server instructions ask the agent to call it before the first `execute_dry_run` and whenever a dispatch fails for no clear reason. It's in the `contrato` and `tudo` profiles. |

## One test only

With `flowId` (or `connectorId` and `endpointId`), `check_readiness` checks only what that test uses,
the same rule the app follows when the person runs it: the connectors of the flow's nodes (with
`extends` applied) and the variables cited by the nodes and endpoints. A variable or secret that only
another connector or endpoint uses doesn't block it. A secret without a value that the test cites is a
blocker; a name the environment doesn't declare may come from a case or an earlier node, so it isn't. A
public endpoint (`requiresAuth: false`) goes without the connector's auth, so the auth's variables don't
count. The report brings `scope.connectors`.

## What gets checked

For each environment (or "no environment", when the workspace has none), looking at what every
request of each connector uses: `baseUrl`, `basePath`, headers, mTLS, the names cited in its scripts and auth, with inheritance applied (the same function as the app's Quick Request warning).

| Code | Level | When |
| --- | --- | --- |
| `missing-secret` | blocker | A secret used by the auth, the headers or the `baseUrl` has no value in the local vault or in CI. The hint includes the `vvpost secrets set` command. |
| `missing-secret` | warning | An environment secret with no value that no connector uses in those fields (a scenario or flow may still use it). |
| `undefined-variable` | blocker | The connector uses `{{VAR}}` and the environment doesn't declare `VAR`. |
| `no-base-url`, `invalid-url` | blocker | The connector has relative endpoints but no `baseUrl`, or the assembled URL (including the token or login URL) isn't `http(s)`. |
| `unreachable` | blocker | The origin of the `baseUrl` or the token URL doesn't accept a TCP connection: refused, DNS that doesn't resolve, no route, or no answer within 3 s. |
| `connector-error` | blocker | The connector doesn't resolve (missing parent, a cycle in `extends`). |
| `empty-catalog` | blocker | The project has no connectors. |
| `file-ignored` | warning | A file was left out of the catalog (`vvpost validate` shows the problem). |

Over MCP, findings at the `agent` level are included too; they limit only the AI (the user runs
normally): a protected environment (`protected`), an environment outside `--allow-env`
(`not-allowed`), a server in `--read-only` mode, and a connector or flow awaiting the user's review
(`review-pending`). Each environment carries `canExecute` and, over MCP, `agentCanExecute`.

## What doesn't get checked

The response lists in `unverified` what the check doesn't cover, so nobody reads "ready" as more
than it is:

- **Auth.** An accepted credential and an issued token are only confirmed by running a scenario.
- **TLS, route and status.** The probe only opens the TCP connection and closes it: not a single
  byte goes to the API, so it's safe for protected environments too.
- **Origins behind a proxy.** When the HTTP client uses a proxy for that origin, a direct connection
  says nothing, and the origin gets `ok: null`.

No secret value appears in the output: the report goes through the Secret Sanitizer, and secrets
show up by name only.
