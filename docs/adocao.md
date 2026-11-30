**English** · [Português](adocao.pt-BR.md)

# Team adoption

How to bring in VVPost without changing anyone's day-to-day, where to keep the workspace and, in
Enterprise, how to make the agent policy apply to everyone.

## CLI and MCP only

The app is optional. The CLI (`npx vvpost`) and the MCP server (`vvpost-mcp`) use the same engine
(`@vvpost/core`), and almost everything the app does to a project also runs without it:

| Step | Command |
| --- | --- |
| Set up the project | `vvpost import` (OpenAPI, Postman, Insomnia, Bruno, HAR, WSDL) or `vvpost sync`, with the code-generated spec as the source ([sync](openapi-sync.md)) |
| Connect the agent | `vvpost connect <repository>` registers MCP in Claude Code, Cursor, Copilot or Codex and writes the rule into `CLAUDE.md`/`AGENTS.md` ([CLI](cli.md#vvpost-connect)) |
| Document | `vvpost docs init --template c4` (or `arc42`, `diataxis`, `adr`) and `vvpost docs` |
| Check in CI | `vvpost sync --check`, `vvpost validate`, `vvpost lint` and `vvpost run` |
| Protect commits | `vvpost guard --install` |
| Store secrets | `vvpost secrets set <environment> <VAR>` writes to the [local vault](security-model.md#local-vault), with the value typed without echo or read from stdin; `vvpost secrets list` shows what's missing ([CLI](cli.md#vvpost-secrets)) |

The agent edits connectors, scenarios, flows and pages over MCP. People who don't use the app keep
the HTTP client and editor they already have. In CI, secrets come in through `VVPOST_SECRET_<VAR>`
or `--secrets`. The AI never writes a secret.

## Where the workspace lives

The workspace is a folder of JSON and Markdown. Two models work, and you can mix them:

- **A central repository for the organization.** One repository with a
  [project](git-workspace.md#projects) per service and what's shared (corporate auth,
  environments) at the root, used by everyone. Each code repository points to it with
  `vvpost connect ../service-repo --project <id>`. This is the model where shared bases work with
  nothing extra.
- **Inside each service's repository.** A folder (for example `api/`) in the code repository itself,
  versioned and reviewed in the same PR as the change. `vvpost sync --check` runs in that
  repository's CI. Bases shared across services arrive in one of two ways: copied to the workspace
  root (a Git submodule, for example) or, in Enterprise, through the Control Plane's
  [centralized catalog](cli.md#centralized-catalog-in-ci), which the app and `vvpost-mcp` sync on
  their own after login and CI receives with `--catalog` (`vvpost-mcp` also accepts `--catalog`,
  for those running without the module).

## Mandatory agent policy (Enterprise)

The organization's configuration comes from the Control Plane, not from a file on each person's
machine. Before login, all that's needed is its address, which arrives in one of two ways:

- **The workspace declares it.** `.vvpost/organization.json`, versioned with the workspace, with
  `{ "controlPlane": "https://vvpost.contoso.com", "project": "payments" }`
  ([details](mcp.md#the-workspace-declares-the-organization)).
- **The person registers it.** `vvpost login https://vvpost.contoso.com --project payments`, for
  those working outside an organization workspace ([CLI](cli.md#vvpost-login)).

With the address, the Enterprise module fetches the IdP and the login client from the Control
Plane, opens the login and, once signed in, applies the
[central policy](mcp.md#central-policy-enterprise-module) and the catalog, reread during the session.
The policy only restricts the local options and fails closed: without login or without a Control
Plane, MCP sends nothing to the APIs and writes nothing to the project.

**Anyone who doesn't sign in, or uses the Community build.** In a workspace that declares the
organization, MCP stays in its most restricted mode even without the Enterprise module: it reads
the catalog and the documents and neither sends nor writes anything. Because automatic login only
opens for a confirmed host (through `vvpost login` or the app's sign-in button), a cloned repository
can't lead anyone to a fake login.

No client-side check alone stops someone who controls the machine from deleting the file or running
a different binary. What enforces the policy in that case lives on the server and with IT:

- **Credentials only through the broker.** With `secretsBroker` in the project policy, the
  secrets for corporate APIs stay in the organization's vault and are only handed to people who
  signed in and have a role on the project. An MCP without login has no credential to call those
  APIs.
- **Allowed MCP servers, set by IT.** AI clients accept managed configuration (in Claude Code,
  managed settings distributed via MDM) that limits which MCP servers a developer can use. Allow
  only `vvpost-mcp` with the Enterprise module.
- **The audit trail.** Every agent call under the policy becomes an `mcpToolCall` event in the
  organization's audit log.

`~/.vvpost/enterprise.json` is still accepted for organizations without a Control Plane (only the
secrets Cloud Proxy with SSO), and it applies only when neither the workspace nor `vvpost login`
points to a Control Plane.
