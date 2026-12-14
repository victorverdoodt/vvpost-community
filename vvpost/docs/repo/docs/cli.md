**English** · [Português](cli.pt-BR.md)

# CLI for CI/CD (`vvpost`)

`vvpost` runs the workspace's test scenarios and flows without opening the
app, for CI/CD pipelines. It isn't a reimplementation: it uses the same engine as the app (the undici
dispatcher, headless auth with inheritance, the Context Engine, plugins and the Secret Sanitizer), which lives in
`packages/core` (the `@vvpost/core` package) and runs on plain Node. What passes in the app passes in CI, and vice versa.

## Installing and running

There are three ways to get `vvpost`, all with the same engine:

| Way | Command | Requirement |
| --- | --- | --- |
| npm package | `npx vvpost run ...` (or `npm i -g vvpost`) | Node {{> value packages/cli/package.json#engines.node version}} or newer |
| With the app installed | `vvpost run ...` (the `.deb` puts it at `/usr/bin/vvpost`; for other systems, see [packaging.md](packaging.md#the-vvpost-command-in-the-installer)) | Nothing beyond the app: it runs on the app's Electron with `ELECTRON_RUN_AS_NODE=1` |
| From source | `npm ci && npm run build && node out/main/cli.js run ...` | Node {{> value package.json#engines.node version}} or newer |

The npm package also ships the MCP server as `vvpost-mcp` (with the same options as `node out/main/mcp.js`).
How it's built and published is in [packaging.md](packaging.md#cli-npm-package-npx-vvpost).

## Commands

| Command | What it does |
| --- | --- |
| `vvpost run` | Runs scenarios and flows and writes the report. Without filters, it runs the scenarios of every connector that has scenarios and every flow in the workspace (base flows and request flows count as the connectors and endpoints they are, without running twice). |
| `vvpost report` | Builds the formats of a saved JSON report without running anything: `vvpost report report.json --html report.html --markdown summary.md --junit junit.xml`. Useful to build the HTML from an old job's artifact. `vvpost report compare before.json after.json` compares two reports ([regressions](#comparing-with-the-previous-run)). Exits with 2 if the file isn't a `vvpost run` JSON report. |
| `vvpost projects` | Lists the [workspace's projects](git-workspace.md#projects) and marks the current one. `--json -` returns JSON. |
| `vvpost list` | Lists connectors (with each one's scenarios, inheritance already applied, and the file, which for a base flow is the base's), environments and flows. `--json -` returns JSON. `--profiles` lists the [execution profiles](tests.md#execution-profiles) with how many tests each one picks. |
| `vvpost migrate` | Converts `.connector.vvpost.json` connectors (with their endpoints inside) into [flows](flows.md#converting-connectors-into-flows): one base per connector and one request flow per endpoint, one per file, with the docs moved next to the base. A schema copied across several endpoints (from an old OpenAPI import) becomes a [shared schema](catalog.md#shared-schemas) in `schemas/`. `--dry-run` only shows what would change, `--connector <id>` (repeatable) limits the conversion and `--json -` returns the plan as JSON. Shared connectors and those that don't fit the flow format stay as they are, with the reason. Exits with 2 if the conversion is refused (nothing is written). With `--obk`, it replaces the project's JSON files (connectors, flows, environments and schemas) with their Open Backend pair in the same place (`x.connector.obk`, `x.flow.obk`, `x.env.obk`, `X.schema.obk`): it only removes the JSON after checking that the `.obk` reads back to the same value, and whatever doesn't stays in JSON, with the reason. VVPost no longer opens these files in JSON, so this is the way back into the catalog; the project's new files are created in `.obk`. `--to-json` goes the other way (each `.obk` back to its JSON pair, with the `$schema`), for a tool that only reads the old format. |
| `vvpost doctor` | The workspace's [readiness](readiness.md): per environment and all at once, secrets without a value, variables the environment doesn't define, invalid URLs and APIs that won't accept a connection (TCP only, nothing is sent), with CI secrets applied. `--env` narrows it, `--no-probe` opens no connections and `--json -` returns JSON. Exits with 2 if anything is blocking. |
| `vvpost validate` | Checks JSON, schemas and inheritance for every file in the workspace, and whether the documentation keeps up with the definitions: a project-document directive or a `{#id}` section in a connector's `.md` pointing at something that doesn't exist, a default body outside its `bodySchema`, a [response example](mock.md#schema-checked-examples) outside its `schema`, the [declared plugins](plugins.md#plugins-declared-in-the-workspace) in `vvpost.plugins.json` and the [execution profiles](tests.md#execution-profiles) in `.vvpost/profiles.json`. Exits with 2 if anything has a problem. A scenario that checks a 4xx status (a negative test, which sends an invalid body on purpose) is not checked against the schema. Any other scenario body outside the schema is a warning; with `--strict`, it counts as a problem. With `--lint`, lint errors fail too and its warnings are shown; with `--lint --strict`, lint warnings fail as well, and `--fail-on <level>` (`error`, `warn`, `info` or `hint`) picks the level. |
| `vvpost lint` | Checks the project's [style rules and common mistakes](lint.md): those in the team ruleset at `.vvpost/ruleset.yaml` (Spectral format, JSONPath rules) or in `vvpost:recommended`, plus OpenAPI rules on the exported spec when the ruleset asks. Output as text, JSON, JUnit and SARIF ([below](#vvpost-lint)). Exits with 2 on an `error`-level finding or an invalid ruleset. It complements `validate`: `vvpost validate --lint` runs both, and lint errors fail it too. |
| `vvpost export` | Writes the VVPost bundle (`.vvpost.bundle.json`) of the workspace or a selection, or, with `--format`, a Postman collection (with the Postman environments next to it) or an OpenAPI 3.1 spec ([formats](import-export.md#exporting-to-postman-and-openapi)), or, with `--format zip`, the project folder or the whole workspace as a `.vvpost.zip` ([below](#workspace-or-project-zip)), without any secret value. Exits with 1 if the export is refused because of a secret. |
| `vvpost import <file \| folder \| URL>...` | Imports VVPost bundles, Postman collections/environments, OpenAPI 3.x/Swagger 2.0 specs (JSON or YAML, file or URL), Insomnia exports, Bruno collections (folder, `.bru` or JSON), HAR, WSDL, `.proto` and GraphQL schemas (the server too: `grpc://host:port` through reflection, a `/graphql` URL through introspection) ([formats](import-export.md#importing-from-insomnia-bruno-har-and-wsdl)) into the workspace, and opens a VVPost `.zip` as a workspace or project ([below](#workspace-or-project-zip)), through the same write layer as the app. With `--reimport <connector>`, it rereads the spec the connector came from and merges what changed ([Reimporting the spec](import-export.md#reimporting-the-spec)). Exits with 2 if any file has a problem (nothing is written). |
| `vvpost sync` | Syncs the project with the OpenAPI spec generated from code, with `--check` for CI, and the docs with the code diff ([below](#vvpost-sync)). |
| `vvpost webhooks` | Starts the [local webhook server](webhooks.md) until `Ctrl+C`: writes one line per event and per trigger and runs the hooks' triggers. Options: `--port`, `--env` (the environment for signatures and triggers), `--secrets` and `--var` as in `run`, `--json -` (NDJSON, without headers or body) and `--tunnel` / `--tunnel-id <id\|auto>` (a public URL through a [Dev Tunnel](dev-tunnels.md)). |
| `vvpost search <query>` | Relevance search over page sections, the catalog and the code facts, all local, with the matching line; `--focus <id>` shows what is linked to an object ([below](#vvpost-search)). Exits with 1 when nothing matches. |
| `vvpost call [<endpoint>]` | Calls a catalog endpoint from the terminal, with the credential from the vault and the MCP server's guards ([below](#vvpost-call)). With no arguments, lists the environments, endpoints and schemas. |
| `vvpost mock` | Starts the [mock server](mock.md) until `Ctrl+C`: each endpoint answers with the response examples saved on it, at `basePath` + `path`. Options: `--port` (default `$VVPOST_MOCK_PORT` or `4490`), `--connector` (repeatable) and `--json -` (NDJSON). Writes the routes to stderr and one line per request to stdout. |
| `vvpost guard` | The app's commit leak guard, for commits made outside the app: checks what's in the Git index (the next commit) against the vaults of every project in the workspace, in any encoding, and refuses a literal credential in a connector or flow, a PEM private key and the old-format `.vvpost/secrets.local.json`. Exits with 1 if it finds anything, naming the file and variable, never the value. `--all` checks every tracked file (for CI or the first run), `--json -` returns JSON and `--install` installs the pre-commit hook in the repository (the same one as the app's Git menu), which uses the `vvpost` on the PATH or, without one, the CLI of whoever installed it. A pre-commit hook that isn't VVPost's isn't overwritten: the message shows the line to add. |
| `vvpost plugin <subcommand>` | For plugin authors: `keygen --out <file.key>` creates the signing key (Ed25519 and ML-DSA-65, post-quantum), `sign <folder> --key <file.key>` writes `vvpost-plugin.sig.json`, `pack <folder> [--key] [--out]` builds the `.zip` (signing first) and shows the SHA-256 and the registry entry, and `verify <folder\|package>` checks the signature (0 valid, 1 unsigned or invalid). For authors: `dev <folder>` reloads on every save and shows (as JSON with `--json -`) what each page drew or the error, with the screenshot ([the development loop](plugins.md#the-development-loop-vvpost-plugin-dev)). For the catalog: `build`, `check-entry`, `submit` (builds from the commit, signs and opens the pull request on the index), `search`, `info`, `install` and `sources`. No workspace needed. See [Publishing a plugin](plugins.md#publishing-a-plugin). |
| `vvpost <namespace> <command>` | The commands of an enabled plugin (`contributes.commands`), like `vvpost vvbuilder jobs`: `vvpost <namespace>` lists the commands and `--help` shows the arguments. Connector credential from the vault, `--env`, `--workspace`, `--project`, `--json` and `--yes` (a destructive command asks first). Exits with 0, 1 (the plugin failed), 2 (usage) or 3 (policy). With a page with containers in the same plugin, `vvpost <namespace> containers status|up|stop|down|connect`. See [Commands in the CLI and tools in MCP](plugins.md#commands-in-the-cli-and-tools-in-mcp). |
| `vvpost schema <connector>/<endpoint>` | Shows and edits the endpoint's body fields (the `bodySchema` behind the typed form) without writing JSON Schema ([below](#vvpost-schema)). |
| `vvpost docs` | Generates rich Markdown documentation, with Mermaid diagrams, for the project, a connector, an endpoint or a request (the same as the app's "Generate documentation"). With `vvpost.docs.json`, the project comes out as the [project document](documentation.md), following the template. No secret value goes in. |
| `vvpost docs init` | Creates the template (`vvpost.docs.json`) and the source document (`docs/projeto.md`); `--template` (`api-guide`, `c4`, `arc42`, `diataxis`, `adr` or one from the project) and `--title`. |
| `vvpost docs templates` | Lists the documentation templates. |
| `vvpost docs export` | Writes the documentation as a static HTML site (or in a plugin exporter's format, such as MkDocs) to the target folder from `vvpost.publish.json`, with the Changes page; `--target`, `--out`, `--label`, `--force`. Guide in [publish.md](publish.md#in-ci-vvpost-docs-export). |
| `vvpost docs files` | Writes the repository's `.md` files (README, guides) from the project's source pages (`repository` in `vvpost.docs.json`), with the directives filled in and the Mermaid diagrams as images; `--check` only checks and exits with 1 when a file is out of date (for CI). Guide in [documentation.md](documentation.md#repository-files). |
| `vvpost docs translated` | Marks translations (`page.<lang>.md`) as up to date with the current native page, after you've checked the text: the same as **Mark as up to date** in the app. |
| `vvpost connect [repository]` | Connects a code repository to VVPost in one step ([below](#vvpost-connect)): registers the MCP server with the AI clients and writes the VVPost rule into the repository's `CLAUDE.md`/`AGENTS.md`. |
| `vvpost secrets list \| set \| rm \| approve` | The values of secret variables in the [local vault](security-model.md#local-vault), without the app ([below](#vvpost-secrets)). |
| `vvpost login <url>` | VVPost Enterprise: registers the organization by its Control Plane address, confirms the host and checks the login ([below](#vvpost-login)). |
| `vvpost docs agents` | Shows the `CLAUDE.md`/`AGENTS.md` snippet that tells the AI to document in VVPost; with `--out <file>`, appends it to the file once. |
| `vvpost docs skills --out <repository>` | Writes VVPost's recipes (set up the project, rename an integration, deprecate an endpoint, test with a data set) to the repository's `.claude/skills`; Claude Code lists name and description and loads a recipe when the task matches. `vvpost connect` and `install_agent_rules` write them too. |

Every command accepts `--workspace <folder>` (default: `$VVPOST_WORKSPACE` or the current folder) and
`--project <id>` (default: `$VVPOST_PROJECT`). In a workspace with [projects](git-workspace.md#projects),
a folder inside a project means that project, and `--project` picks another one.

### `run` options

| Option | Effect |
| --- | --- |
| `--workspace <folder>` | VVPost workspace (default: `$VVPOST_WORKSPACE` or the current folder). |
| `--env <ids>` | Environments, comma-separated or by repeating the option; `all` uses every one. Scenarios form the scenario × environment matrix, as in the app; each flow runs once per environment (and, with `cases`, once per case). Without `--env`, it runs with no environment. |
| `--connector <id>` | Only this connector's scenarios (repeatable). |
| `--scenario <filter>` | Only `<endpoint>` or `<endpoint>/<scenario>` (repeatable), in every chosen connector. |
| `--flow <id or file>` | Only this flow (repeatable). With `--connector` and no `--flow`, no flow runs, and vice versa. |
| `--tag <tags>` | Only the tests (scenarios, flows and cases) with any of these tags, comma-separated or by repeating the option. Combined with `--connector`, `--scenario` and `--flow`, it applies within what they chose. See [Groups and filters](tests.md#groups-and-filters). |
| `--exclude-tag <tags>` | Tests with these tags don't run, nor the ones that depend on them (`dependsOn`); they show up in the report as excluded, without failing. |
| `--skip <test>` | Doesn't run this test nor the ones that depend on it (repeatable): `<endpoint>/<scenario>`, `<connector>/<endpoint>/<scenario>`, `<flow>` or `<flow>#<case>`; `*` matches any text (`orders/*`). |
| `--filter <expression>` | An expression like `dotnet test --filter`'s: `"tag=smoke & !(tag=slow \| id~payment)"`. An error in the expression is a usage error (exit code 2). |
| `--profile <id>` | Runs with an [execution profile](tests.md#execution-profiles) from `.vvpost/profiles.json`: its environments, selection, concurrency, data and vars. Filters given on the command line add up with the profile's; `--env`, `--concurrency`, `--data`, `--junit`, `--json`, `--html` and `--markdown` replace them. A profile that doesn't exist, or that cites an environment, connector or flow that doesn't exist, is a usage error (exit code 2). |
| `--secrets <file>` | Secrets in a JSON file `{ "<environment>": { "VAR": "value" } }`, added to those in the machine's [local vault](security-model.md#local-vault). |
| `--catalog <file>` | Shared connectors, read-only (repeatable). Accepts the response of the Control Plane's `GET /api/v1/catalog?project=<id>`, a list of connectors or a single connector. See [Centralized catalog in CI](#centralized-catalog-in-ci). |
| `--var NAME=value` | Overrides a variable's value in every environment that declares it, for example a preview deploy's URL (repeatable). A variable whose value cites another (`API_URL` = `{{BASE_URL}}/api`) takes the value given here too. |
| `--data <file>` | A CSV with a header or JSON (a list of objects): scenarios run once per row, with the columns available as `{{column}}` and `{{$data.column}}` and the row number as `{{$iteration}}`. Flows run once, as without the option. See [data-driven runs](tests.md#data-driven-runs). |
| `--junit <file>` | Writes the JUnit XML report. |
| `--html <file>` | Writes the [HTML report](#reports-and-the-secret-sanitizer): a single file, no scripts or outside resources, to read and send to someone. |
| `--markdown <file>` | Writes the Markdown summary (up to 64 KB) for `$GITHUB_STEP_SUMMARY` and PR comments. |
| `--report-url <url>` | Where the HTML will be published (the job artifact): the Markdown links to it. Without it, the link is the `--html` file name. |
| `--baseline <file\|last>` | Compares with a saved JSON report (the previous job's) or, with `last`, with the latest run of the same profile (or the same command) in the `--history` database. Regressions, fixes, slowdowns and flaky tests go to the terminal and the reports ([regressions](#comparing-with-the-previous-run)). |
| `--fail-on-regression` | With `--baseline`: exits with 1 only if something got worse (passed and now fails, or a new test that fails); failures already in the baseline don't change the exit code. Configuration errors (2) and interruption (130) stay. |
| `--json <file>` | Writes the JSON report; `-` writes it to stdout in place of the text output. |
| `--quiet` | Shows only failures and the summary. Each failed scenario, and each flow node with an error, shows the method and URL below it as they were built (with `pathParams` already encoded and `{{VAR}}`s still unresolved). |
| `--no-color` | No colors (also with `NO_COLOR`, or when output isn't a terminal). |
| `--strict` | An invalid file in the workspace also counts as a configuration error. Without it, the file is skipped with a warning. |
| `--no-plugins` | Doesn't load plugins: plugin nodes fail with `PLUGIN_UNAVAILABLE`. |
| `--history <level>` | Records the run in the app's history, with each scenario's and flow's requests: `metadata`, `headers` or `full`. Without the option, nothing is recorded. A failure to record only warns on stderr. |
| `--history-db <file>` | History database (default: `$VVPOST_HISTORY_DB` or the `vvpost.db` in the app's `userData` folder). On its own, it records at the `headers` level. |
| `--concurrency <n>` | Flows (each one in each environment) running at the same time, from 1 to 64. Default `4`. Flows with a webhook node run one at a time at the end, because there's a single receiver. A flow with `dependsOn` waits for its dependencies in the same environment and is skipped if one doesn't pass ([order between flows](flows.md#order-between-flows)); the report comes out in dependency order, dependencies first. Scenarios already run 4 requests at a time. |
| `--port <n>` | Port for the webhook server, which `run` starts only when a flow has a webhook node (default: the one in `.vvpost/webhooks.json`, `$VVPOST_WEBHOOK_PORT` or `4480`). The URL goes to stderr. |
| `--proxy <url or off>` | Proxy for every request (HTTP, HTTPS or SOCKS5, with user and password in the URL if needed). Without the option, whatever `HTTPS_PROXY`, `HTTP_PROXY`, `ALL_PROXY` and `NO_PROXY` say applies, as with curl; `off` turns it off. Loopback never goes through the proxy. |
| `--insecure` | Doesn't verify servers' TLS certificates (self-signed, expired, wrong host). |
| `--require-pq-tls` | https only with post-quantum key exchange (X25519MLKEM768, TLS 1.3) and http only to this computer; also with `VVPOST_REQUIRE_PQ_TLS=1`. |
| `--ca <file>` | An extra PEM CA, added to the system's (repeatable). |
| `--cookie-jar <file>` | Reads cookies from the file and writes the run's cookies back to it at the end (JSON, mode 600). Without the option, the cookie jar lasts only for the run: a login that returns `Set-Cookie` serves the scenarios and flows that follow. |

### `export` options

| Option | Effect |
| --- | --- |
| `--format <format>` | `vvpost` (default), `postman` (a v2.1 collection plus a `<name>.<environment>.postman_environment.json` per environment, next to it), `openapi` (OpenAPI 3.1 as JSON, or YAML if `--out` ends in `.yaml`/`.yml`) or `zip` (the project or workspace folder, [below](#workspace-or-project-zip)). Postman and OpenAPI carry connectors and endpoints; scenarios and flows only go in the bundle. |
| `--connector <id>` | Only this connector, with all its endpoints (repeatable). |
| `--endpoint <connector/endpoint>` | Only this endpoint of the connector (repeatable). |
| `--env <ids>` | Only these environments. Secret variables go out as `__REQUIRED_SECRET__`. |
| `--flow <id>` | Only this flow; the connectors it uses come along (repeatable). |
| `--no-scenarios`, `--no-docs` | Without the test scenarios, without the Markdown documentation. |
| `--name <name>` | Bundle name. |
| `--out <file>` | Where to write (default `<folder>.vvpost.bundle.json`, `.postman_collection.json` or `.openapi.json` in the current folder); `-` writes only the main file to stdout. |

Without filters, it exports everything. The chosen connectors' parents (`extends`) always come along.

### `import` options

| Option | Effect |
| --- | --- |
| `--conflict <mode>` | For ids that already exist: `merge` (default; adds only new endpoints, scenarios and variables, and the project's flow stays), `rename` (imports alongside with a different id) or `replace`. |
| `--dry-run` | Only lists the files that would change. |
| `--reimport <connector>` | Rereads the OpenAPI spec from the connector's (or its root's) `source.location` instead of taking files. |
| `--spec-wins` | On reimport, an endpoint edited in the project and changed in the spec takes the spec's version (by default the project's is kept). |
| `--prune` | On reimport, deletes endpoints that were removed from the spec (by default they're kept). |
| `--json -` | The result as JSON on stdout (with `sync`: each endpoint updated, in conflict or out of the spec). |

Secret values found in the files go to the [local vault](security-model.md#local-vault), encrypted and outside the folder.

```bash
vvpost export --workspace ./api --flow checkout --env dev --out checkout.vvpost.bundle.json
vvpost export --workspace ./api --format postman --env dev,prod --out loja.postman_collection.json
vvpost export --workspace ./api --format openapi --connector loja --out loja.openapi.yaml
vvpost import checkout.vvpost.bundle.json --workspace ./outro-projeto --dry-run
vvpost import https://api.exemplo.com/openapi.json --workspace ./api
vvpost import ./colecao-bruno captura.har servico.wsdl --workspace ./api
vvpost import --reimport loja-de-pets --prune --workspace ./api
```

### `vvpost lint`

| Option | What it does |
| --- | --- |
| `--ruleset <file>` | A different ruleset (YAML or JSON) in place of `.vvpost/ruleset.yaml`. |
| `--fail-on <level>` | Exits with 2 from this level up: `error` (default), `warn`, `info` or `hint`. |
| `--json <file>` | JSON report (`version`, `ruleset`, `summary`, `issues` and `findings` with `code`, `severity`, `file`, `line`, `label`, `message`, `hint`, `path` and `target`); `-` writes it to stdout in place of the text. |
| `--junit <file>` | JUnit XML: one suite per file and one failing case per finding at the `--fail-on` level or above. |
| `--sarif <file>` | SARIF 2.1.0, with paths relative to the folder the CLI runs from, for GitHub code scanning; `-` writes it to stdout. |
| `--quiet` | The text shows only errors and warnings (the reports carry everything). |
| `--fix` | Before linting, fixes architecture diagrams that diverge from the catalog ([automatic fixes](documentation.md#automatic-fixes)) and lists the files as `corrigido: ...` on stderr. |

```bash
vvpost lint --workspace ./api
vvpost lint --fail-on warn --sarif lint.sarif --junit lint.xml
vvpost validate --lint --strict
```

### `vvpost sync`

The OpenAPI spec generated from code as the source of the contract ([guide](openapi-sync.md)): rereads the spec of
each linked connector and applies what changed, with the spec winning on contract fields and
VVPost keeping scenarios, examples, docs, flows, environments and the connector's config.

```bash
vvpost sync --link ./openapi.yaml --connector pagamentos   # links an existing connector
vvpost sync                                                  # applies what changed in the spec
vvpost sync --check                                          # CI: exits with 1 if VVPost differs from the spec
vvpost sync --check --fail-on breaking                       # CI: only when something breaks
```

| Option | What it does |
| --- | --- |
| `--check` | Doesn't write; exits with 1 on drift and with 2 if the spec can't be read. |
| `--fail-on <drift\|breaking>` | With `--check`: any difference (default) or only breaking changes. |
| `--connector <id>` | Only this connector's spec (repeatable). |
| `--link <file\|URL>` | Links `--connector` to the spec and syncs. |
| `--prune` | Deletes endpoints that were removed from the spec. |
| `--keep-edits` | What was edited in VVPost stays (default: the spec wins). |
| `--dry-run` | Shows what would change, without writing and without failing. |
| `--json -` | The report as JSON. |
| `--code` | Only the [diff sync](documentation.md#sync-from-the-code-diff); with `--check`, exits with 1 if anything is left. |
| `--since <ref>` | With `--code`: compare with this commit, tag or branch (default: the last `--done`, or `HEAD`). |
| `--done` | Marks the docs up to date: the next comparison starts from the current commit. |
| `--create <connector>` | New API, code first: the code's routes the catalog lacks become endpoints of the connector (created with the environment's URL), the API starts (`npm start`) and each route's response becomes an example and a scenario; the source page gets the section citing the endpoints, errors and configuration. The same as the MCP's `sync_code { create }`. |

Without options, `vvpost sync` also reads the Git diff ([diff sync](documentation.md#sync-from-the-code-diff)):
it swaps in pages and diagrams the name that changed in the code and lists what's left, with file and line. With
no connector linked to a spec, that's all it does. `--check` still covers only the spec, for existing CI setups.

### Workspace or project zip

`vvpost export --format zip` writes the folder as it is into a `.vvpost.zip`
([what goes in and what's left out](import-export.md#workspace-or-project-as-zip-vvpostzip)): inside a
project, or with `--project`, the project; at the root, the whole workspace with every project. Filters
(`--connector`, `--env`...) don't apply here. `--out` picks the file (default `<folder>.vvpost.zip`) and
`--name` the name in the manifest. Exits with 1 if the zip would contain a secret value.

`vvpost import <file.zip>` decides based on the `--workspace` folder:

| Folder | What happens |
| --- | --- |
| Empty, or doesn't exist yet | The zip opens there as a workspace (a project zip becomes a single-project workspace). |
| A workspace | A project zip, or a workspace zip without projects, comes in as a new project: `--as <id>` changes the id (the folder name) and `--name` the name. An id that already exists is refused. |

`--dry-run` only says what it would do. Nothing that already exists is overwritten, and secrets arrive without values.

```bash
vvpost export --workspace ./api --format zip --out loja.vvpost.zip               # the whole workspace
vvpost export --workspace ./api --project estoque --format zip                   # only the estoque project
vvpost import loja.vvpost.zip --workspace ./loja-copia                           # new workspace
vvpost import estoque.vvpost.zip --workspace ./outro --as estoque-legado          # new project
```

### `docs` options

| Option | Effect |
| --- | --- |
| `--connector <id>` | Documents only this connector, with all its endpoints. Without a filter, the whole project. |
| `--endpoint <id>` | Only this endpoint of the connector; `<connector>/<endpoint>` makes `--connector` unnecessary. |
| `--scenario <id>` | Only this request (scenario) of the endpoint; `<endpoint>/<scenario>` makes `--endpoint` unnecessary. |
| `--out <file>` | Where to write (default `<folder>.docs.md` in the current folder); `-` writes to stdout. |
| `--generated` | For the project, the generated reference even when there's a project document. |
| `--strict` | Exits with 1 if any directive in the project document has an error (diagnostics go to stderr). |

The document includes the effective inheritance with the source of each value, the auth (credential fields only
as `{{VAR}}`), schemas and examples, scenarios with overrides and assertions, the written documentation
(`*.connector.vvpost.md`), the flows that use each endpoint, the variables used with their
value per environment (secrets by name only) and the inheritance, auth, sequence and flow diagrams plus the
project map. The text goes through the Secret Sanitizer and is refused if it still contains the value of a
workspace credential.

```bash
vvpost docs --workspace ./api --out docs/api.md
vvpost docs --endpoint connector.billing.v2/charge_customer --out -
```

### `vvpost connect`

Run it in the workspace folder (or with `--workspace` and `--project`) and pass the code repository it
documents. For each client, the MCP server gets registered and the VVPost rule goes into the instructions
file that client reads, already pointing at the workspace and project. With the rule in place, a request about
the code alone ("remove route X") also updates the catalog, the pages and the PDF.

| Client (`--client`) | MCP server | Rule |
| --- | --- | --- |
| `claude` | `claude mcp add --scope local` (stays on your machine, out of git) | `CLAUDE.md` |
| `cursor` | The repository's `.cursor/mcp.json` | `AGENTS.md` |
| `vscode` (Copilot) | The repository's `.vscode/mcp.json` | `AGENTS.md` |
| `codex` | `codex mcp add` | `AGENTS.md` |
| `opencode` | The repository's `opencode.json` (`mcp` key) | `AGENTS.md` |

Outside Claude Code, which already loads MCP tools only when needed, the server runs with `--nucleo`: those
clients send every definition on every request, and the core cuts the list from 44k to 13k characters (see
`docs/mcp.md`).

Without `--client`, it uses whatever the repository and the machine already use (the `.cursor` and `.vscode` folders, `opencode.json`, the
`claude` and `codex` CLIs); with none of those, Claude Code. The server runs over stdio, next to the CLI, with
`--workspace`, `--project` and `--repo`; with `--http <url>` (e.g. `http://127.0.0.1:4470`), the client
uses the app's server, and with `$VVPOST_MCP_TOKEN` set, the client's file reads the token from the
environment, never the value. If the client's CLI isn't installed, the output gives the command to run by hand and
`connect` exits with 1. `--dry-run` only says what it would do, and running it again doesn't duplicate anything. The app's
**MCP & AI** module does the same through the **Choose repository and connect** button.

```bash
vvpost connect ../estoque-api --project estoque
vvpost connect ../estoque-api --client claude,cursor --dry-run
```

### `vvpost schema`

Without options, it lists the endpoint's body fields (path, type or accepted values, description;
`*` marks required ones). Changes go through the same write layer as the app and MCP
(`setBodyField` and `setBodySchema`): the connector is validated before writing and, on error, nothing changes.

| Option | Effect |
| --- | --- |
| `--set <path>:<type>` | Creates or changes a field. Types: `string`, `integer`, `number`, `boolean`, `object`, `array`. Path: `valor`, `cliente.nome` or `itens[].sku` (a field of the list's objects); objects along the path are created. |
| `--required`, `--description <text>`, `--enum <a,b>`, `--format <format>`, `--items <type>` | Together with `--set`: required, description, accepted values, string format (`date`, `date-time`, `email`, `uuid`...) and the type of a list's items. |
| `--remove <path>` | Removes a field (repeatable). |
| `--from-body` | Generates the schema from the endpoint's default body (types and formats from the values, nothing required). |
| `--file <schema.json>` | Replaces the whole schema with a JSON Schema. |
| `--clear` | Removes the schema from the endpoint. |
| `--dry-run` | Only shows what would change. |
| `--json -` | Writes the resulting JSON Schema to stdout. |

```bash
vvpost schema loja/criar_pedido --from-body
vvpost schema loja/criar_pedido --set entrega:string --required --enum normal,expressa
vvpost schema loja/criar_pedido --set 'itens[].sku:string' --required --description "Código do produto"
vvpost schema loja/criar_pedido --remove observacao --json -
```

### `vvpost call`

The [MCP](mcp.md) `execute_dry_run` from the terminal: for a person to query an API without building the
request, and for an AI agent to call the API without loading an MCP tool (one turn less per query). Inside a
repository it finds the workspace in `api/` or `vvpost/` by itself.

```bash
vvpost call                                             # environments, endpoints (query and response) and schemas
vvpost call loja-api.listarPedidos -q status=cancelado --select 'pedidos[].id'
vvpost call listarPedidos -q status=cancelado --where motivoCancelamento="endereço errado" --count --sum totalCentavos
vvpost call GET /pedidos/ped-1001 --env homolog
```

| Option | Effect |
| --- | --- |
| `<endpoint>` | `<connector>.<endpoint>`, just `<endpoint>` when it is unique, or `GET /path` (path parameters come from the path). |
| `--env <id>` | The environment. Without it, the only one that is not protected. |
| `-q k=v`, `-p k=v`, `-H k=v` | Query, path parameter and header (repeatable). `-q k=` drops the endpoint's default query. |
| `--body <json\|@file>` | The request body. |
| `--select a,b` | Only these body fields (`pedidos[].id`). |
| `--count`, `--sum`, `--avg`, `--min`, `--max`, `--distinct`, `--group-by`, `--where k=v`, `--from` | The math done by VVPost (the `aggregate`), over the only list in the response or the one in `--from`. `--aggregate <json>` passes the whole spec. |
| `--plan` | Only builds the request. |
| `--json` | The whole response as JSON. |

The guards are the MCP server's: the credential comes from the vault and is masked in the output, personal data
comes out masked (`x-sensitive` and `.vvpost/privacy.json`), the Control Plane policy applies, and a protected
environment (production) only takes `--plan`: firing stays with the person, in the app. Exits 0 on a 2xx or 3xx
response, 1 on 4xx, 5xx or a failed assertion, 2 on a usage error and 3 when the policy refuses.

### `vvpost search`

The same search as [MCP's `search_docs`](mcp.md#search-the-documentation-and-the-catalog), for whoever is in the
terminal (and for an agent without MCP): BM25 over the sections of the `.md` pages, the endpoints, schemas,
connectors and flows, the code facts (tables, migrations, jobs, queues, configuration) and the environment
variables (never their values), without a model or the network.

```bash
vvpost search "cancel order"                       # the most relevant sections and objects, with the matching line
vvpost search "POST /orders" --kind endpoint       # endpoints only (--kind repeatable)
vvpost search --focus endpoint:shop/create-order   # what is linked to it: the page that cites it, the body schema
vvpost search "order items" --kind fact            # code facts only: table:order_items, with the migration's file
vvpost search --focus table:orders                 # the page section that describes the table
```

Each result comes with its id (`docs/orders.md#cancellation`, `endpoint:shop/create-order`, `table:orders`), the section's line, the title with
the ones above it and the text line that matches best; a superseded item says by which one. `--limit` changes how
many (default 8), `--budget` the size of the `--focus` map (default 3000 characters) and `--json -` returns JSON.
Exits with 0 when it finds something, 1 when nothing matches and 2 on a usage error.

[Meaning search](mcp.md#search-the-documentation-and-the-catalog) is optional and stays off until `vvpost search --install-semantic`
(about 700 MB, checksummed, into the user's folder or `VVPOST_SEMANTIC_DIR`). Once installed, `search` and MCP use it
on their own; `--no-semantic` searches without it and `--uninstall-semantic` deletes it. `vvpost search --index`
only builds the index (with `--json -`, one JSON line per step), as the app does when it opens.

### `vvpost db`

Queries against a connector's database, with the password from the vault and the driver downloaded on the first
use; read-only by default, writes only where the environment allows and never in a protected one. Options,
exit codes and the guards: [Databases](databases.md#from-the-terminal).

### `vvpost secrets`

The values of `isSecret` variables in the folder's local vault (the project's, with `--project` or from inside
it), the same one the app and `vvpost run` read. No command ever shows a value.

| Command | Effect |
| --- | --- |
| `vvpost secrets list` | Each secret variable per environment, `configurado` (set) or `pendente` (pending). `--json -` for JSON. |
| `vvpost secrets set <environment> <VAR>` | Stores the value. In a terminal, it asks for the value without echoing what you type; in a pipe, it reads all of stdin (without the trailing newline). Only accepts a variable declared with `"isSecret": true` in the environment. |
| `vvpost secrets gen <environment> <VAR>` | Generates a random value and stores it without showing it (`--format`: `hex` (default), `base64url`, `base64`, `password`, `uuid`, `hmac-sha256`, `hmac-sha384`, `hmac-sha512`, `aes`, `rsa`, `ec` or `ed25519`; `--size` in the recipe's unit, e.g. 3072 for `rsa` and 384 for `ec`; for a pair, the public key is printed and in the JSON; `--rotate` replaces a value VVPost generated before; in the app, the Generate button in the Secrets module). For keys the project itself defines (JWT signing key, internal token, dev database password), so an agent working on a feature doesn't stall waiting for someone to fill it in; the agent runs it through the MCP's `vvpost_cli`. Refuses a protected (production) environment, a secret that already has a value saved by a person, and a secret a connector sends off this machine (a third party's credential: `secrets set`). The generated secret is approved only for the local destinations it has now. `secrets list` shows it as "generated (dev)". |
| `vvpost secrets rm <environment> <VAR>` | Deletes the value from the vault. |
| `vvpost secrets approve <environment> <connector>` | Approves the connector's current destinations for the vault secrets it uses: shows each secret and the new host and asks for confirmation in the terminal (without a terminal, exits with 3). `call`, `run` and the MCP refuse to send a secret to a destination that wasn't approved ([security model](security-model.md#secret-leak-guarantees)). |

The value never goes on the command line, which ends up in the shell history and the process list.

```bash
vvpost secrets set dev API_TOKEN                      # asks for the value
pass show api/dev | vvpost secrets set dev API_TOKEN  # from a password manager
vvpost secrets list
```

### `vvpost login`

VVPost Enterprise. Registers the organization on the machine by the Control Plane's address, without
`enterprise.json`: the module fetches the IdP and the login client from the Control Plane (`GET
/api/v1/discovery`, public), confirms the host and opens the login in the browser to check it. The
policy, the vaults and the central catalog come from the Control Plane after login, every session.

```bash
vvpost login https://vvpost.contoso.com --project payments
```

`--project` is the Control Plane project and `--env` the broker environment. The host confirmed here
also allows MCP's automatic login in workspaces that declare this organization
([organization.json](mcp.md#the-workspace-declares-the-organization)). Tokens stay in memory only:
each process (the app, MCP) does its own login.

### Exit codes

| Code | When |
| --- | --- |
| `0` | Every scenario passed and every flow finished with no failed node. |
| `1` | A scenario failed or errored (including a missing secret or a refused connection), or a flow finished with a failed node. |
| `2` | Usage or configuration: an invalid option, a workspace, environment, connector or flow that doesn't exist, nothing to run, a connector with broken inheritance, an invalid flow or, with `--strict`, an invalid file. |
| `130` | Interrupted (Ctrl+C or SIGTERM). In-flight requests are cancelled and the partial report is written; a second Ctrl+C exits immediately. |

### Disabled features

`VVPOST_DISABLE_FEATURES` turns off whole features (comma-separated ids: `pythonNode`,
`scripts`, `plugins`, `protocols`, `databases`, `mockServer`, `webhooks`, `secretEmulator`, `mcp`,
`piiVisible`), as in the
[security model](security-model.md#disabled-features). With the Enterprise module, `run`,
`validate`, `list`, `mock` and `webhooks` also apply the organization's list: that of the signed-in account
or, in CI, the last one `vvpost login` saved on this machine. Anything turned off fails with
`POLICY_DENIED`.

## Secrets in CI

`isSecret` variables stay out of Git. In CI, the values only live in memory,
with nothing written to the workspace, through three paths, from weakest to strongest:

1. `VVPOST_SECRET_<VAR>`: applies to every environment that declares `VAR`. It's the simplest option with
   GitHub Actions or GitLab secrets.
2. `--secrets <file>`: one value per environment, in the local vault's format.
3. `--var NAME=value`: if the variable is `isSecret`, the value also goes into the secrets, never into
   the environment as plain text.

A secret that no path filled in only fails when something uses it: the scenario ends with
`CONFIG_ERROR` and the CLI exits with 1.

## Centralized catalog in CI

With VVPost Enterprise, corporate connectors live in the Control Plane catalog and the
workspace only has the connectors that inherit from them (`"extends": "corp.base"`). In the app, the
Enterprise module syncs the catalog on its own; in CI, download the snapshot and pass it with `--catalog`:

```bash
curl -fsS -H "Authorization: Bearer $VVPOST_CP_TOKEN" \
  "https://cp.contoso.com/api/v1/catalog?project=payments" > catalog.json
vvpost run --catalog catalog.json --env hml
```

The rules are the app's: a shared connector is read-only, a workspace file
with the same id is skipped with a warning (and counts as an error with `--strict`), and a catalog
connector with a credential written out in full is left out. `list` shows the source
(`shared:cp.contoso.com/payments@org:3`), and `validate` checks inheritance against the catalog.

The catalog also publishes flows ([flows.md](flows.md), Flow inheritance): a base with the
login as a node (for example, the corporate auth several APIs use) and request flows that
inherit from it. The base comes in as a shared connector, the requests come in as its endpoints,
and the workspace's bases and requests inherit with `"extends": "<id>"`, as from a connector. The
base's login runs once and the token works for every API that inherits from it. The rules are the same
as for connectors: read-only, a local id that matches is skipped, and a flow with a credential written out
in full is left out.

## Reports and the Secret Sanitizer

All CLI output (terminal, JUnit, JSON, HTML and Markdown) goes through the same Secret Sanitizer as MCP ([security model](security-model.md)), since
CI logs and artifacts are usually visible to more people than the workspace is. The workspace's and
CI's secrets, tokens obtained by headless auth, session cookies and the values of headers
and fields with sensitive names come out as `[REDACTED_SECRET]`, also when encoded as URL, form, JSON and
base64. The surface test lives in `test/secret-leaks.test.ts` ([guarantees](security-model.md#secret-leak-guarantees)).

- **JUnit**: one `testsuite` per connector (`scenarios.<connector>`) and one per flow and environment
  (`flow.<id> [<environment>]`). Each scenario is a `testcase` with `classname` `<connector>.<endpoint>`
  and name `<scenario> [<environment>]`; a failed assertion becomes a `<failure>` with expected and actual, and a request
  error becomes an `<error>`. In flows, each node is a `testcase`: an error becomes `<failure>`, a skipped
  node becomes `<skipped>`, and the node's logs go in `<system-out>`. Each suite has `<properties>`
  with `vvpost.environment`, `vvpost.profile`, `vvpost.commit`, `vvpost.branch` and `vvpost.version`,
  when there are any.
- **Text**: a scenario or node whose error matches a [live hint](tests.md#live-hints) gets the line
  `dica: <title> (<page>#<anchor>)`; in the JSON, the hint goes in `hints`, with the preview.
- **JSON** (`version: 1`): `outcome` (`passed`, `failed`, `error` or `canceled`), the totals, the
  environments, the scenario and flow reports in the same format the app shows
  (`ScenarioRunReport` and `FlowRunReport` from `src/shared/ipc.ts`) and the skipped files. With run
  reports it gained `meta` (profile, effective filter, Git commit and branch, VVPost version) and
  `report`: totals per environment, passed and failed assertions, total duration with p50 and p95
  (also per environment), the 10 slowest tests and the failures grouped by reason. Only new fields:
  it stays `version: 1`, and `vvpost report` builds the other formats from it.
- **HTML** (`--html`): a single file with no outside script, font or image, in the system's light or
  dark theme. At the top, the verdict, the totals, the assertions, the duration and the per-environment
  table; then the failures, grouped by reason, each one opening the request, the message, the assertion
  table (target, operator, expected, actual) and the start of the body; then the test × environment
  matrix (failures first) and the slowest tests. Everything that came from the response is escaped.
- **Markdown** (`--markdown`): short, up to 64 KB, for the job summary and PR comments: the verdict,
  the totals per environment, the first 20 failures with expected and actual, and the link to the HTML.
- **Commit and branch** come from CI (`GITHUB_SHA`, `CI_COMMIT_SHA`, `BUILD_SOURCEVERSION`, `GIT_COMMIT`
  and each one's branch variables) or, outside CI, from `git` in the project folder. Without Git they're left out.
- **History** (`--history`): the run shows up in the app's History module with source CLI, with
  the same masking (template with `__REQUIRED_SECRET__`, the rest through the sanitizer). On a CI
  runner the database goes in `--history-db`, for example to keep it as an artifact.

## Comparing with the previous run

The comparison uses each test's stable key and the rules in [run comparison](tests.md#run-comparison-and-regressions).
In CI without a database, keep the JSON as an artifact and compare with the main branch's last job:

```yaml
- run: vvpost run --profile smoke-hml --json out/current.json --html out/report.html --markdown out/summary.md --baseline out/previous.json --fail-on-regression
- run: cat out/summary.md >> "$GITHUB_STEP_SUMMARY"
```

- `--fail-on-regression` is for a legacy suite with known failures: only what got worse fails the job.
  Without it, the exit code is the usual one (any failure is 1).
- `--baseline last` reads the `--history` database (or `--history-db`): the baseline is the latest
  finished run of the same profile, or of the same command without a profile, and flaky tests come
  from its timeline. With no earlier run, it warns on stderr and carries on without comparing.
- `vvpost report compare before.json after.json` shows the comparison of two saved JSON reports; with
  `--html` and `--markdown` it writes the after report with the regressions section, and
  `--fail-on-regression` exits with 1 if something got worse.
- In the JSON, `comparison` has the baseline, `counts` and the lists (`regressions`, `fixed`,
  `stillFailing`, `added`, `removed`, `slower`, `flaky`), each item with the key, the environment,
  the outcome before and now, the durations and the reason.

## Plugins

Plugin nodes use the official plugins that ship with the build (`plugins/` at the root of the repository and of the
npm package, `resources/plugins` in the installed app) and the ones the user installed
through the Extensions and Plugins tab, in the app's same `userData` folder (`~/.config/vvpost` on Linux,
`%APPDATA%\vvpost` on Windows, `~/Library/Application Support/vvpost` on macOS), honoring the
ones that were disabled. `VVPOST_USER_DATA` changes the folder, which is handy in CI. Nothing is loaded from the workspace.
The `vvpost.plugins.json` at the workspace root declares which plugins and versions the project needs.
`run` and `validate` stop with code 2 and the reason when one is missing, when the installed version is
different or when a node uses a plugin that isn't on the list
([Plugins declared in the workspace](plugins.md#plugins-declared-in-the-workspace)). With a `vvpost.plugins.lock.json`
(`vvpost plugin lock`), `vvpost plugin install --from-lock --yes` installs in CI the same commits and hashes the team
tested. `vvpost plugin install a b c --yes` (or `--file <list>`) installs a list at once, with the preview of all
first; with `--login`, the agent CLIs they bring use this machine's login
([Agent CLI login](plugins.md#kits-on-top-of-an-image-containerskits)). `vvpost plugin index init|check|mirror` keeps an organization's private index and its Community mirror
([An organization's private index](plugins.md#an-organizations-private-index)).

## Examples

GitHub Actions, with the result in the tests tab through any action that reads JUnit:

```yaml
- uses: actions/checkout@v4
  with: { repository: victorverdoodt/vvpost-community, path: vvpost }
- run: cd vvpost && npm ci && npm run build
- name: Testes de API
  run: node vvpost/out/main/cli.js run --env staging --junit reports/vvpost.xml
  env:
    VVPOST_SECRET_API_TOKEN: ${{ secrets.STAGING_API_TOKEN }}
- uses: actions/upload-artifact@v4
  if: always()
  with: { name: vvpost-junit, path: reports/vvpost.xml }
```

The job summary and the HTML as an artifact:

```yaml
- name: API tests
  run: node vvpost/out/main/cli.js run --env staging --junit reports/vvpost.xml --html reports/vvpost.html --markdown reports/summary.md
- if: always()
  run: cat reports/summary.md >> "$GITHUB_STEP_SUMMARY"
- uses: actions/upload-artifact@v4
  if: always()
  with: { name: vvpost-report, path: reports/ }
```

GitLab CI:

```yaml
api-tests:
  script:
    - node vvpost/out/main/cli.js run --env staging --var BASE_URL=$CI_ENVIRONMENT_URL --junit vvpost.xml
  artifacts:
    when: always
    reports: { junit: vvpost.xml }
```

## Remote execution

The CLI is also the engine behind VVPost Enterprise's remote execution (a commercial module,
[extension points](architecture.md#extension-points-for-the-enterprise-module)): an agent on the
organization's network receives the workspace without secrets and runs `out/main/cli.js run --workspace <temporary
folder> --json <report> --env ... --connector ... --scenario ... --flow ...`. The exit
codes above become the run's result (0 passed, 1 failed, 2 error, 130 cancelled), and
secrets come in through the same paths described on this page (`VVPOST_SECRET_<VAR>` or `--secrets`). In the app,
the test module's **Run on runner** button, which only appears with the module, sends the open
workspace, shows the output live and fills in the matrix with the report. With a [project](git-workspace.md#projects)
open, it sends the project along with the root's Shared area: the root's connectors and flows in
`compartilhado/` and the environments already merged (the project's variables win), so the runner sees the
same workspace as the app, without `--project`. Other projects don't go, only the bases of theirs that the
project uses (`"extends": "estoque:cnpj"` or a node's connector): each one goes in
`projetos/<project>/` the way the app reads it, with the chain resolved, without the other project's scenarios and
with an id without `:` (`estoque.cnpj`); the bundle's references switch to that id, and the send preview
counts those files.
