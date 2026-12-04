**English** · [Português](README.pt-BR.md)

# VVPost documentation

VVPost is a living documentation workspace for backends. Connectors, endpoints, test scenarios,
flows, diagrams and Markdown pages are project files that reference each other instead of copying,
and the app, the CLI and the MCP server read and write those files under the same rules. That's
why the documentation can be run (every endpoint has **Try it**, "Try it"; every example can be a
scenario), checked in CI (`validate`, `lint`, `sync --check`) and maintained by an AI agent without
it ever seeing the credentials. In the app, the project opens as a workspace, with an explorer and
tabs whose editor changes with the file type. Start with the [Project document](documentation.md)
and the [Interface](interface.md).

VVPost generates the reference, diagrams and PDF from the project's specs, without AI; it doesn't
write the specs. They are written by hand in the app, imported from OpenAPI, Postman and other
formats ([Import and export](import-export.md)) or kept up to date by any AI that speaks MCP
([MCP server](mcp.md)), and in every case they land in the same files, under the same checks.

The interface comes in English and Brazilian Portuguese: it follows the system language, and
**Settings** switches it. These guides quote the English labels and show English screenshots.
Every page has a Portuguese version, linked at the top.

## User guides

| Guide | What it covers |
| --- | --- |
| [Interface](interface.md) | Tabbed workspace, explorer, the New button, modules, shortcuts, Command Palette, context menus, first steps and account |
| [Quick Request and headless auth](quick-request.md) | Sending, Params, response modes, history, connectors in Quick Request and the auth types |
| [Catalog and living documentation](catalog.md) | Inheritance tree, effective configuration, Markdown and Mermaid, body validation, editor and rich documentation in `.md` and PDF |
| [Project document](documentation.md) | Markdown with a PDF preview: template with logo, cover, header and footer, excerpt directives, C4/arc42/Diátaxis/ADR templates, Try it, CLI and MCP |
| [Send to…](publish.md) | Export the docs as a static HTML site (partner portal, Backstage, with a Changes page), as MkDocs or in a plugin's format, and publish elsewhere (Confluence Cloud in Enterprise): `vvpost.publish.json`, the plan with confirmation, `vvpost docs export` and the extension points |
| [Test scenarios](tests.md) | Scenario × environment matrix, overrides, assertions, per-environment expectations, chained scenarios, flows in the same matrix (run in parallel) and live hints that point to the doc section |
| [Import and export](import-export.md) | The VVPost bundle and importers for Postman, OpenAPI, Insomnia, Bruno, HAR and WSDL, with a review before writing |
| [Sync with the code's OpenAPI](openapi-sync.md) | For code-first teams: the code-generated spec as the source of the contract, `vvpost sync`, the drift report and `--check` in CI |
| [Rule lint](lint.md) | Style and common mistakes with JSONPath rules in Spectral format: default ruleset, team ruleset, OpenAPI, app, `vvpost lint` (SARIF and JUnit) and MCP |
| [Brand and product](brand.md) | The frontend contract: W3C DTCG tokens in `brand/`, contrast per mode, code checked against the tokens by lint, the `{{> tokens}}` and `{{> contrast}}` directives and the MCP's `get_brand` |
| [Team adoption](adocao.md) | CLI and MCP only, no app; the workspace in a central repository or in each service's; mandatory agent policy in Enterprise |
| [Git Workspace](git-workspace.md) | Commits with secret redaction, branches, pull and onboarding after a clone |
| [Flow Studio](flows.md) | Flow format, Context Engine (`$nodes`), polling, wait, assertion, the Python node, parameterized cases (`cases`) and flow hints |
| [CLI for CI/CD](cli.md) | `vvpost run`, `lint`, `export`, `import`, `sync` and `docs`, JUnit and JSON, exit codes and CI secrets |
| [Readiness](readiness.md) | What keeps the workspace from running, per environment and all at once: `vvpost doctor` and `check_readiness` over MCP |
| [MCP server](mcp.md) | The agent contract (versions, errors with `code`, atomic writes), code and docs together, how to connect clients, the live agent activity in the app, the per-call budget and what the Secret Sanitizer masks |
| [Secret Engine](secret-engine.md) | Azure Key Vault, AWS Secrets Manager and HashiCorp Vault emulator, and the extension points |
| [Response examples and mock server](mock.md) | Example responses on endpoints and the local mock server (app and `vvpost mock`) |
| [Local webhook server](webhooks.md) | Receive, inspect and replay events, signed hooks, triggering flows and scenarios, the webhook node |
| [Dev Tunnels for webhooks](dev-tunnels.md) | A public URL (Microsoft Dev Tunnel) for the webhook server: the `devtunnel` CLI without PowerShell, device-code login, temporary or persistent tunnels and `{{$webhookUrl}}` in flows |
| [Databases](databases.md) | Databases as catalog connectors: drivers downloaded on demand, read-only by default, parameters instead of values in the SQL, personal data masked and `vvpost db query` |
| [Plugin SDK and Extensions and Plugins](plugins.md) | Plugins in sandboxed processes, nodes and protocol adapters, permissions and the trust model |

## Contributor reference

| Document | What it covers |
| --- | --- |
| [Architecture and contracts](architecture.md) | Parts of the app, extension points, the authentication contract, inheritance and schema versioning |
| [Security model](security-model.md) | Secret Sanitizer, reading vs. using a secret, dispatch limits and secret leak guarantees |
| [Agent benchmark](benchmark-agentes.md) | The same maintenance task with and without VVPost: methodology, raw data and results |
| [Development](development.md) | Stack, code layout, commands, tests and performance budgets |
| [Packaging](packaging.md) | Installers, size, signing and the CLI's npm package |
| [JSON Schemas](../packages/schemas/README.md) | Connector, environment, secrets engine, flow, plugin and bundle |

VVPost Enterprise (the commercial module) has its own documentation, outside this repository. Only
the [extension points](architecture.md#extension-points-for-the-enterprise-module) the core offers it
are documented here.
