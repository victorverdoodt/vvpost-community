**English** · [Português](mcp.pt-BR.md)

# VVPost MCP server

VVPost exposes the workspace to AI agents (Claude Code, Cursor, GitHub Copilot) through the
[Model Context Protocol](https://modelcontextprotocol.io), over `stdio` or HTTP (Streamable HTTP
and the older SSE). The AI reads the API catalog, runs tests through VVPost's engine and edits the project
(connectors, endpoints, scenarios, environments, flows and documentation), but no real credential
ever reaches it through the server or gets written by it: everything that leaves goes through the **Secret Sanitizer**
([security model](security-model.md), which also explains the difference between reading and using a secret).

The tools were designed for the agent, not retrofitted for it: they follow a
[contract](#agent-contract) of versions, actionable errors and atomic writes, and they bring the
documentation along when the agent changes the code ([code and documentation together](#code-and-documentation-together)).

VVPost brings no model of its own: the writing is done by the agent you connect, and any client that
speaks MCP works. The server gives it the project's structure, rules and checks.

## Tools

| Tool | What it does |
| --- | --- |
| `list_projects` | The [workspace's projects](git-workspace.md#projects) and which one the session is in (`current`). `open: "<id>"` opens a project for the session: the tools called without `project` go to it from then on, so the agent moves between projects by itself, and the app's project switcher follows (the app's MCP server is not restarted, so the agent keeps its session). `"/"` is the Shared area (the workspace root that every project inherits), also from a server opened inside a project. `project: "<id>"` on any tool reads, edits or runs in that project for that call only. Without either, it uses the folder the server opened in, or its `--project`; on the app's server, the project open in the window. A [reference project](git-workspace.md#reference-project) reads another repository's catalog, read-only. |
| `get_api_catalog` | Without arguments: the connectors (with `extends` inheritance resolved, and the chain in `chain`), the hierarchy in `tree` (each connector under its parent), endpoints, environments and flows. With `connectorId`: the connector's detail, with the effective headers and the source of each, auth, each endpoint's `bodySchema` and fields, the default body, scenarios with assertions and the Markdown documentation. The pages in `docs/` that cite the connector's id come in `docs.pages` (up to 10), because rules such as error codes or limits often exist only in the prose. |
| `execute_dry_run` | Runs requests through VVPost's dispatcher, inheritance and headless auth, without writing anything (no history, no files). Without `request`: the connector's declared scenarios (filters `endpointId`, `scenarioIds` and `filter`) in one or more `environmentIds`, with the same result as the scenario matrix: a scenario that passed comes back in one line (endpoint, scenario, status and the captured names), and the detail only for failures, or for all of them with `detail: true` (or just some with `detail: ["<endpoint>/<scenario>"]`). A failure without detail carries only the failed assertions, the status and the body, without request id, response headers or auth. In the same session, a scenario that already passed and still passes is left out and counted in `unchangedPassed`, and one that started passing comes in `fixed`: the agent fixes and reruns without rereading what didn't change. `filter` picks and drops by [tags](tests.md#groups-and-filters) like `vvpost run` (`tags`, `excludeTags`, `skip` and `expression`, the one from `--filter`), and what it dropped comes back in `excluded`; `get_api_catalog` lists the tags in use in `testTags`. `profile` runs the scenarios with an [execution profile](tests.md#execution-profiles) (its environments, filter, data and vars, with `filter` ANDed to the profile's); it doesn't go with `request` or `requests`, and `get_api_catalog` lists the profiles in `profiles`. `baseline: "last"` compares with the latest matching run in History (the same profile, or the same connector in the same environments) and returns `comparison` with `regressions` (the test key and the reason) and `fixed` ([run comparison](tests.md#run-comparison-and-regressions)). With `request`: one endpoint (`request.endpointId` takes `"<connector>.<endpoint>"` or the endpoint id when it's unique, without `connectorId`) with optional `overrides` (`body`, `headers`, `query`, `pathParams`) and `assertions`; `select` (`"pedidos[].id"`, `"pedidos[].status"`) returns only those fields of the JSON body, up to 20,000 characters instead of the first 4,000, and it's the way to look up API data without `curl` or a script. When the list is paginated (an `offset`, `skip` or `page` query parameter and a `total`, a page count or the page `limit` in the response) and the agent didn't pick a page, VVPost follows the pages to the end and the list comes whole, with `pages` (at most 51 pages). `aggregate` does the math in VVPost instead of the model: `{"from": "pedidos[]", "filter": {"status": "cancelado"}, "groupBy": "motivoCancelamento", "sum": ["totalCentavos"]}` returns `rows` (the rows read), `matched` (the ones that passed the `filter`: a value, a list, meaning "any of", or operators such as `{"totalCentavos": {"gte": 1000}}`, with `equals`, `ne`, `in`, `notIn`, `gt`, `gte`, `lt`, `lte`, `contains`, `icontains` (ignoring case) and `exists`), `count` and, per field, `sum`, `min`, `max`, `avg` and `distinct`, with `groups` by `groupBy` (the 100 largest, the rest in `moreGroups`). Without `from`, the math runs on the response itself: the list, or the object as one row (in a batch of `GET /pedidos/{id}`, each response is a row). Numeric text (`"12.50"`) counts; what isn't a number goes to `notNumeric`. With `aggregate` and no `select`, the body doesn't come back. A paginated response is followed to the last page, as with `select`, and the math covers all of them (`responses`). The math runs on the masked response: grouping, counting distinct values or filtering by a field with personal data or a secret is refused in `aggregateError`, because every value became the same placeholder. In a batch, an item's `aggregate` adds up its responses (the pages of a data set, for example; with `where`, only the matching ones) and comes back in `aggregate`, one per environment, with `responses` and, in `leftOut`, the ones left out of the math and why. An error response (status outside 2xx) doesn't count. **Batch:** `requests` (several requests in one call, to one endpoint or several, each with an optional `id`, `capture` and `dependsOn` pointing at other ids; `endpointId` as `"<connector>.<endpoint>"` gives the `connectorId`), `data` (a test data set: a list of objects or the path of a CSV or JSON file in the project; the batch runs once per row, with the columns in `{{column}}`), `concurrency` (default 4, up to 16, per environment: each environment has its own queue, and the server's limit of 4 at a time also counts per environment) and `stopOnFailure` (starts nothing new after the first item that doesn't pass; requests already sent finish normally, because a sent request can't be taken back, and what never started comes back in `skipped`, with `stoppedOnFailure`). It's functional validation of many cases at once, not a load test. Each row and each environment has its own variables, captures and token: a login that uses a data column gets one token per row, and a 401 renews the token once for every request that was waiting. 429, or 503 with `Retry-After`, is retried up to 3 times, waiting what the API asks (at most 30 s; `retried` counts them). The batch has 10 minutes: past that, what's in flight is canceled (`aborted`), the rest comes back in `skipped` and the summary carries `timedOut`; canceling the call does the same with `canceled`. A batch comes back as a summary instead of the responses: `totals`, the count per `status`, `latencyMs` (`n`, p50, p95, max: only executions that got an HTTP response, including the ones that failed an assertion, on the last attempt; network errors, aborted and skipped don't count) and `failures` grouped by reason (item, count, the iterations and the start of one masked body). Without `where`, items with a `select` come back in `rows` with the chosen fields: a `requests` batch with `select` probes several endpoints in one call. `where` (assertions) is a condition on each response: `rows` brings only the executions that match (up to 100, with `moreRows` for the rest, and up to 2,000 characters of values per row), with the `select` fields and, for a file, the values of the row, so the agent looks for something across the whole data set without reading every response. `where` and `assertions` see the masked response, like the agent: a field with a secret or personal data (CPF, e-mail, token) is already replaced by the mask and can't be filtered by its value; `capture` reads the original response, and a capture whose name or field looks sensitive (`token`, `password`, `authorization`...) is chained to the next requests without ever showing up in the result, the History or an error message. A data column can't have the name of an environment variable or secret; the file is at most 5 MB and 5,000 rows; `requests` × `environmentIds` × rows counts against the call's budget. The batch goes to the History as one agent entry. `baseUrl` points the connector at an API started locally (`http://localhost:3000`; only localhost, 127.0.0.1 or ::1), to run the scenarios against the code before the merge: a unit test doesn't go through the HTTP server, and a duplicate header or wrong status only shows up there. `startApi: true` does it in the same call: it runs the repository's `npm start` on a free port (in `PORT`), runs against it and stops it, with `localApi` in the result. The API's dependencies (catalog connectors that aren't the repository's code) answer from the [mock](mock.md), with their examples, when the code reads the address from an environment variable (the one on the line with the `baseUrl` host, the `baseUrl` variable, or `<CONNECTOR>_URL`): the API starts without network or third-party keys, and `localApi.dependenciesOnMock` says which. When `edit_project` changes the contract of a connector whose routes are in the repository's code, its `review` carries `runAgainstCode` with this call ready (`startApi: true`), and in `untested` the responses the batch changed without a scenario that checks their status. With a Git tag, the `review` also carries `breaking`: the contract breaks since the latest tag that no page records, with `{{> changes <tag>}}` suggested. `variableAliases` (`{"LOJA_API_KEY": "LOJA_APIKEY"}`, also in `execute_flow`) covers a variable the connector's auth or configuration cites and the chosen environment doesn't have, with another variable of the same environment, for that call only: nothing is written, the value never passes through the agent, the alias becomes a secret like the original (overrides still can't cite it), and the result carries `variableAliases` and a note saying to fix the name in the connector or in the environment. A missing variable with a similar name in the environment comes back with `variableAliasesHint`. A connector, endpoint or environment that doesn't exist comes back with the right ids in the `hint`. `plan: true` only builds the requests, without sending them, and shows where the token or login request goes (`tokenUrl`/`loginUrl` resolved, with a note when the relative path joins a `baseUrl` that has a path), plus the scenarios' `dependsOn` and `capture`. A result that matches a [live hint](tests.md#live-hints) carries `hints` (title, section and table row); the preview, sanitized and cut at 600 characters, only comes the first time the same hint shows up in the call. |
| `execute_flow` | Runs a workspace flow through the Context Engine (connector inheritance and auth), without writing anything, and returns each node: status, error, the request built, the HTTP status, the output (`$nodes.<name>.data`, truncated to 4000 characters after sanitizing) and Python node logs. The request URL comes in full, with the connector's baseUrl and the environment's regular variables (secrets as `[REDACTED_SECRET]`), and a polling node includes `attempts`. `plan: true` only lists the nodes (with waits and assertions) and the requests (with polling). Before running, a polling node counts as one request; while running, each attempt spends the call's budget (200 requests, `--max-requests` changes it). A flow with cases (`cases`) runs once per case, or only the `caseId` or the cases that pass the `filter` (the same as `execute_dry_run`'s), and each case reports what didn't hold (`case.failures`). `profile` applies an [execution profile](tests.md#execution-profiles) (filter and vars; with more than one environment in the profile, `environmentId` picks one). `baseline: "last"` compares each case with its previous run in History and returns `comparison` (`regressions`, `fixed`). The flows in `dependsOn` run first, in the same environment, and come back summarized in `dependencies`; if one of them doesn't pass, the flow returns with `skipped` (`DEPENDENCY_FAILED`) and no nodes, and `plan: true` shows what would run first in `runsFirst` ([order between flows](flows.md#order-between-flows)). A node whose error matches a [live hint](tests.md#live-hints) carries `hints`. Plugin nodes don't run over MCP. |
| `validate_body` | Checks a body against the endpoint's `bodySchema`, without sending anything. |
| `get_source` | A document as it is in the file, without inheritance applied: `connector` (with endpoints and scenarios), `environment`, `flow`, `doc` (the `.connector.vvpost.md`, or a base flow's `.flow.vvpost.md`) or `page` (a `.md` page of the workspace, or just one of its sections with the `docs/x.md#anchor` id that `search_docs` returns: the section with its subsections, the line where it starts and the `version` for `write_docs_page`). Without an id, `flow` lists the flows. A connector stored as a [base flow](flows.md#flow-inheritance) comes with `flows` (the base's file and each endpoint's) and `versions`, and a flow that is a base or an endpoint comes with `is` (`{connector, endpoint?}`). With `endpoint`, only that endpoint comes in full (the others in `otherEndpoints`). A `doc` over 30,000 characters comes in chunks: `truncated.next.offset` says where to ask for the rest (`offset`). |
| `get_schema` | The v1 JSON Schema for `connector`, `environment`, `flow`, `bundle` (the import/export bundle) or `docs` (the `vvpost.docs.json` template), without descriptions (about half the size); `full: true` returns the whole schema. |
| `edit_project` | An atomic batch of operations on the project (below). `dryRun: true` only validates and lists the files that would change. A large batch comes back with the changes counted per folder and the list of files, instead of one line per change. A refused batch comes back with a `planId` too: the agent sends only the fix, `{ planId, fix: [{ at: <index>, op: {...} }] }` (`op: null` drops it), instead of the whole batch again. The description lists every op name but spells out only the common ones; `{ help: ["<op>"] }` returns the fields of any op without writing, and a validation error carries the format of the op that failed (`formats`). |
| `import_postman` | Converts a Postman collection (and environments) into `edit_project` operations; with `apply: true` it writes them directly. `collection` takes the JSON or the path (or URL) of the file, so the agent doesn't read the collection into the context. |
| `export_project` | The VVPost bundle (`bundle.json`) of the whole project or a selection (`connectors`, `endpoints` as `"connector/endpoint"`, `environments`, `flows`, `scenarios`, `docs`). With `format: "postman"`, it returns the v2.1 collection in `collection` and the Postman environments in `environments`; with `format: "openapi"`, the 3.1 spec in `spec` ([formats](import-export.md#exporting-to-postman-and-openapi)). With `format: "zip"`, it writes the project folder (or, with `scope: "workspace"`, the whole workspace) to a `.vvpost.zip` inside the project (`out`, default `dist/<folder>.vvpost.zip`) ([zip](import-export.md#workspace-or-project-as-zip-vvpostzip)). No secret value leaves (auth goes as `{{VAR}}` variables); the export is refused if one would slip out. |
| `import_bundle` | Imports a VVPost bundle through the same plan as the app's review: `adjustments`, `conflicts`, `environmentConflicts` and `flowConflicts` (`merge`, `rename`, `replace`). Without `apply`, it shows the plan, the files that would change and the operations; with `apply: true`, it writes. With `archive` (a `.vvpost.zip` inside the project), the zip comes in as a new project (`as`, `name`), and its connectors with credentials and flows with code wait for review. |
| `import_openapi` | Imports or reimports an OpenAPI 3.x/Swagger 2.0 spec from `location`, or several at once from `locations` (each a URL, a path inside the project or, with `--repo`, inside the code repository, like `../entrada/loja.yaml`), or the `spec` sent by the AI (without `location`, imported with no link to a file), through the same plan as the app's review. The path works from the project folder or from the repository root (`entrada/loja.yaml`). `detach: true` writes the connectors without the link to the source file, for a spec that won't be reimported from there. A spec server that is a variable (`{{SHOP_URL}}` or `{{SHOP_URL}}/v1`) becomes the base URL as is. When new endpoints are written, the response carries the shape of a scenario in `scenarios`, for the next step. `derive: "<environment>"` builds the scenarios the spec alone can assert (success against the documented example, a missing required field expecting the documented 400/422, an unknown id expecting the documented 404, and create → read chained by a capture), runs them in that environment and writes only the ones that pass: `derived.written`, `derived.failed` (the API diverges from the spec, or the case needs data the spec doesn't give) and `derived.gaps` (documented statuses still uncovered, besides 401/403 and 5xx), which is what is left to write. The expectation always comes from the spec, never from what the API answered. When the environment already has the credential under another name (`LOJA_API_KEY` for the "Loja API" spec), the imported auth cites it and the response says so in `credentialsFromEnvironment` (the same for the base URL, `LOJA_URL`, in `baseUrlFromEnvironment`; only variables prefixed with the connector's own service, so one API's key never goes to another's host). A connector that can't run in the environment (a variable or credential it doesn't have) comes back in `derived.skipped`, with no failures or gaps; `import_postman` takes `derive` and does the same; since the collection has no schema, the success case checks the shape of the saved body (`matchesSchema` with the fields present, up to three levels; an extra field doesn't fail), and drops it when the API doesn't send a field of the example. On reimport, each connector carries `specSync` (updated, in conflict, out of the spec) and `syncDecisions` (`spec` or `keep` per `<connector>/<endpoint>`) decides. Without `apply`, it shows the plan; with `apply: true`, it writes. |
| `sync_openapi` | [The code's OpenAPI spec as the source of the contract](openapi-sync.md): rereads each linked connector's spec and returns, per spec, the drift (endpoints `new`, `updated`, `conflict`, `edited`, `linked` and `removed`, with the fields that differ and what depends on a removed one; schemas; `onlyInProject`) and the breaks (`breaks`: what validation would flag after the sync), plus `inSync`. The spec wins on contract fields; scenarios, examples, docs, flows, environments and the connector's config stay. Without `apply`, it only reports; with `apply: true`, it writes. `link` with `connector` links a hand-made connector; `prune` deletes what was removed from the spec; `keepEdits` keeps the project's edits. |
| `sync_code` | One step after changing the code ([One step](openapi-sync.md#one-step)): runs the command that regenerates each linked spec (`source.command`), renames in flows, examples and pages a field renamed in the spec, applies the spec to the catalog and runs the [diff sync](documentation.md#sync-from-the-code-diff) (Git diff since the last finished sync, or `HEAD`; `since` picks another base), swapping in pages and diagrams the name that changed. Returns what it did (`regenerated`, `renamed`, `spec`, `applied`) and in `pending` only what's left, with file and line; empty `pending` means there is nothing to double-check. `apply: false` only reports (and runs no command); `done: true` marks the docs up to date. `create` creates a new API **code first** (recipe `criar-servico`): `create: "<connector>"` or `{ connector, baseUrl?, requests? }`. The routes the extractors read and the catalog lacks become endpoints of the connector (created with the environment's URL, the only variable holding a URL), the repository's API starts on a free port (`npm start`, like `startApi`) and each new route is called once: the response becomes an example with the body's shape, and a request that fails without state (empty body, an id that doesn't exist) becomes a scenario; the body of a request that only succeeds with data (the POST that creates) comes in `requests` (`{ "POST /consultas": { body } }`), and the id it creates feeds the routes with a parameter. An error code the handler returns that the probe didn't trigger (the 409 for a taken slot) becomes an example with the status on the same code line. The document's source page gets the section citing the endpoints (`{{> endpoint}}`), the error codes (`{{> facts error}}`) and the configuration (`{{> facts config}}`); the response carries what went in under `created` and what's left in `pending`. In the terminal, `vvpost sync --create <connector>`. |
| `backend_contract` | The backend contract in bulk, like the terminal's `vvpost backend`: `action: "init"` writes `contrato.obk` with the facts from the code (`kinds` picks the kinds; `force` writes it again), `"sync"` updates the extracted objects, adds the new ones and renames the ones that changed without touching what was written by hand, `"migrate"` turns the old `vvpost.backend.json` into `.obk` and `"project"` swaps the JSON connectors, flows, environments and schemas for their `.obk` pair (`vvpost migrate --obk`). `check: true` only reports (on `sync`, `behind: true` when the contract is behind the code). With the documentation in a [separate repository](documentation.md#documentation-in-a-repository-separate-from-the-code), it reads the code at `code.root`. One object at a time: `edit_project` with `upsertBackend`. |
| `vvpost_cli` | The same terminal command, in the MCP process, for what has no tool of its own: `docs coverage`, `docs files`, `docs asyncapi`, `docs translated`, `docs agents`, `docs skills`, `validate`, `guard`, `migrate` and `report`. `args` as in the terminal (`["docs", "coverage", "--json", "-"]`), without `--workspace` (the session's project applies); JSON output comes back in `json`, the rest in `stdout`/`stderr`, with the `exitCode`. With the server in `--no-write`, only what reads runs (`--check`, `--dry-run`, coverage, validate). Output files only inside the project or the repository. Every `vvpost` command has an MCP tool that does the same or, for what belongs to the person (`mock`, `connect`, `secrets`, `login`, `plugin`), the reason; the `cli-mcp-paridade` test fails when a new terminal command has no MCP path, and `cli-app-paridade` does the same for the interface (`CLI_APP_PARITY`: the screen's method or the reason it stays in the terminal, today only `plugin`, `release` and `secrets engine-token`). |
| `import_collection` | Imports an Insomnia export, a Bruno collection (folder, `.bru` or JSON), a HAR or a WSDL from `location` (a URL, or a file or folder inside the project) or from `content` sent by the AI (with `file` giving the name), through the same plan as the app's review; `adjustments`, `conflicts` and `environmentConflicts` as in `import_bundle`. Without `apply`, it shows the plan; with `apply: true`, it writes. Secrets are left pending for the user. |
| `generate_data` | The data set of a body field (`field`: `cep` or `entrega.cep`) from the catalog schema: it starts from an example value (the endpoint body, the schema's `example` or `default`, or `seed`), builds edge variations (empty, short, long, a letter for a digit, spaces, without separators, limits) and marks each one `valido` by the field's schema, never by the API's answer. `expect: { valid, invalid }` adds the `esperado` column per class, and `file` writes the CSV in the project for a scenario's `data`. |
| `lint_project` | The project's [lint](lint.md): the rules from the team ruleset (`.vvpost/ruleset.yaml`, Spectral format) or from `vvpost:recommended`, plus OpenAPI rules when the ruleset asks. Each finding has `code` (the rule), `severity`, `file`, `line`, `where` and a `hint` on how to fix it. `severity` (the minimum level), `file` (a file or folder) and `code` filter; `limit` goes up to 200. |
| `get_brand` | The [brand](brand.md) tokens from `brand/*.tokens.json`, already resolved, one line per token (`color.primary=#bd948a (theme.palette.primary.main)`), in the requested mode (`mode`), for a group (`group`) and with the usage description (`withDescriptions`). It also lists the contrast pairs that fail. It's what the agent reads before touching a screen, CSS or a theme: VV's whole brand fits in about 150 tokens. |
| `query_database` | A saved query or a SQL statement against a database connector, with the password from the vault: reads by default, a write needs `plan: true` and its `confirmWrite`, production only plans. See [Databases](databases.md#from-the-agent-mcp). |
| `app_settings` | Only on the app's server (status bar), for the hub and other agents: lists the app settings with their current values (history, mock server, webhook server) and saves one, by the same path as the Settings screen (an object is merged). HTTP client settings (proxy, TLS) and credentials stay with the person. |
| `search_plugins` | Searches the enabled [plugin catalog](plugins.md#explore-the-plugin-catalog) sources (Community and private indexes) by name, summary and what the plugin contributes: id, summary, source, version, network and credentials it asks for, and the `vvpost plugin install` command. It never installs: only people install plugins, after seeing the permissions. |
| `install_plugins` | A list of catalog plugins at once (`plugins: ["vvpost-vvbuilder", "vvpost-vvbuilder-codex"]`, or `id@version`), like the agent CLI setup. The person still installs: on the app server, they see each plugin with its signature and the network it asks for in a VVPost dialog and choose, as in Claude Code: install just this once, allow in this conversation (until VVPost closes; the hub passes its conversation in the URL, another client counts by its `Mcp-Session-Id`) or always allow; once allowed, the next requests don't ask, and the MCP & AI screen asks again. No tool changes that permission. On `vvpost-mcp`, the answer has each preview and the `vvpost plugin install` command for them to run. With `login: true`, the worker uses this machine's login of the agent CLIs the plugins bring. With a plugin failing the preview, nothing is installed. |
| `<namespace>_<command>` | The actions of enabled plugins ([plugin commands](plugins.md#commands-in-the-cli-and-tools-in-mcp)), like `vvbuilder_jobs`: only the ones the plugin opens to agents, write ones leave with `--read-only`/`--no-write`, destructive ones are marked for the client to ask for confirmation, and none runs in a protected environment or outside `--allow-env`. A plugin with a [page with containers](plugins.md#containers-on-the-machine-containers) also gets `<namespace>_containers_status`, read only. `--tools plugins` brings them all. |
| `list_webhook_events` | With the [webhook server](webhooks.md) running (in the app or with `--webhooks`): the URL, the hooks and the events received, newest first, with hook, status, signature and trigger. `hook` filters, `afterId` returns only new ones and `limit` goes up to 100. |
| `get_webhook_event` | A whole event: query, headers and body (truncated to 4000 characters), sanitized. |
| `generate_docs` | Rich Markdown documentation (the same as the app's and `vvpost docs`): without arguments, the project; with `connector`, `endpoint` and `scenario`, the connector, endpoint or request. Effective inheritance with its source, auth, schemas, examples, scenarios, flows and Mermaid diagrams; secrets by name only. Without arguments, when there's a project document, it returns the assembled document (`generated: true` returns the generated reference). `lang` assembles it in a [translated language](documentation.md#documentation-in-more-than-one-language), listing in `untranslated` what came in the native one. |
| `get_docs_project` | The [project document](documentation.md): the `vvpost.docs.json` template, the source document, the directives in use, the Markdown files and sections that can be included, the images and per-line diagnostics. The full directive reference (with `hideParts`, what `hide=` can leave out of an excerpt) and the documentation templates come with `reference: true`, or by themselves when the project has no document yet. A source document over 30,000 characters comes in chunks (`sourceTruncated.next.offset` and the `offset` argument). With translations, `languages` and `translations` (each with `stale` when the native page changed afterwards). |
| `save_docs_project` | Saves the template and the source document; `template` starts from a template (e.g. `builtin:c4`), `dryRun: true` only assembles it and returns the diagnostics. |
| `write_docs_page` | Writes a page in `docs/` (overview, architecture, guides) to include in the document with `{{> include}}`, or a diagram `docs/diagramas/*.mmd` for `{{> diagram}}`; `markdown: ""` deletes it. `lang` writes the translation of `file` (`docs/guide.en.md`), marked up to date with the native page; writing a native page that has translations returns `staleTranslations`. |
| `fix_diagrams` | Fixes architecture diagrams that diverge from the catalog ([C4 that doesn't go stale](documentation.md#automatic-fixes)): adds the missing connector or flow and a flow's relationship, removes the element for something deleted and the relationship a flow no longer has. Without `apply`, it returns the plan; `codes` and `file` filter. |
| `save_docs_template` | Saves the current template and document (or the ones sent) as a project template in `docs/templates/`. At the root of a workspace with projects, the template belongs to the Shared area and shows up in every project with `origin: "shared"`. |
| `export_docs` | Writes the documentation to a file inside the project (default `docs/export/<project>.pdf`): `format: "pdf"` prints it like the app's "Exportar PDF", with the template's cover, logo, colors, header and footer and the diagrams rendered; `format: "md"` writes the Markdown; `format: "site"` writes the static HTML site from `vvpost docs export` to a folder (default `dist/site`), with the Changes page (`label`, `target`, `force`; [Send to…](publish.md#from-the-agent-mcp)). It returns only the path, size and pages. To check the PDF without opening it in a browser, `pages` (`"1-3,7"`, `"5-"` or a section title from the PDF outline) returns those pages in the same call, from the same print: `as: ["png"]` (default) as MCP images at the page's real size and proportion (`dpi`, default 96; 72 = the PDF's points), `"text"` as the page's lines, and `"html"` as the page at its size in points with each line at its position and font size (what landed in the footer, what touches the margin). Up to 8 pages with images per call, 40 with text or HTML only; the rest come back in `omitted`. A section title that doesn't match returns the PDF outline. With translations, `pdf` and `md` write one file per language (`<project>.en.pdf`, in `translations`) and the site puts each language in `/<language>/`. The PDF launches the VVPost executable in print mode (from source, the Electron in `node_modules` with the build's `out/`; `VVPOST_ELECTRON` swaps the executable; if the Electron binary hasn't been downloaded, `export_docs` fails right away asking for `npx install-electron`, without trying to download it). |
| `create_project` | Creates a [project in the workspace](git-workspace.md#projects), like the app's "New project…". Repeating it with the same name returns `existed: true` without changing anything. |
| `upload_file` | Receives a file of any type in base64 parts (`{upload?, name, base64, part, total_parts, sha256?}`) for `start_project`: the first part without `upload` opens the session; out-of-order and repeated parts are accepted. Up to 3 MiB per decoded part (send ~2 MiB: the MCP body stops at 4 MB), 50 MiB per file, 200 MiB and 200 files per session, which expires after 2 h unused. Files stay in a work folder of the app (`<userData>/mcp-uploads`), never in the workspace. |
| `start_project` | Creates the project with its own Git (`git: "new"`, the default) or uses the one with that name, writes the context files in `<project>/contexto/` (`{upload, name?}` from `upload_file` or `{path, text}`), extracts a `.zip` into a subfolder with its name through the same safe reader as plugin packages (no absolute paths, `..`, links or duplicates; 5,000 files and 256 MiB uncompressed), never overwrites a file and commits only those files ("Contexto inicial do projeto", then "Contexto: N arquivos"). The reply says to open the main job with `vvbuilder_start_project { project_name, text }`. |
| `view_result` | App server only, with the `vvpost-vvbuilder` plugin: what a delivered VVBuilder run changes against the current branch of the folder the request came from, with the diff, changing nothing ([The VVBuilder result](#the-vvbuilder-result)). |
| `merge_result` | Merges a run's delivery into the current branch, like the bubble's **Trazer para o projeto**; asks for the person's approval in the conversation unless they turned on **Merge on its own**. |
| `restore_files` | Copies only some files of a run's delivery into the folder, without switching branches or committing. |
| `search_docs` | Relevance [search](#search-the-documentation-and-the-catalog) over the page sections, the catalog's endpoints, schemas, connectors and flows, and the code facts (tables, migrations, jobs, queues, configuration), all local and without a model (unless meaning search is installed): `id`, `title`, the line and the matching `snippet`, most relevant first, and in `related` what is linked to them. With `focus` (ids, pages or routes) instead of `query`, the map of what is close to those objects, up to `budget` characters. |
| `find_references` | Where one or more terms appear in the project: documentation pages and diagrams, the project document, connector docs and the fields (ids, names, descriptions, URLs) of flows and connectors, with the file, line or field path and the snippet (the first 20; the rest come in `more`, only the file and the lines). Case- and accent-insensitive. Use it before deleting or renaming something, and afterwards to check nothing was left behind. It also searches the backend contract (`contrato.obk`, `backend/*.obk`); a contract object with the exact name comes in `contract.objects` with the `renameBackend` op ready, because `replace_references` doesn't change the contract (it also returns that op when the name only exists there). |
| `replace_references` | Renames something across the whole project in one all-or-nothing batch: keys and text in flows and connectors (schemas, examples, `required`, descriptions, URLs), shared schemas in `schemas/`, pages and diagrams in `docs/` and connector docs. It replaces whole words, matching case (`cep` doesn't match `cepDestino` or `CEP`), and returns in `nearMisses` whatever only looks like the term. `in` limits it to connectors, schemas (`schema:<Name>`) or files, and the shared schemas that an in-scope connector references come along; ids don't change (for that, `moveConnector` and `moveEndpoint`). It validates like `edit_project` and accepts `dryRun`. Renaming a field that appears in the body, responses and examples of several endpoints becomes one call. |
| `check_readiness` | The project's [readiness](readiness.md): per environment and all at once, what keeps it from running (a secret without a value, a variable the environment doesn't define, an invalid URL, an API that won't accept a TCP connection) and what limits only the AI (a protected environment, `--allow-env`, `--read-only`, a pending review), with `canExecute`, `agentCanExecute`, a hint for each finding and `unverified`. `probe: false` opens no connections. With `flowId` or `connectorId`/`endpointId`, only what that test uses counts, as in the app. Nothing is sent to the APIs. |
| `install_agent_rules` | Writes the `vvpost docs agents` snippet, already pointing at the workspace and project, into the `AGENTS.md` of a code repository (`repo`, an absolute path), with `CLAUDE.md` importing it (`@AGENTS.md`, created or appended; `claudeImport` in the response says what changed): that code's documentation lives in VVPost and, when the code changes, the agent updates the catalog, pages and PDF along with it. In a repository that only has `CLAUDE.md`, the snippet goes there and the `hint` warns that Codex, which only reads `AGENTS.md`, won't see the rule; `file` picks the file. Idempotent; `dryRun` only says what it would do. When the server knows which repository the agent is working in (`--repo`, or the folder where the client started stdio) and it doesn't have the snippet yet, the second line of the instructions asks the agent to offer the install, and the first tool response includes `agentRules` with the path. |

### Code and documentation together

MCP doesn't see the edits the agent makes to the code; it only offers the tools. What connects the
two is the VVPost rule in the repository's instructions file (`CLAUDE.md` or
`AGENTS.md`), which the agent reads every session. With it, a change asked for only in the code also reaches
the documentation: the agent updates the catalog and the pages and diagrams that mention what changed,
checks with `find_references` that no mention was left behind and regenerates the PDF with
`export_docs`, in the documentation template the project uses.

![An agent over MCP finds where the endpoint appears, adds the query to the integration guide and exports the PDF, and the guide open in the app shows the new section](assets/gifs/en/mcp-agente.gif)

The simplest way is to connect the repository in one go: `vvpost connect <repository>` (or
**Choose repository and connect**, in the MCP & AI module) registers the server with the AI clients and writes
the rule into `CLAUDE.md` and/or `AGENTS.md` ([vvpost connect](cli.md#vvpost-connect)). In a
repository that doesn't have the rule yet, the server started there tells the agent, which offers
`install_agent_rules`; and `vvpost docs agents --out CLAUDE.md` writes just the rule. The rule lives in the
instructions file, not in a skill, because the instructions file is loaded every session,
while a skill is only opened when the agent decides to.

## Agent contract

The tools follow the same contract, designed so an agent can read and act without guessing. The contract
makes the agent's work predictable and checkable. On the same five tasks in the same repository,
with and without VVPost, quality is the same and cost is a tie. With VVPost, the API key never
shows up for the agent in any round ([benchmark with and without VVPost](benchmark-agentes.md)).

- **Instructions that lead with the essentials.** The first line of the server instructions is at most 250
  characters and says when to use VVPost and that an API is called through `execute_dry_run`, never through `curl`: Codex
  shows only that line of the server (cut at 250 characters) until it loads one of its tools. Some tools
  end their description with `Terms:` in English, because Codex's tool search is English BM25.
- **Capped responses.** A response only goes past 40,000 characters (about 10,000 tokens, Codex's cap on
  tool output) after the server truncates it: the end of lists and of the longer texts is dropped whole item by item, and
  `truncated` gives the original size, what was cut and how to ask for less. Without this, the client would cut in the middle of the
  JSON.
- **Compact responses.** The text is unindented JSON. `generate_docs { outline: true }` returns only
  the headings, how many diagrams and the size, to check the document without pulling it into context;
  `get_api_catalog { view: "summary" }` returns one line per connector (about 8 times smaller than the
  full catalog), with each route on one line (`listarPedidos: GET /pedidos ?status (padrão aberto) → {pedidos[]{id, totalCentavos:int}}`:
  the query with its default value, the body and the response shape), the schema shapes in `schemaShapes` and the environments
  that only take `plan` in `protectedEnvironments`: the agent calls the API without opening the connector and `view: "issues"` only the warnings and counts; `export_docs` returns the path,
  not the content, and only the pages asked for in `pages`.
- **The contract in Open Backend.** `get_api_catalog { view: "ob" }` returns the catalog as text, one line per
  object (connector, endpoint with query, body and responses by status, schema, environment), then the backend
  contract (`contrato.obk` and `backend/*.obk`, already in the notation, so the agent doesn't need to read the file; above 20,000 characters, only the count per kind and how to find an object with `find_references`),
  and at the end, as comments, the protected environments, the flows, the profiles and the warning count. It is the read the server
  instructions point the agent to: in the format bench, a quarter of the JSON's characters and fewer requests, with
  the same accuracy. Without `view`, the catalog is still JSON (the app, the CLI and programmatic readers use it).
- **Fewer steps.** `get_source { ids: [...] }` reads several connectors (or flows, environments) in one
  call. `edit_project` without `dryRun` validates and writes in a single step (the batch is atomic) and returns
  `catalog` with the catalog's counts and warnings already checked; `write_docs_page` returns
  `document` with the assembled project document (size, diagrams and diagnostics). That way the agent
  doesn't re-query the catalog or the document after writing. A write also returns
  `documentErrors` (project-document directives the change broke, such as a
  `{{> endpoint ...}}` for a deleted connector) and `stalePdf` (PDFs in `docs/export` that fell
  behind), with a `hint` to fix them with `write_docs_page` and regenerate with `export_docs`. An
  endpoint the batch created or changed whose default body is outside its `bodySchema`, or whose response
  example is outside its `schema`, comes back in `warnings` (also on `dryRun`): CI's `vvpost validate` would
  fail it. And `lint` comes back too: the [lint](lint.md) count and the error and warning findings the
  write introduced (`new`, up to five, with `code` and `hint`; the first write is compared with the project
  as it was just before it, so old findings don't show up as its own). Lint doesn't block the write. The app shows the same warning after a
  save made in it (a connector, scenario, body schema, flow or a catalog action), only with
  what that save caused.
- **No resending.** `edit_project`'s `dryRun` returns a `planId`: `edit_project { planId }` applies the
  same batch without sending the operations again, and is refused with `CONFLICT` if any file changed since
  the dryRun. Batches with pages (`writePage`, `replaceReferences`, `rename`) work the same: the dryRun
  and a refused op return a `planId`, and `fix` replaces only the op at that index. `write_docs_page { file, edits: [{ find, replace }] }` replaces snippets of the page instead of
  resending the whole text (each `find` must appear exactly once).
- **Actionable errors.** Every error carries `error` (the message), a stable `code` and, when there's an obvious
  next call, a `hint`: `INVALID_ARGS` (arguments outside the `inputSchema`, with `issues`),
  `NOT_FOUND`, `UNKNOWN_PROJECT`, `VALIDATION` (the batch or page didn't pass; nothing was written),
  `CONFLICT` (below), `BLOCKED` (server in `--read-only`/`--no-write`, or a secret value),
  `PRINT_FAILED` and `INTERNAL`.
- **Version-based concurrency.** A person can edit the project in the app while the agent edits over
  MCP. Reads (`get_source`, `get_docs_project`, which includes the version of each page in `docs/`)
  return each file's `version` or `versions`, and writes (`edit_project`, `save_docs_project`, `write_docs_page`) accept
  `expect: { "<path>": "<version>" }` (`null`: the file must not exist). If any file changed
  since it was read, nothing is written and the `CONFLICT` error carries `conflicts` with the expected and
  current versions. Even without `expect`, `edit_project` checks, right before writing, that each file is still
  what the batch read and validated: validation and writing operate on the same state. Writes
  return the new versions, so the next batch can send them in `expect` without rereading. In the other direction, the
  app checks too: Flow Studio, Quick Request (a flow opened as a request), the
  connector editor and the Markdown editor save with the version from when the tab opened and refuse, without
  overwriting, if the agent wrote in between ("mudou fora do app desde que foi aberto", changed outside the app since it was opened).
- **The app keeps up with the agent.** The app watches the workspace folder: whatever the agent writes (through the app's
  MCP or `mcp.js`), the CLI, an editor or Git shows up without the window losing focus. The
  explorer and the catalog reload; a tab for a `.md`, a diagram, a connector or a flow
  without changes reloads on its own, and one with unsaved changes warns and lets you choose between
  **Reload from disk** and **Keep mine** (Save overwrites). An
  endpoint's documentation, a `.md` preview and the Documentation module (View, in place, without
  losing the scroll; the Editor, which reloads the document without changes and warns with them)
  re-render on every change. Build folders, dependencies and `.git` are excluded.
- **Batches and idempotency.** `edit_project` is an atomic batch; `write_docs_page { pages: [...] }`
  writes several pages all or nothing. Repeating a batch that changes nothing returns `unchanged: true` and
  doesn't rewrite any file (Git stays clean), and a repeated `create_project` returns `existed: true`.
- **Measuring.** `--stats <file>` appends one JSON line per call (`tool`, `project`, `ms`,
  `inChars`, `outChars`, `error`), to count calls and estimate tokens per task (≈ 4
  characters per token).
- **Serve only what the step uses.** The tool list goes out on every agent turn: in full, it's
  about 45,000 characters (≈ 11,000 tokens) in CLIs that don't defer MCP tools (Claude
  Code defers them and searches by name). `--tools leitura` advertises 9 tools (≈ 10,000 characters),
  `contrato` the 18 for changing and testing the contract, and `docs` the 15 for documentation; profiles and names
  add up (`--tools contrato,get_brand`). `--usage <--stats file>` (repeatable, one file per
  session) shows how many times each tool was called, which went unused and the smallest profile
  that covers what was used. The cap for the full list and for each profile lives in `perf-budgets.json`
  (`mcpToolsListChars`): a new tool that exceeds it fails the test.
- **Advertise briefly, describe on use.** `--enxuto` advertises each tool with only its first
  sentence and each argument's type (about 12,500 characters, a quarter of the full list) and adds
  `describe_tool`, which returns the full description and `inputSchema` of the requested tools. Argument
  validation still uses the full schema, and an argument error points to `describe_tool`. It combines with
  `--tools` (`--tools contrato --enxuto`).
- **One profile per role.** `--profile orchestrator`, `worker` or `full` (shortcuts `--orchestrator`, `--worker` and
  `--full`; Portuguese names `orquestrador` and `completo` work too) picks the tools and the instructions by who
  connects. The orchestrator is the hub: project, VVPost and plugin management (the `vvbuilder_*` tools), with deferred
  definitions and management instructions. The worker is a pipeline step: up to 10 tools for the task (catalog, source,
  search, `edit_project`, `execute_dry_run`, `execute_flow`, lint, backend contract, `sync_code`, readiness) and short
  operational instructions that send anything outside the task to the hub. Both announce `edit_project` lean (the first
  sentence and the argument types; the common ops are in the instructions and the rest come from `{ help: ["<op>"] }`),
  which brings the prefix from about 9,900 characters to about 3,500 (orchestrator) and 3,900 (worker). `full` is the whole server. The app's server
  serves each one at the same address with `?profile=` in the URL (`http://127.0.0.1:4470/mcp?profile=worker`). The
  session prefix of each profile has a cap in `perf-budgets.json` (`mcpProfilePrefixChars`), checked by
  `test/mcp-perfis.test.ts`.

#### The hub's prompt

The hub runs with its own system prompt (`src/main/central/instructions.ts`) instead of the CLI's coding prompt:
`--system-prompt-file` in Claude Code and `-c model_instructions_file=<file>` in Codex, rewritten with the
current saved rules whenever the CLI starts (every turn in Codex). Why: the hub is autonomous and does not write code, the case where the Agent SDK
documentation asks for a custom prompt. It carries the management role, the guardrails, how to use the tools it has
(MCP, reading the folder, web, task list), the sentence that `<system-reminder>` tags and messages from fronts are app
context and never the person, and the environment (folder, OS and the day).

#### The optional pipeline

The VVBuilder pipeline (the `esteira.yaml` stages with gates and review) is the person's choice, per workspace
(`src/main/central/esteira.ts`). The **Mode** picker in each hub conversation has seven options:

- **Ask on the request**: on the first work request, the hub asks in one line whether the person wants
  to create the pipeline or go without, and the conversation shows the **Create pipeline** and **Go without** buttons.
  The tap saves the mode; a typed answer does not, and the hub goes on without a pipeline.
- **Ask** answers questions about the project without editing.
- **Plan** proposes a plan before implementation.
- **Assisted review** asks the agent to inspect changes and report issues.
- **Documentation** directs the agent to write in VVPost with `write_docs_page`.
- **Without a pipeline** (default): the hub works like a regular Claude Code, in the workspace folder, and uses the VVPost MCP
  (and VVBuilder, when it helps, with `skip_pipeline: true`) however it sees fit. In Claude Code it gets `Edit`, `Write`
  and `Bash` (allowed, like the MCP); in Codex, `--sandbox workspace-write`. The MCP profile stays `orchestrator`, with
  the guardrails.
- **With a pipeline**: the behavior from before. The hub manages and the code goes to fronts; a repository without a
  pipeline sets one up with `vvbuilder_configure_pipeline`.

Changing the mode while the CLI is open closes the process at the end of the turn, and the next message resumes the
session with the new mode's prompt and tools. In the relay, the request carries the mode (`esteira` in
`proximo_pedido`) and what to do; when asking, the agent offers the `esteira:com` and `esteira:sem` options, and the
person's tap saves the mode and reaches the agent in the continuation. Only the person saves the mode: what the agent
answers never does.

#### The VVBuilder result

A run's delivery comes back to the project through the agent, like the bubble's **Trazer para o projeto** does for the
person (`src/main/mcp/resultado-tools.ts`, in the app server with the `vvpost-vvbuilder` plugin). The app brings the
job's bundle through the plugin's connector, to the Git of the folder the request came from:

- `view_result { job, file?, diff? }`: the files the run changes against the current branch (with +/-), the ones
  that also changed here since the common ancestor (may conflict), the uncommitted changes at risk and the diff (up to
  60 thousand characters; `arquivo` brings just one). The bundle goes to a hidden ref (`refs/vvpost/resultado/<job>`):
  nothing changes in the folder;
- `merge_result { job, request_id?, confirmed? }`: the same path as the click (the plugin's `trazer`, with the receive
  and the merge done by the app), and returns `juntado` or the conflict, which the person resolves in the Git panel;
- `restore_files { job, files, overwrite? }`: copies only those files (or folders) from the result into the
  working tree, without switching branches or committing; a file with uncommitted changes is left out unless
  `sobrescrever`.

Merging changes the person's branch, so it asks for their approval. In the relay, the tool puts the question in the
request's conversation with the **Juntar #N**, **Juntar sozinho** and **Agora não** buttons; the tap reaches the agent
through the queue (the doorbell rings) and only it approves, once, for 30 minutes: what the agent says never approves.
**Juntar sozinho** approves this merge and turns on the workspace option right there. Outside the relay (this
machine's CLI), the agent asks in the conversation and calls with `confirmado` after the yes. The **Merge result**
picker in each hub conversation has **Ask for my approval** (the default) and **Merge on its own**, per workspace: on,
the tool merges without asking.

#### Hub guardrails

The hub is autonomous (it opens runs, approves and merges deliveries), so its brakes are code, not instructions
(`src/main/central/guard.ts`, on the app server's `orchestrator` profile, which is the one the hub uses):

- **What the person says becomes a saved rule.** "Don't merge anything until I see it", "don't open more fronts" and
  "at most 2 fronts" in the hub chat are saved to disk per workspace, shown in the conversation with a **Remove rule**
  button, and written into the system prompt of every session, so they survive compaction. Only the person's own words
  ("I've seen it, go ahead and merge") or the button remove a rule; the hub has no tool to loosen one.
- **Caps.** Plugin commands declare an `effect` ([plugins](plugins.md#commands-in-the-cli-and-tools-in-the-mcp)):
  `start` counts toward 4 fronts per request from the person (or fewer, under the person's rule), `approve` stops under
  the "don't merge" rule, and `reserved` (spending caps, releasing permissions) is always refused to the hub
  (`CENTRAL_LIMIT`, `CENTRAL_RESERVED`).
- **Circuit breaker.** 3 refusals or failures in a row from write tools (or 20 in the same request) pause the hub:
  every write tool answers `CENTRAL_PAUSED` until the person writes or taps **Resume**.
- **The person's caps.** The per-request cap and the breaker thresholds are defaults: the person adjusts them in the
  chat with the **Adjust caps** button ("frentes 3, disjuntor 5, total 30", or "padrão"), saved with the rules. It is a
  screen action, so the hub has no way to change its own caps.
- **Origin.** What a plugin tool returns comes from a front or a service; when its text cites approval, permission or
  gates, the answer carries `origem: { de: "frente" }` with the note that only the person approves.

The VVBuilder orchestrator adds its own caps for calls marked `central` (simultaneous fronts, fronts per hour, retries
per run, and a breaker on fronts that keep failing that only a person rearms), also adjustable only by the person
(`vvpost vvbuilder travas` or the panel).

- **Core and gates, for agents that load everything.** `--nucleo` advertises in full only
  `get_api_catalog`, `execute_dry_run` and `edit_project`, which make almost every measured call, plus two
  gates: `vvpost_consultar` (the other read tools) and `vvpost_operar` (the ones that write or call APIs),
  with `{ tool, args }`. The gate only swaps the name: the call goes through the same validation, policy,
  review locks and sanitizer as a direct call, and a tool that writes never goes through the read gate.
  `{ tool, help: true }` returns the description and schema, and a wrong argument comes back with the
  schema. `tools/list` drops from 44k to 13k characters. It works in any MCP client; it is meant for those
  that send every definition on every turn (OpenCode, Cursor, clients without tool search).

"Dry run" means the workspace doesn't change. The request **does reach the API** (that's the test), unless
`plan: true` is set or the server runs with `--read-only`. In a [protected environment](security-model.md#protected-environments)
(production: `prod`, `produção`, `live`... in the id or name, or `"protected": true` in the file) the AI
only gets `plan: true`, even with `--allow-env`. To limit the others too, use
`--allow-env dev,hml`.

Without a vault (in a VVBuilder job or in CI), the server reads secrets from `VVPOST_SECRET_<NAME>` in the process
environment, like `vvpost run`: the value applies to every environment that declares the variable, stays in memory
only and goes into the sanitizer, and the AI only sees the name. `execute_flow` takes `baseUrl` (localhost only) and
`startApi` like `execute_dry_run`: the flow's connectors go to the local API.

Limits that always apply ([dispatch limits](security-model.md#dispatch-limits)): at most 60 requests per minute (added up across
calls; `--rate` changes it), 4 at a time per environment, a timeout of up to 60 s and 200 requests per call
(`--max-requests` changes it; in a flow, polling attempts count one by one). Going over the rate doesn't
fail: the request waits for the window to open, just as going over 4 at a time waits its turn. Going over the
call's budget returns the execution with `POLICY_DENIED` and the reason. To let the AI only read,
use `--allow-methods GET,HEAD`: other methods are refused before sending, and `plan: true`
still shows everything.

## Search the documentation and the catalog

`search_docs` answers "where is this" without the agent opening page after page or getting every line that has a
word, as `grep` and `find_references` do. Everything runs on the machine, without a model and without embeddings, unless [meaning search](#search-the-documentation-and-the-catalog) is installed:

- **What goes in.** Each section of each `.md` page in the workspace (except translations and `docs/export/`), with
  its title and the ones above it, and the catalog objects: endpoints (method, path, description, body, response and
  query fields), shared schemas, connectors and flows. A result is `docs/orders.md#cancellation` or
  `endpoint:shop/create-order`; read the section with `get_source { kind: "page", id }` and the endpoint with
  `get_source { kind: "connector", id, endpoint }`.
- **Code facts.** In a workspace inside a git repository, the [backend facts](documentation.md#backend-facts) the
  code declares go in too: tables, views, columns, migrations, configuration keys, queues, jobs, permissions and
  databases (not dependencies). A result is `table:orders` or `job:expire-orders`, with the file and line in the
  `snippet`; `kinds: ["fact"]` searches only them. Each fact is linked to the page that cites it (the `table:orders`
  citation, the `{{> facts table}}` directive or a section with its name in the title), and `related` and `focus`
  lead from one to the other: `focus: ["table:orders"]` returns the section that describes the table.
- **The order.** BM25F, the ranking of Lucene and SQLite's FTS5: a rare term weighs more than a common one, the title
  counts more than the identifiers, which count more than the text. Words lose accents and plurals, and identifiers
  are split (`cepEntrega` finds `cep` and `entrega`, and the whole name too). Two query terms in a row in the text
  raise the result, and the exact route (`POST /orders`) or a schema's exact name comes first. A long section that
  explains the subject loses less to its length than a short title does, so it is not beaten by an endpoint that only
  names it.
- **Other words for the same thing.** A fixed dictionary of backend and API vocabulary in Portuguese and English
  translates and widens the query: `queue` finds the "fila" section, "comentário" finds `note`. Each query term counts
  once, by its best alternative, and a synonym weighs less than the word typed. No model, no embedding, no network.
- **Meaning search (optional).** Off until someone installs it: `vvpost search --install-semantic` downloads the ONNX
  runtime (`@huggingface/transformers`) and the quantized 300M [EmbeddingGemma](https://ai.google.dev/gemma/terms),
  about 700 MB, at a pinned revision with each file's sha256 checked, into the user's folder (`VVPOST_SEMANTIC_DIR`
  changes where). None of it is a VVPost dependency. The model runs on the CPU, from local files only, with no key and
  no network. The app indexes in a separate process when the workspace opens (the **Search** indicator in the footer
  shows reading, loading the model, indexing with a bar, and ready), and MCP does too when the client connects, also in a
  separate process; vectors are cached by text in a file both share (with a lock: one indexes, the other follows), so only what changed is redone. While indexing is unfinished,
  `search_docs` does not wait: it answers by words and says in `semantic` how much is left. The meaning list is merged with the BM25 one by RRF: a section still wins by its words, while endpoints
  and code facts gain by meaning, which finds `ExpiredBookingSweeper` for "reservas vencidas". The exact name still
  comes first. On a real backend, first-place answers went from 25 to 30 of 60 questions and top 3 from 32 to 37;
  each search takes about 0.6 s instead of 0.3 s, and the first one in each process about 5 s to load the model.
  `--no-semantic` or `VVPOST_SEMANTIC=0` turn it off; `--uninstall-semantic` deletes it.
- **Environment variables.** The variables of `environments/*.env.obk` are facts too (`env:SMS_TOKEN`), with the
  description, whether it is a secret and the environments that define it, never the value. When the code also reads
  it (`config:SMS_TOKEN`), they are one result: the code's key, with the environment's description.
- **What is linked.** Citations form a graph: the `{{> endpoint ...}}` directive, a route or a name in backticks in
  the text, a link to another page, a `$ref` to a schema, the page header's `affects:`. `related` brings what is close
  to the results in that graph (the schema of the endpoint found, the page that cites it), by personalized PageRank
  from them, like aider's repository map; a node everyone cites (the common error schema) weighs less. With `focus`,
  the same computation starts from the requested objects.
- **What was superseded.** A `deprecated` endpoint with a `successor`, or a page with `status: superseded` or that
  another one lists in its header's `supersedes:`, comes lower, with `supersededBy`, and the successor right after:
  search never hands over the old one as if it were current.
- **Always up to date.** The index lives in the server's memory and is rebuilt per file: a page whose size or date
  changed is read again on the next search, whether the change came from the app, MCP, sync or an editor; the
  catalog, when one of its files changes. Code facts are checked on every search; in a repository where reading them
  takes more than 300 ms, the reading holds for a few seconds (up to 30). On a 670 KB manual, the first search builds
  the index in about 200 ms and the next ones take 10 to 60 ms.
- **Big repositories.** The server starts building the index when the client connects, and files come from
  `git ls-files`. On GitLab (3,158 pages in `doc/` and 33 thousand code files), building takes about 13 s, before
  the agent's first question in most sessions, and each search afterwards takes about 0.2 s. Pages in a per-language
  folder (`doc-locale/ja-jp/`, `i18n/pt-BR/`) count as translations and stay out.

In the terminal, the same through [`vvpost search`](cli.md#vvpost-search). The measurement against `grep` and
`find_references` is in the [benchmark](benchmark-agentes.md#documentation-search).

## Project documentation

The server ships with instructions for the AI to use VVPost as its documentation tool, instead of
creating loose `.md` files around the repository:

- The `initialize` `instructions` say to document through the project document, starting from a
  template, with pages in `docs/` and the `{{> ...}}` directives.
- Resources: `vvpost://docs/guia` (the full guide, in Markdown) and `vvpost://docs/modelos` (the
  available documentation templates, in JSON).
- Prompts: `documentar_projeto` (optional `template` and `foco` arguments), `documentar_conector`
  (`connector`) and `aplicar_template` (`template`, default `builtin:c4`). In Claude Code they show up
  as `/mcp__vvpost__documentar_projeto` and so on.

- Skills (below): the same step-by-step guides in the Agent Skills format, which the client loads when it needs them.

For the same to apply outside MCP, `vvpost docs agents --out AGENTS.md` (or `CLAUDE.md`) appends to the
repository's instructions file a short snippet pointing to these tools. See
[Project document](documentation.md).

### Skills over MCP

The server publishes skills alongside the tools through the
[`io.modelcontextprotocol/skills`](https://skills.extensions.modelcontextprotocol.io/specification/beta/skills)
extension (SEP-2640). The skill ships and updates with the server: there's nothing separate to install, and the client only reads the
content when the agent decides to use it.

| Skill | What for |
| --- | --- |
| `criar-servico` | Create a new API from a description, code first: the code and the tests, then one `sync_code { create }` that derives the catalog, examples, scenarios and page from the code, with no hand-written spec. |
| `montar-projeto` | Set up the project of an API from OpenAPI specs or a Postman collection that already exist: import, contract tests (`matchesExample` on success) and the overview page. |
| `renomear-integracao` | Rename a service in the project and in the code with one `find_references` and one `edit_project`. |
| `deprecar-endpoint` | Mark an endpoint deprecated, with sunset and successor, in the catalog, tests and pages. |
| `mudar-autenticacao` | Change an API's auth: the new `config.auth`, the credential variable by name and the 401 example on every endpoint that requires auth, in one batch. |
| `testar-com-massa` | Test an endpoint with a data set: one scenario with `data` instead of one per case, and `generate_data` when there is no data set yet. |
| `editar-fluxos-e-conectores` | Change flows (nodes, edges, cases, dependencies), connectors and environments through `edit_project`, never by editing the file (`.obk` or JSON) on disk. |
| `atualizar-docs-com-o-codigo` | Update the catalog, pages and PDF in the same piece of work where an API changes (`sync_code`, `find_references`, `sync_openapi`, `edit_project`). |
| `chamar-api` | Call a catalog API through `execute_dry_run`, with the credential from the vault, and not through `curl`. |
| `documentar-projeto` | Write the whole project's documentation from a template; includes the guide in `references/guia.md`. |
| `documentar-conector` | Document a connector and its endpoints and link it into the project document. |
| `aplicar-modelo-de-docs` | Reorganize the document into a methodology template (C4, arc42, Diátaxis, ADR) without losing content. |

The first four are recipes: `install_agent_rules`, `vvpost connect` (for Claude Code) and `vvpost docs skills --out <repo>` also write them to `<repo>/.claude/skills/vvpost-<skill>/SKILL.md`, so the agent loads the steps by name without reading the server's instructions. With the recipes installed, the server instructions shrink to a few lines.

Each file is a `skill://<skill>/<file>` resource, read through `resources/read`. `skills/list` and
`skills/get` return the manifest (frontmatter, plus each file's SHA-256 and size), which the client checks
before loading, and `resources/directory/read` lists a skill folder. The server instructions mention `editar-fluxos-e-conectores`,
`atualizar-docs-com-o-codigo`, `chamar-api` and `documentar-projeto` by their URIs.

In Claude Code (v2.1.331 or newer, public beta) the skills show up as `/vvpost:<skill>` and in `/skills`.
It only reads skills from servers that speak the 2026-07-28 MCP revision, which VVPost speaks as of this version (below).
The skills complement the rule in `CLAUDE.md`/`AGENTS.md`; they don't replace it: the rule is loaded every session, and the
skill only when the agent opens it.

## Protocol versions

The server is "dual-era": it serves clients that open the session with `initialize` (2024-11-05 through 2025-11-25) and those on the
2026-07-28 revision, which is sessionless, where each request carries the version and capabilities in `params._meta`.

- `server/discover` returns the supported versions, the capabilities (with the skills extension) and the instructions.
- On a modern request, every result carries `resultType` and the server in `_meta`, and lists and reads carry
  `ttlMs` and `cacheScope`. A version the server doesn't speak returns `-32022` with the `supported` list.
- Over modern Streamable HTTP, the `MCP-Protocol-Version`, `Mcp-Method` and `Mcp-Name` headers must match the
  body (otherwise `400` with `-32020`); an unknown version returns `400` and an unknown method `404`. Requests without the
  modern version follow the rules of the `initialize` revision.
- Over stdio, `notifications/cancelled` stops the running tool.

### Names from before the English contract

Version 0.5.56-beta renamed the MCP to English (`enviar_arquivo` became `upload_file`, `proximo_pedido` became
`relay_receive`, `vvbuilder_pegar_tarefa` became `vvbuilder_claim_task`, `unlock { chave }` became `unlock { key }`, and
so on). Until 0.6.0 the server still accepts the old names, so a paired relay and saved prompts keep working
(`src/main/mcp/legacy-names.ts`):

- `tools/call` with an old tool name or Portuguese arguments runs the tool under its new name, with the same lock,
  validation and history, and the reply ends with a line naming what to use instead. A key the schema already knows is
  never replaced, and Portuguese enum values (`codigo`, `novo`) become the English ones.
- On the relay tunnel, `tools/list` also announces the old gate (`instrucoes`, `listar_acoes`, `esquema`, `executar`)
  and queue (`proximo_pedido`, `responder_pedido`, `baixar_anexo`) entry points, marked `Deprecated`, because some
  clients only call tools from the list. `executar { acao, argumentos, token_etapa }` calls the action directly, with the
  token as the `token` argument.
- Replies keep the English field names. When two Portuguese fields of a reply map to the same English name (`vazia` and
  `vazio` to `empty`, `pulados` and `ignorados` to `skipped`), the first takes the English name and the other keeps its
  original one, so no value is lost.

## Getting started

### From the app's status bar

With VVPost open, the **MCP** button in the footer starts the HTTP server for the open workspace at
`http://127.0.0.1:4470` (Streamable HTTP at `/mcp`, SSE at `/sse`). With the server running, **Copy URL** copies the `/mcp` address to paste into the client's configuration. Switching workspaces in the
Git panel restarts the server on the new folder. It has its own dispatcher and token cache: a
token Quick Request already obtained isn't reused by the AI. The port changes with
`VVPOST_MCP_PORT` and the token with `VVPOST_MCP_TOKEN` (the app's environment variables). For the
`--read-only`, `--allow-env`, `--allow-methods` and `--rate` modes, use the command line below; the
default limits apply here too.

### From the command line

With the CLI's npm package (`npm install -g vvpost`, see [cli.md](cli.md)), the server is the
`vvpost-mcp` command, with the same options: `vvpost-mcp --workspace /path/to/workspace`. From source,
it's the build's `out/main/mcp.js` file (`npm run build`). It runs on Node {{> value package.json#engines.node major}} or on VVPost's own Electron
with `ELECTRON_RUN_AS_NODE=1`, without opening a window.

```sh
node out/main/mcp.js --workspace /caminho/do/workspace                  # stdio
node out/main/mcp.js --workspace /caminho/do/workspace --transport http # http://127.0.0.1:4470
```

| Option | Effect |
| --- | --- |
| `--workspace <folder>` | VVPost workspace. Default: `$VVPOST_WORKSPACE` or the current folder. |
| `--project <id>` | The workspace project the tools work in when there's no `project` argument. Default: `$VVPOST_PROJECT`, or the project that contains the folder; otherwise, the Shared area. |
| `--repo <folder>` | The code repository the agent is working in. Default over stdio: the current folder's, when it's outside the workspace. If its `CLAUDE.md` or `AGENTS.md` lacks the VVPost rule, the server asks the agent to offer `install_agent_rules`. |
| `--transport stdio\|http` (or `--sse`) | `http` serves Streamable HTTP at `/mcp` and HTTP+SSE at `/sse` (with `POST /messages`). |
| `--port <n>` | Port for `http`. Default `4470`. |
| `--token <value>` | Requires `Authorization: Bearer <value>` over `http` (or `$VVPOST_MCP_TOKEN`). |
| `--oauth` | Over `http`, with the Enterprise module: no shared token. Each MCP client brings its own access token from the organization's IdP, and each call runs with the caller's policy and audit trail ([HTTP with OAuth](#http-with-oauth-enterprise-module)). Doesn't combine with `--token` or `--approve-review`. |
| `--read-only` | Nothing is sent to the APIs or written to the project: `execute_dry_run` becomes `plan` and editing is refused. |
| `--no-write` | The AI doesn't edit the project (`edit_project`, `import_postman`, `import_bundle`, `import_openapi` and `import_collection` with `apply` refuse), but can still fire requests. |
| `--approve-review` | A user command: confirms the auth, destination and code changes the AI made, then exits (see below). When the [central policy](#central-policy-enterprise-module) requires approval in the console, it refuses with `POLICY_DENIED` (exit code 3). |
| `--allow-env <ids>` | Environments where the AI can fire requests, comma-separated. The others only accept `plan`. With only one, `execute_dry_run` and `execute_flow` without an environment run in it. When the allowed environment is missing from the workspace, the refusal says so and brings the `upsertEnvironment` that creates it in the `hint`. |
| `--allow-methods <m>` | HTTP methods the AI can fire, comma-separated (e.g. `GET,HEAD`). Default: all. |
| `--rate <n>` | Requests per minute the AI can fire. Default `60`. Anything over it waits for the window to open. |
| `--max-requests <n>` | Requests per `execute_dry_run` or `execute_flow` call, polling attempts included. Default `200`. |
| `--pii-detect` | Also masks personal data in fields without `x-sensitive`, recognized by format (CPF, CNPJ, email, phone, card). Adds to `.vvpost/privacy.json` ([personal data](security-model.md#personal-data-and-the-agent)). |
| `--pii-types <types>` | The same, with only these types, comma-separated (e.g. `cpf,email`). |
| `--webhooks` | Also starts the local webhook server: the AI reads the events and `execute_flow` runs flows with a webhook node (each wait lasts up to 120 s). Hooks don't trigger flows in this mode. |
| `--webhook-port <n>` | Port for the webhook server (default: the one in `.vvpost/webhooks.json` or `4480`). |
| `--catalog <file>` | Shared connectors and flows, read-only (repeatable), as in the [CLI](cli.md#centralized-catalog-in-ci): the Control Plane's `GET /api/v1/catalog` response, a list of connectors or a single connector. The workspace's connectors inherit from them with `extends`. With the Enterprise module, the organization's central catalog comes in on its own after login, without this option. |
| `--tools <list>` | Advertises and serves only these tools: profiles (`leitura`, `contrato`, `docs`, `plugins`, `tudo`), names, wildcards (`*`, `vvbuilder_*`, `*_docs*`), the tools a plugin contributes (`plugin:<id>/*` or `plugin:<id>/<command>`, by the plugin id, not the namespace) and `-item` to take one out (the negation wins: `*,-install_plugins`), comma-separated. A wildcard that matches nothing is not an error; an unknown exact name is. Default: `tudo`. Without `install_agent_rules` in the list, the server doesn't ask to install the rule. |
| `--profile <role>` | The agent profile by role: `orchestrator` (the hub), `worker` (a pipeline step) or `full`; shortcuts `--orchestrator`, `--worker`, `--full`. `--tools`, when given, replaces the profile's tools. |
| `--enxuto` | `tools/list` carries only the first sentence and the argument types, and `describe_tool` returns the rest. |
| `--nucleo` | Advertises in full only `get_api_catalog`, `execute_dry_run` and `edit_project`; the others answer through `vvpost_consultar` and `vvpost_operar` (`{ tool, args }`). |
| `--usage <file>` | Reads `--stats` files (repeatable), shows each tool's usage, the unused ones and a suggested `--tools`, then exits (`--json` for JSON). |

### Central policy (Enterprise module)

With the Enterprise module and an organization that uses a Control Plane, the organization's agent policy
applies on top of the options above, in `mcp.js` and in the app's server. The organization comes
from the workspace (`.vvpost/organization.json`, below) or from `vvpost login <url>` on the machine; the rest
of the configuration (the IdP, the policy, the vaults, the central catalog) comes from the Control Plane after
login. The core only defines the
extension point (`controlPlane.agent` in `src/main/enterprise/control-plane.ts`); the rule for each
field and the console live in the module.

- **It only restricts.** Each limit is the stricter of the local option and the policy: allowed methods and
  environments are the intersection, `--read-only` and `--no-write` add to the policy's,
  and rate and concurrency take the lower value. The policy can protect environments by id
  (only `plan`, like production ones), and the file's `"protected": false` doesn't release those. It can also
  turn on format-based personal data detection, like `--pii-detect`.
- **Reread during the session.** The module reads the policy at startup and periodically; the server
  applies the current one on each call, without restarting.
- **Fail-closed.** Without a valid policy (not signed in, Control Plane unreachable, expired cache), the server
  falls back to its most restrictive mode: it reads the catalog, the sources and the documentation, but sends nothing to the
  APIs, writes nothing to the project, and masks personal data. The refusal carries `policy` with the reason.
- **Login.** Over stdio, the corporate login opens in the browser at startup (the URL goes to the log); until
  it finishes, restricted mode applies. In the app, the corporate account signed in from the account menu applies.
- **Review in the console.** When the policy requires approval in the console, the review of auth, destination and
  code is no longer local: the app and `--approve-review` refuse, saving in the editor doesn't count as a
  review, and VVPost automatically opens a review request with the hash of each item (the connector's
  document, or the code of the flow's nodes). The approval only applies if the content still has that
  hash; if the AI changes the item afterwards, a new request is opened.
- **Per-call audit trail.** Each tool call becomes an `mcpToolCall` event for the organization's
  audit: tool, project, connector, endpoint, flow, environments, result, error
  code and duration. Body arguments, headers, overrides, values and the response are never included.

- **Disabled features.** The organization can turn off MCP itself (every tool answers
  `POLICY_DENIED`) and features the agent would use, such as the Python node, scripts or
  `--webhooks` ([security model](security-model.md#disabled-features)).
- **Central catalog.** After login, the module syncs the organization's catalog, and bases
  inherited with `extends` resolve in `mcp.js` just as in the app, in a workspace that only has the
  service's connector. Without network access, the last copy on disk is used.

#### HTTP with OAuth (Enterprise module)

```sh
node out/main/mcp.js --workspace /path/to/workspace --transport http --oauth
```

With plain `http`, every client uses the same `--token`, and the policy is the process's login. With
`--oauth` there's no shared token and no process login: each MCP client (Claude Code, Cursor, a
pipeline agent) brings its **own access token** from the organization's IdP, the same one the app
requests for the Control Plane, and the server follows the
[MCP authorization spec](https://modelcontextprotocol.io/specification/2025-06-18/basic/authorization):

- **Discovery.** `GET /.well-known/oauth-protected-resource` (RFC 9728) gives the IdP issuer
  (`authorization_servers`) and the Control Plane API scope (`scopes_supported`). With no token, or a
  refused one, the answer is 401 with `WWW-Authenticate: Bearer resource_metadata="…"`, and the
  client opens the sign-in in the person's browser. The client needs an app registered in the IdP
  (in Entra ID, a public app with the API scope; in Okta and Keycloak, also through dynamic
  registration when the organization turns it on).
- **Checked by the Control Plane.** The server doesn't validate the JWT on its own: it sends the
  token to the Control Plane (`/api/v1/me` and `/api/v1/policy`), which checks issuer, signature,
  expiry and the person's role in the project. An expired token or one from another issuer is 401
  (`invalid_token`); no role, 403 (`insufficient_scope`); Control Plane down, 503 with
  `Retry-After`: without knowing who's calling, no restricted mode makes sense.
- **The caller's policy, on every call.** Each call runs with the agent policy of the person (or
  service account) who owns the token, intersected with the local options as above, and the
  `mcpToolCall` event goes to the audit trail with `surface: "http"` and the user the Control Plane
  takes from the token. Two people on the same server don't inherit each other's limits, and one's
  rate doesn't reset the other's.
- **Revocation within a minute.** A checked token is good for 60 s (or until it expires, if
  sooner); after that the server asks again, so a role removed in the console or a changed policy
  takes effect on the next check. Tokens never go to the log, the response or the audit trail.
- **SSE bound to the token.** Over HTTP+SSE, a stream's `POST /messages` is only accepted with the
  token of whoever opened `GET /sse`.
- **Review in the console.** When the policy requires approval in the console, the review request
  is opened with the token of whoever made the change. Local approval (`--approve-review`) doesn't
  exist in this mode.

The server still listens only on loopback. What changes is that the shared secret leaves each
agent's configuration, and each agent's identity goes into the policy and the audit trail.

#### The workspace declares the organization

```json
{ "controlPlane": "https://vvpost.contoso.com", "project": "payments" }
```

In `.vvpost/organization.json` (at the workspace root or in the project folder, which wins), versioned
with everything else. `environment` picks the broker environment. With it, that workspace's MCP doesn't run
without the policy: without the Enterprise module (the Community build), with a module older than this
setting or with the Control Plane unreachable, it stays in the most restrictive mode and says why.

A cloned repository can point to any host, including a fake Control Plane showing
a fake login. That's why `mcp.js` only opens the login on its own for a host the person has confirmed,
with `vvpost login <url>` or by signing in from the app's account menu (which shows the host). Until then, restricted
mode explains how to confirm it.

Without the module and with no organization declared, none of this exists and only the local options apply.

The HTTP transport only listens on `127.0.0.1` and refuses a `Host` or `Origin` that isn't local
(protection against DNS rebinding from pages open in the browser). Even so, use `--token` (or,
with the Enterprise module, `--oauth`) if other people use the machine.

In the examples below, replace `/caminho/vvpost` with the VVPost folder and `/caminho/do/workspace`
with the workspace folder (the one with `connectors/` and `environments/`).

## The MCP & AI module

![The MCP & AI module](assets/screenshots/en/mcp.png)

In the app, the **MCP & AI** module (in the sidebar's Integrations group, or "MCP & AI" in the palette) brings together what's
on this page: it starts and stops the server, has **Copy URL**, each client's configuration
(Claude Code, Cursor, GitHub Copilot) ready to copy, **Connect a code repository** (the
`vvpost connect` in one click: the app's server in the selected clients and the rule in the repository), the
table of the server's tools, the **Agent activity** and the AI edits that
are waiting for review. The screen is split into cards by subject, in three groups: **On this machine** (the MCP
server, connecting a client and connecting a repository), **Over the internet (relay)** (the tunnel, the paired agents
and the bell) and **Control** (the agent activity, the grants, the changes to review and the tools). Each card shows
its state in one line and its main button; the explanations sit in a collapsed **Learn more**.

### MCP tunnel (relay mode)

**Turn on tunnel**, in the MCP & AI module, publishes this MCP server to a cloud chat (ChatGPT, Claude or another MCP
client), for example to work on the VVBuilder pipeline steps through the `vvbuilder_*` tools:

- VVPost starts its own MCP listener at `127.0.0.1:8190`, with the full server (no profiles) and a token in the path:
  the connector address is `https://<tunnel>/<token>/mcp` (the token is kept in `<userData>/relay/secrets.json` and
  does not change between launches). Without the right token the listener answers 404; besides the local ones, only
  the Host of the open tunnel is accepted;
- the tunnel is Dev Tunnels when `devtunnel` is installed and signed in (a persistent tunnel just for the relay: the
  same address next time); otherwise a Cloudflare quick tunnel in the `vvpost-relay-tunnel` container (Docker or
  Rancher Desktop, no account; the address changes when the container is recreated, and the screen always shows the
  current one). In the tunnel card, **Tunnel** picks **Automatic** (this behavior), **Dev Tunnels** or **Cloudflare**;
  the choice is saved and used by the next **Turn on tunnel**, by the hub and by `--relay` with no type. Switching with
  the tunnel up restarts it with the chosen one, and when the connector address changes the screen warns you until you
  confirm **I've updated it** (the chat's connector needs the new address);
- the chat starts locked: only `unlock` and `instrucoes` answer (the locked `instrucoes` says how to pair and, with
  VVBuilder enabled, the pipeline counts, for the scheduled check); everything else is refused (`RELAY_LOCKED`). The
  chat calls `unlock`, gets a short code (like `K7-42`) and shows it in the conversation; VVPost shows the same code on
  the MCP screen (and in a system notification) with **Approve** and **Decline**. Once approved, access lasts until 30
  minutes without use, and each call renews it. The request expires in 5 minutes; after a decline, `unlock` waits 15 s
  before asking again;
- the approval also gives the chat an **agent key** (`vvk_...`), shown once. With it, `unlock { key }` unlocks again
  without asking you, so an agent woken later (like dots) gets back in by itself. VVPost keeps only the key's hash in
  `<userData>/relay/agentes.json`, with the MCP client name and the last use; the MCP screen lists the paired agents
  with **Revoke**. A key expires after 30 days without use, and 5 wrong keys in 10 minutes block key unlocks for 15
  minutes. **Change address** gives the connector a new token and revokes every key, and **Turn on the tunnel when
  VVPost opens** brings the tunnel back after a restart, like `--relay`;
- the chat sees a gate, not the tools: this instance's `tools/list` has exactly `unlock`, `instrucoes`,
  `listar_acoes`, `esquema` and `executar` (plus the two request tools below). The actions underneath are all the tools of the full server (VVPost's and
  the enabled plugins') and answer only through `executar { acao, argumentos }`, along the same path as `tools/call`
  (lock, activity, history and Secret Sanitizer alike); a direct call to any other tool returns `RELAY_GATE`.
  `instrucoes` without `token_etapa` is the controller mode: what to do now (start a project with context files through
  `upload_file` and `start_project`, ask for a job, see the state, take the next step with
  `executar { acao: "vvbuilder_claim_task" }`) and the list of actions. With the `token_etapa` the task returns,
  `instrucoes` asks VVBuilder (`vvbuilder_stage_instructions`) for the role, how to deliver and the step's action
  types, and lists only its actions (the plugin's step commands those types allow); `executar` with the token accepts
  only those and puts the `token` in the plugin action's arguments, and a step action without the token is refused with
  the hint to take the task. VVBuilder checks the token and the role again on its own server. `esquema { acao }`
  returns the action's `inputSchema` (without `token` for step actions) and `listar_acoes { token_etapa?, busca?,
  cursor? }` pages the list; an unknown action comes back with the 5 closest ones. The plugin tools on the worker that
  the pipeline allows in the step (VVBuilder's `acoes.ferramentas_do_passo.kits`: the Blender of
  `vvpost-ferramenta-blender`, for example) show up in the step's `instrucoes`, with how to call them through the
  step's `kit` server (`vvbuilder_call_step_tool`, tool `executar`).
- a plugin command can return images in the `imagens` field (`[{mimeType, data}]`, base64; png, jpeg, webp or gif, up
  to 4 of about 1.5 MB each): they leave the JSON and reach the chat as MCP `image` content next to the text, with
  `attached_images` in the JSON. The relay's `vvbuilder_read_file` uses this so the chat can see a render.
- the central chat can send a request to the relay agent (the external chat or agent connected through the tunnel):
  the **Relay agent** option shows up in the hub's CLI picker only while the tunnel is on. The message becomes a
  request in a queue (`<userData>/relay/pedidos.json`, owner-only) with the model, the effort and whether to work in a
  subagent (on by default) and the workspace's [pipeline](#the-optional-pipeline) mode; the gate gains `proximo_pedido { pedido?, esperar_s? }` and `responder_pedido { pedido,
  texto, final, pergunta?, opcoes?, erro?, modelo_usado?, esforco_usado?, subagente_usado?, anexos? }` and
  `relay_download_attachment { pedido, anexo, parte? }`, locked like the rest.
  The locked `instrucoes` only counts waiting requests, and any unlocked gate answer ends with a line about them. A
  request taken and not answered in 15 minutes goes back to the queue (failed after 3 returns); one nobody takes in 24
  hours expires. Partial answers show up as progress, a question with options becomes buttons in the conversation, and
  the person's next message joins the open request. With the tunnel off, the request waits in the queue and the
  conversation offers **Turn on tunnel** and **Send to … on this machine**. VVPost counts the agent as active while a
  `proximo_pedido` wait is open, while it holds a request within the 15 minutes (with no new message from the person in
  it), or for 2 minutes after any call unless the last search found the queue empty (`RelayPedidos.agenteAtivo()`).
  Without a CLI on this machine, the hub's setup step accepts the relay: with the tunnel up, a paired agent or the
  doorbell on, the conversation doesn't stop at "missing a CLI".
- attachments in the hub's conversation go both ways. What the person attaches in the box (up to 5 files of 10 MB per
  message) stays in the conversation's folder, under `<userData>/central/<workspace hash>/anexos/<conversation>/`; the relay request lists
  each one with id, name, type and size (never the path), and the agent downloads it with `relay_download_attachment` (base64 in
  2 MiB parts; an image up to 1 MiB also comes as `image` content). To send files to the person, the agent uploads each
  one with `upload_file` and calls `responder_pedido` with `attachments: [{ upload, name? }]`:
  VVPost copies the file to `<userData>/relay/anexos/<pedido>/` and it shows up as an attachment on the agent's
  message. In the conversation, tapping an attachment shows the file in its folder (it doesn't open or run it). With
  Claude Code or Codex on this machine, the message carries the paths and Claude Code gets the attachments folder in
  `--add-dir`.

While the tunnel is on, the status bar shows **MCP (Relay)**. **Turn off tunnel** closes the listener and the tunnel,
removes the Cloudflare container and locks access again. From the command line, `VVPost --relay` (or
`--relay=devtunnel|cloudflare`; `--gpt-relay` still works) does the same as the button at launch and shows the address
in a dialog. The tunnel does not need VVBuilder running.

#### Doorbell (Slack)

An agent like dots only reads the queue when something wakes it. The **Doorbell** card, in the MCP tunnel section,
takes a Slack incoming webhook: create a "VVPost" app from the manifest the card copies (scope `incoming-webhook`
only), install it in a private channel with just you and the agent, and paste the webhook (`https://hooks.slack.com/
services/...`) in the card or straight into the relay conversation box in the central chat (there it becomes the
doorbell and never reaches the agent). In the agent, create a trigger for new messages in that channel whose author is
the VVPost app.

- the webhook is a secret: VVPost encrypts it with the system vault (`safeStorage`) in
  `<userData>/relay/campainha.json` (owner-only) and the screen shows only its end; without a vault it lasts until
  VVPost closes. **Remove the doorbell** erases it;
- the doorbell only rings while the tunnel is ready and the agent is stopped (`agenteAtivo()` false), 30 s after the
  request enters the queue. The message carries only `VVPost: pedido 42` (or `VVPost: pedidos 42, 43`): never the
  text, the address or the token. Requests close together share one ring (at most one a minute and 30 an hour);
- with no one picking up, it rings again at 5, 15 and 30 minutes; 10 minutes after the fourth ring the conversation
  says the agent didn't answer and offers **Ring again** and **Send to … on this machine**. A Slack refusal
  (`no_service`, `channel_is_archived`, ...) stops the doorbell and shows up in the conversation with **Paste another
  webhook** and **Try again**; a network error tries again in 1 minute;
- with the VVBuilder plugin (0.43.0 or later), VVPost also watches the pipeline through
  `vvbuilder_pipeline_status { vigia: true }` (the app's call skips the lock and doesn't count as the agent's use): when a step waits for
  the relay, the doorbell rings `VVPost: etapa da esteira` with the same rules, in the same ring as any request. The
  plugin reads VVBuilder's `GET /api/relay/vigia` (v0.46.0 or later), which doesn't count as relay use either; with the
  doorbell on, tested and no unanswered request, VVBuilder's `auto` mode counts the relay as active. An older VVBuilder
  has no watcher, and VVPost looks again every 5 minutes;
- **Try it** sends a test request with a code (`T-1234`) in the `relay-teste` conversation; the agent answers it with
  `responder_pedido` and the card shows **Events ok** with the round-trip time. With no answer in 10 minutes, the card
  says so and the test request is cancelled;
- every answer from the person wakes the agent: tapping an option and typing in a waiting request enter the queue; a
  new message in a request the agent still holds rings if it doesn't call the MCP within 2 minutes; approving access
  (pairing) rings the waiting requests right away or, with none, `VVPost: acesso liberado` once (within 10 minutes); a
  pipeline step approval rings through the watcher;
- with the doorbell on, the controller `instrucoes` teaches the agent the trigger: on `VVPost: pedido N`, call
  `proximo_pedido` and answer; an empty queue says the agent can sleep until the next ring;
- without a doorbell nothing locks: the request waits in the queue, and when an agent is paired the conversation shows
  a notice with **Paste Slack webhook**, **Set up doorbell** (opens the MCP screen) and **Don't show again**.

#### Doorbell (GitHub)

Without Slack, the same card rings through GitHub. Sign in to GitHub in VVPost (from the Explorer), type a private
repository as `owner/name` and click **Use GitHub**. VVPost creates the `vvpost-relay` branch (with a
`.vvpost-relay.md` file) and opens a draft PR "VVPost relay (não juntar)", or reuses the one already open, and each
ring is a comment on it with the same message (`VVPost: pedido 42`). In the agent, create a trigger for a new comment on
that PR.

- only a private repository: the comments are visible to anyone who can see the repository. No secret is stored: the
  token is the GitHub account's, read at each ring, and `campainha.json` keeps only the repository and the PR number;
- the rules are the Slack ones (grace, insisting, cap, test and **Events ok**). A GitHub refusal (`401`, `403`, `404`)
  stops the doorbell and shows the reason; `5xx` or no network tries again in 1 minute;
- one channel at a time: pasting a Slack webhook takes GitHub off, and **Use GitHub** takes the webhook off.
  **Remove doorbell** leaves the PR open: close it on GitHub when you want.

### Live agent activity

While an agent is using MCP on the open workspace, the **Agent · VVPost MCP** panel opens in the corner of
the window with the session's log: each tool called and its response, as the agent sees them (`→ write_docs_page
{ file: "docs/guia.md", edits }` and, once it responds, `✓ documentErrors: 0` or `✗ BLOCKED: ...`), and the
AI change notices that need review. Every request the agent makes to MCP shows up: read, search, run and
edit tools, plus reads of resources, skills and prompts. Consecutive reads from the same tool collapse into one
line (`→ get_source ×4 · reads`) that expands to each one. What the agent reads straight from disk with the
client's own tools doesn't go through MCP and doesn't show up. The panel has a maximum height and the log scrolls (it sticks to the last
line unless you scroll up to read). The grip left of the title drags it and anchors it to the nearest corner (a
click on the grip switches corners; the corner is saved). The arrow collapses the panel into an **Agent**
button that shows what's running and how many changes are waiting for review; it never disappears. A few
seconds after the last call, with nothing to review, it collapses on its own and opens again on the next one.
The MCP & AI module also keeps the session's list.

This works for both ways of connecting the agent: the status bar server and the `vvpost-mcp` the
client starts over stdio. Both write the start and end of each call to a per-workspace file
in the user's temp folder (outside the project, so nothing goes into Git), and the app watches that
file. Only a summary goes there: argument names, short values and a few response fields, after the
Secret Sanitizer and the personal data mask. That's why the arguments show up when the tool
responds: before that, the line shows only its name. `VVPOST_MCP_ACTIVITY=0` in `vvpost-mcp`'s environment
turns the recording off.

The status bar and the MCP & AI module also show when the client started `vvpost-mcp` over stdio on the open
workspace: **MCP: Active (CLI)** with the dot lit, even with the app's server off. While it runs, each
stdio server leaves a file named after its process id in a folder next to the activity file, and the app counts the
ones still alive. Clicking the toggle still starts the app's HTTP server, which only clients configured by URL need.
`VVPOST_MCP_ACTIVITY=0` also hides it.

### Agent runs in the app

What the agent runs shows up where the runs you start yourself do, marked as the agent's:

- **History:** every `execute_flow` and `execute_dry_run` (scenario batch, request batch or single request) becomes an entry,
  with an **Agent** badge and the tool in the inspector; the **Agent** filter lists only those. The level is the one
  set for the source (Flows, Scenarios, Requests), and the masking is the same as the app's, on top of the agent's
  personal data mask. The status bar server writes to the app's database; the `vvpost-mcp` over stdio opens the same
  file (`vvpost.db` in the app's data folder, or `VVPOST_HISTORY_DB`), like `vvpost run --history`.
  `VVPOST_MCP_HISTORY=0` in its environment turns this off.
- **Flow Studio:** with the flow open (and nothing of yours running), the nodes light up as the agent's run goes
  and the result stays on the canvas, with a note that it came from the agent.
- **Tests:** while the agent runs a scenario batch of the selected connector or a flow in the matrix, its cells
  show as running, as when you press play; they fill in as each one finishes, with a strip saying the agent ran them.

The runs reach the app through the same activity file, after the Secret Sanitizer and the agent's personal data
mask; large node outputs and logs are cut there (the History keeps them up to its own limit). `plan: true` runs
nothing and shows nothing. Changes the agent makes to files (connectors, flows, environments, docs) already reach
the open tabs through the workspace watcher, and so do the AI review marks in `.vvpost/`, so the review notice
updates when the agent marks a flow without changing its file.

## Claude Code

```sh
claude mcp add vvpost -- node /caminho/vvpost/out/main/mcp.js --workspace /caminho/do/workspace
```

For the whole project, in a `.mcp.json` at the root of the workspace repository:

```json
{
  "mcpServers": {
    "vvpost": {
      "command": "node",
      "args": ["/caminho/vvpost/out/main/mcp.js", "--workspace", "."]
    }
  }
}
```

With the server over HTTP: `claude mcp add --transport http vvpost http://127.0.0.1:4470/mcp`
(with a token: `--header "Authorization: Bearer <token>"`), or `--transport sse` with
`http://127.0.0.1:4470/sse`.

## Cursor

In `.cursor/mcp.json` in the project (or `~/.cursor/mcp.json` for all projects):

```json
{
  "mcpServers": {
    "vvpost": {
      "command": "node",
      "args": ["/caminho/vvpost/out/main/mcp.js", "--workspace", "/caminho/do/workspace"]
    }
  }
}
```

Over HTTP: `{ "mcpServers": { "vvpost": { "url": "http://127.0.0.1:4470/mcp", "headers": { "Authorization": "Bearer <token>" } } } }`.

## GitHub Copilot (VS Code)

In `.vscode/mcp.json` in the workspace (Copilot uses the tools in Agent mode):

```json
{
  "servers": {
    "vvpost": {
      "type": "stdio",
      "command": "node",
      "args": ["/caminho/vvpost/out/main/mcp.js", "--workspace", "${workspaceFolder}"]
    }
  }
}
```

Over HTTP: `{ "servers": { "vvpost": { "type": "http", "url": "http://127.0.0.1:4470/mcp", "headers": { "Authorization": "Bearer <token>" } } } }`.

Without Node installed, use VVPost's Electron: `"command": "/path/to/electron"`, the same
`args` and `"env": { "ELECTRON_RUN_AS_NODE": "1" }`.

## Editing the project

The AI learns the project through `get_api_catalog` (with each connector's file and the list of flows),
`get_source` and `get_schema`, and changes it with `edit_project`. The batch is a list of operations
applied in order to an in-memory copy, so an operation sees the effect of the earlier ones (creating
the parent connector and then its children, for example). At the end, everything is validated against the JSON Schemas,
inheritance (missing parent, cycles), credentials and the commit leak guard, and only then are the files
written; on any error, nothing changes and each error points to the operation (`ops[3] (upsertEndpoint)`).

Connector, endpoint and scenario operations work the same way on a connector stored as a
base flow: the write layer writes to its flows, only the files that change (a new endpoint
gets its own file next to the base). Renaming a base or changing its file is done with `upsertFlow`.
A literal credential in a flow (auth, OAuth2 node, mTLS or a sensitive header) is refused just as it is in a connector.

| Operation | What it does |
| --- | --- |
| `upsertConnector {connector, file?}` | Creates or replaces the whole connector. Without `file`, a new connector is born in the workspace's format, as in the app and on import: in a workspace without `.connector.obk` files, it becomes a [base flow](flows.md#flow-inheritance) in `flows/<id>/` (`edit_project` appends `migrateConnector` at the end of the batch, and writes it as `.connector.obk` if the conversion doesn't pass the AI rules, such as a `{{SECRET}}` in an endpoint header); otherwise, `connectors/<id>.connector.obk`. An existing connector stays in its current file. |
| `patchConnector {id, set}` | Changes `name`, `description`, `version`, `extends` or `config`; `null` removes. `config` merges by key (changing the `baseUrl` doesn't require resending the `auth`), and `headers` merges by name, in the `{"Name": "value"}` format (`null` removes a header; the `[{name, value}]` list is accepted and converted). |
| `moveConnector {id, newId?, extends?, file?}` | Renames (the children's `extends` and the flows' nodes follow, and so do the file and the `.md`, if they followed the default name), changes the parent (`null`: it becomes a root) or moves it to another folder. On a base flow, the rename also takes the folder, the request flows' ids and `extends`, and the `{{> connector ...}}` and `{{> endpoint ...}}` directives in `docs/`, in one call. |
| `deleteConnector {id}` | Deletes the connector and its `.md`; refused if something inherits from it. Warns about the flows that use it. |
| `upsertEndpoint {connectorId, endpoint, keepScenarios?, index?, folder?}` | Creates or replaces by id. Without `endpoint.scenarios`, existing scenarios stay; without `bodySchema`, `query` or `queryParams`, the ones already declared stay too, with a warning (`null` removes). A JSON body sent as text is saved as the object. A new database query that fits a `.sql` becomes `databases/<database>/<folder>/<id>.sql` ([Databases](databases.md#queries-in-sql-files)). |
| `deprecateEndpoint {connectorId, endpointId, sunset, successor?}` | Marks the endpoint deprecated: `deprecated: true`, a note with the date (`sunset`, `YYYY-MM-DD`) and the successor in the description (a second call replaces the note), and the `Deprecation`, `Sunset` and `Link` (RFC 8594, when `successor` is a URL) headers on the 2xx response examples. |
| `moveEndpoint {connectorId, endpointId, toConnectorId?, newId?, index?}` | Changes the connector, id or position; flows follow. |
| `deleteEndpoint`, `upsertScenario`, `deleteScenario` | Endpoints and test scenarios (`{id, name, overrides?, assertions}`). |
| `setBodyField {connectorId, endpointId, path, field}` | Creates, changes or removes (`field: null`) a field of the body schema by path (`cliente.nome`, `itens[].sku`), without writing JSON Schema: `field` is `{type, required?, description?, enum?, format?, items?, default?, example?, minimum?, maximum?, minLength?, maxLength?, pattern?}`. It's what builds the app's typed form. |
| `setQueryParam {connectorId, endpointId, name, param}` | Adds, changes or removes (`param: null`) a documented query parameter of the endpoint (`queryParams`: the ones the API accepts and the request doesn't send), without resending the whole endpoint: `param` is `{description?, required?, schema?}`, and `type`, `format`, `enum` and `example` outside `schema` go into it. A parameter definition put in `query` (which holds the values the request sends) by `upsertEndpoint` or `upsertFlowNode` moves to `queryParams`. |
| `upsertSchema {name, schema}`, `setSchemaField {name, path, field}`, `deleteSchema {name}` | [Shared schemas](catalog.md#shared-schemas) (`schemas/<name>.schema.obk`), referenced with `{"$ref": "schema:<name>"}`. Changing one changes every endpoint that references it; `setBodyField` on a body that is `{"$ref": "schema:X"}` changes `X`. With `fillExamples: true`, `setSchemaField` also adds the new field (with `field.example`, or an empty value of the type) to the response examples that reference the schema, including inside a list, and removes it from them with `field: null`. Without it, a new optional field (by `setSchemaField` or a new property in `upsertSchema`) comes back with a warning listing the examples that reference the schema and lack the field, since they still validate but show the old response. A batch that removes a required field and creates another one in the same object without `required` comes back with a warning: if it is a rename, the new field needs `required: true`. `deleteSchema` is refused while something references it at the end of the batch (an op later in the same batch can remove the reference). `get_source { kind: "schema" }` lists and reads the schemas, with their usages. |
| `extractSchemas {minUses?}` | Migration: every `$defs` entry that's identical across `minUses` (default 2) or more schemas becomes a shared schema, referenced in place of the copies. |
| `setBodySchema {connectorId, endpointId, schema?, fromBody?}` | Replaces the whole `bodySchema` (`null` removes) or, with `fromBody: true`, generates it from the endpoint's default body. The current schema and fields already come in `get_api_catalog` with `connectorId`. |
| `upsertEnvironment {environment, overwriteValues?}` | Creates the environment or merges variables; without `overwriteValues`, the value, type and `isSecret` of existing ones stay. |
| `setVariable {environmentId, name, value?, secret?, description?, placeholder?, overwrite?}`, `deleteVariable`, `deleteEnvironment` | Variables and environments. `secret: true` writes `__REQUIRED_SECRET__`. |
| `renameVariable {from, to, environmentId?}` | Renames a variable in every environment that has it (or only in `environmentId`), in the same position. A secret's value follows the new name in the local vault, without going through the AI. The `{{...}}` references are renamed with `replaceReferences` (or `rename`). |
| `upsertFlow {flow, file?}`, `deleteFlow {id}` | Whole flows (`flow.json`). A request node that already exists keeps its `bodySchema`, `query` and `queryParams` when the new one doesn't bring them, as in `upsertFlowNode`. To change an existing flow, the piecewise ops below avoid resending the whole file. |
| `patchFlow {id, set}` | Changes `name`, `description`, `version`, `extends`, `order`, `defaults`, `hints`, `requiresAuth` or `deprecated` without touching the nodes; `null` removes (the `name` stays). On a connector's base flow (`loja-api`), `name`, `description` and `version` go through `patchConnector`. When a connector's `version` changes and the project document was on the old version, the document follows (`docsVersion` in the response). |
| `upsertFlowNode {flowId, node, index?, after?}`, `deleteFlowNode {flowId, nodeId}` | Creates or replaces a node by id; a request node that replaces another keeps the `bodySchema`, `query` and `queryParams` it doesn't bring, with a warning (`null` removes) (a new node goes at `index`, or at the end; with `after`, it also gets the `after → node` edge). Deleting a node takes its edges with it. |
| `setFlowEdges {flowId, edges}` | Replaces the flow's edges (`[{from, to, branch?}]`; `[]` removes all); an edge to a node that doesn't exist is refused. |
| `upsertFlowCase {flowId, case, index?}`, `deleteFlowCase {flowId, caseId}` | A flow case ([flow cases](flows.md#flow-cases)): `{id, name, vars?, assertions?, expectError?}`. Several scenarios on the same path become one flow with one case each. |
| `setFlowDependsOn {flowId, caseId?, dependsOn}` | What runs before the flow (or, with `caseId`, the case): `"<flow>"`, `"<flow>#<case>"` or `"#<case>"`; empty or `null` removes it ([order between flows](flows.md#order-between-flows)). |
| `migrateConnector {id}` | Converts a `.connector.obk` connector into [flows](flows.md#converting-connectors-into-flows) (a base and one flow per endpoint, in `flows/<id>/`), with the same inheritance resolved; the docs come along. A connector that doesn't fit the flow format is refused with the reason. |
| `writeDoc {connectorId, markdown}` | The connector's `.connector.vvpost.md` (`""` deletes it). |
| `replaceReferences {from, to, in?, code?}`, `writePage {file, edits \| markdown}` | `replace_references`'s rename and a `docs/` page (as in `write_docs_page`) in the same batch as the catalog, all or nothing. Renames run before the other ops, and a `find` copied from the page as it was before the rename still finds the snippet. A whole API change, such as renaming a field, adding another with `setSchemaField { fillExamples: true }` and describing it in the guide, fits in one call. With `code: true` (and `--repo`), or `code: ["src/", "tests/"]` to limit it to some folders or files (when the term is also another API's, such as a third-party parameter), the rename also reaches the code repository's tracked text files (code, tests, README; not the workspace, `.claude/` or `.vvpost/`), in the same all-or-nothing batch, and the response lists them in `code`: no separate find-and-replace script. |
| `rename {from, to, in?}` | Renames an integration in one op: the connector whose id is the old name (`moveConnector`), the variables with the name as a word (`TRANSNORTE_API_KEY` becomes `NORTELOG_API_KEY`, with `renameVariable`), and the name in every casing (`TransNorte`, `transnorte`, `TRANSNORTE`, `trans-norte`) in flows, connectors, schemas and pages, through `replaceReferences`. The response carries `renamed`, and, with `--repo`, `inCode`: the files and lines of the code repository that still have the old name, for the agent to change there without searching. |

The same layer (`src/main/project`, `applyProjectOps`) writes the Postman import in the app, which
also uses `storeSecret` to send values to the vault. The AI doesn't have that operation.

### Migrating a Postman collection through the AI

When the app's importer can't handle it on its own (a large collection, a hierarchy that needs adjusting,
repeated requests that should become scenarios), hand the JSON to the AI and ask for the migration:

1. `import_postman { collection, environments? }` converts it and returns the operations (`ops`), a summary
   and the warnings (scripts ignored, unsupported auth). Nothing is written.
2. The AI adjusts the operations: renames ids, changes `extends`, merges requests into scenarios of one
   endpoint, deletes duplicates, writes the documentation.
3. `edit_project { ops, dryRun: true }` checks it; without `dryRun`, it writes.

`import_postman` with `apply: true` writes directly; `onConflict: "merge"` adds endpoints and
variables to connectors and environments that already exist, and `"replace"` replaces the documents.

### Moving a project to another through the AI

`export_project` returns the bundle in `bundle` (with `summary` and `warnings`), and `import_bundle`
takes the object or the file's text in the other project. Ids that already exist follow the mode of
each conflict map, by the key shown in the plan: `merge` (default) adds only what's
new and keeps the project's flow, `rename` imports alongside with a different id (the flows' nodes
follow) and `replace` rewrites. If the bundle carries a value in a secret variable, the AI doesn't
write the value: it goes into the sanitizer and the variable is listed in `pendingSecrets` for the user.

### One auth for several APIs

When two APIs share the same auth, the AI builds a single auth base, without a `baseUrl`. Each API becomes
a base that `"extends"` the auth and has its own `baseUrl` ([flows.md](flows.md#flow-inheritance)).
`get_api_catalog` shows the auth with the APIs as its children in `tree`, and the login runs once for
both. If the auth lives in the Shared area of a workspace with projects, it applies to every
project, and inside them it shows up as `readOnly`.

The same goes for the documentation of a workspace with projects: the template saved at the root
(`save_docs_template` without `project`) shows up in every project as `shared:<file>`, and a
logo that isn't in the project (`"logo": "docs/assets/marca.svg"`) comes from the Shared area. That way the
PDFs of every project follow the same standard, with the brand in a single place.

### Rules for AI writes

- **Flows and connectors only through the tools, never through the file.** The server instructions, the
  `editar-fluxos-e-conectores` skill, the `edit_project` description and the `install_agent_rules` snippet tell the
  agent that these files change only through `edit_project`: a hand-written `.obk` or JSON skips validation, the auth and code
  review and the history. The app and the server know what VVPost wrote (a per-user log, outside the project, with
  the version of each flow and connector written by the app, the MCP and the CLI). Whatever changes on disk without
  being in that log, and isn't equal to Git's HEAD (checkout, pull), was edited outside:
  - the next MCP response carries `externalEdits { files: [{file, problems?}], hint }`, once per file version, with
    what `vvpost validate` rejects in it, and asks to redo it through `edit_project`;
  - the app shows a notice with the file and, if it became invalid, why (an invalid file already stays out of the catalog).

  The `AGENTS.md`/`CLAUDE.md` snippet gained this rule (`<!-- vvpost:edit-by-mcp -->`): in a repository with the old
  snippet, the server offers `install_agent_rules` again, which only adds the rule.

  A project that still has files in JSON (connectors, flows, environments or schemas), which VVPost no longer opens
  and leaves out of the catalog, gets one more line in the instructions, with the count, asking the agent to offer
  `backend_contract { action: "project" }`, which swaps each one for the `.obk` in the same place without loss
  (`check: true` only shows it). The agent doesn't convert on its own. The line only shows up when the profile has
  `backend_contract` and editing is on.

- **No secret value goes through the AI.** Secret variables are created with
  `__REQUIRED_SECRET__` and the user fills in the values in the app (Git › pending items) or by importing the
  Postman environment through the app. Secret values from a collection sent to `import_postman` aren't
  written and go into the sanitizer, so they don't come back even in error messages. The AI also can't
  turn a secret into plain text, or create a credential-named variable (`*_TOKEN`,
  `*_PASSWORD`...) with a value.
- **No credentials in files.** The batch is refused, without echoing the value, if a file would gain a
  literal credential (auth, passphrase, a sensitive header without `{{VAR}}`), a vault value in
  any encoding, a PEM key or a credential the sanitizer knows.
- **`[REDACTED_SECRET]` is preserved.** What the AI read masked goes back, on write, to the value that
  was in the same place in the file (matching endpoints, scenarios and nodes by id); with no previous value
  there, it's an error.
- **Flow code written by the AI requires review.** A flow with Python or plugin nodes that the AI
  created or changed (only the code counts; renaming doesn't) is "awaiting review" in the same
  `.vvpost/mcp-review.local.json`, under the key `flow:<id>`. Until the user approves it in the Catalog's review
  panel, saves the flow in Flow Studio or runs `--approve-review`, `execute_flow` only accepts `plan: true` on it: otherwise, the AI
  could run arbitrary code on the user's machine by writing a Python node. Approved code is
  recorded by hash in `.vvpost/mcp-reviewed.local.json` (out of Git), and a flow with code that
  no one has reviewed on this machine (edited by hand or coming from a `git pull`, for example) gets the flag the next time MCP or the panel looks at the flows.
- **`{{SECRET}}` doesn't go into flows**: a node could send the value to any URL when the
  user runs the flow. Code nodes (Python, plugin) written by the AI produce a warning for the
  user to review. In a [base flow](flows.md#flow-inheritance), the exception is the base's auth: the
  `defaults` (auth, mTLS and headers) and the login and OAuth2 nodes can reference secrets, like a connector's
  `config.auth`. An endpoint (a request node) can't, not even in a header: an
  `Authorization: Bearer {{TOKEN}}` written on the endpoint is refused with
  `num fluxo, a credencial vem da auth do conector do nó` (in a flow, the credential comes from the node connector's auth). Put the header in the base's
  `defaults.headers` or use its auth. That's why a `.connector.obk` connector with a `{{SECRET}}` in an
  endpoint header isn't converted by `upsertConnector` and stays as it is. This rule applies only
  to what the AI writes: through the app, the user can put the `{{SECRET}}` in the endpoint's header.
- **Auth and destination changes require review.** When a batch changes, on a connector with a credential,
  the auth, mTLS, credential headers, secret references or the origin of the `baseUrl` or
  of the token/login URL (including through the environment variable it uses), the connector is
  "awaiting review" in `.vvpost/mcp-review.local.json` (out of Git). Until the user reviews it,
  `execute_dry_run` only accepts `plan: true` on it and MCP's catalog marks it `review`. Turning off
  server certificate verification (`tls.insecure` on the connector, `insecureTls` on an endpoint or a
  request node) also requires review, with or without a credential: the AI can turn the option on,
  but only fires with it after the user confirms.
- **Destination and key from your own environment don't require review.** The exception is a connector
  that takes everything from environments you configured: the `baseUrl` (and the token or login URL,
  when absolute) starts with a plain `{{VARIABLE}}`, every secret it cites is declared in one of those
  environments, credential headers are only `{{REF}}`, and there is no mTLS or `insecureTls`. So the AI
  can set up the project, point it at `{{SHOP_URL}}` with `{{SHOP_API_KEY}}` and run the scenarios
  without waiting for you: it only picks among destinations and keys you already gave, without writing a
  host or seeing the value. An environment the AI wrote, in this batch or earlier, doesn't count (VVPost
  keeps which ones in `.vvpost/mcp-ai-environments.local.json`, out of Git) until you change it in the
  app. An earlier mark, like the one for the host that came from an imported spec, goes away once the
  connector points only at the environment (`reviewCleared` in the response).
- **Reviewing in the app.** As soon as the AI makes one of these changes, the notice shows up at the top of the
  agent log, on any screen, with **View details** (what's being confirmed and the file's diff since the last
  review, with a button to open the connector in the Catalog or the flow in Flow Studio) and **Approve** right
  there. It stays until it's resolved: time doesn't remove it, and collapsing the panel only sums it up on the
  button (**1 to review**). Once resolved, the log keeps how it left: approved there, or resolved elsewhere
  (saved in the editor, approved in the Catalog or from the command line). The Catalog shows the "AI changes to review" panel, with what's being
  confirmed for each item (the connector's effective auth and destination, with inheritance, or the flow's code
  nodes) and the **Approve** and **Approve all** buttons. Saving the connector in the editor also counts as
  a review, and `node out/main/mcp.js --workspace <folder> --approve-review` approves everything from the terminal (when the
  [central policy](#central-policy-enterprise-module) requires approval in the console, only the console approves). Without this, an AI could
  switch the `baseUrl` to another host and fire with the real token. Renaming and reorganizing don't require
  review.

The threat model is a client that talks to VVPost only over MCP. The values live in the
[local vault](security-model.md#local-vault), encrypted and outside the workspace folder: an agent with
access only to the project folder (Claude Code running in it, for example) finds no values there, and the
vault file alone can't be opened without the key from the system keychain.

## Secret Sanitizer

All tool output, error messages included, goes through the sanitizer before reaching the
client, and the final text goes through it again as a safety net. A real credential becomes
`[REDACTED_SECRET]`; a `{{NAME}}` reference (on its own or after the scheme, `Bearer {{NAME}}`)
stays visible, because it's the variable's name and not its value. There are three layers:

1. **Known values.** The local vault's values, `isSecret` variables and
   those with sensitive names (`*_PASSWORD`, `*_TOKEN`, `*_SECRET`, `*_KEY`...), literals written in the auth
   or in the connectors' sensitive headers, and everything the dispatcher sees go by: sensitive
   request headers and parameters (including a login's `inject` header), tokens
   returned by OAuth2 and login flows, and cookies from `Set-Cookie`. Each value is also searched for
   URL-encoded, form-encoded, JSON-escaped, base64 and hex. JSON with `\u` escapes is decoded before
   comparing.
2. **Structure.** The value of a header, JSON field, query or form parameter, or a `key=value` pair
   in text whose name is a credential name (`Authorization`, `Cookie`, `password`, `client_secret`,
   `access_token`, `api_key`...).
3. **Format.** JWTs, PEM private keys, `Bearer`/`Basic`/`Token` followed by the credential, a username and
   password in a URL, and provider tokens (AWS, GitHub, GitLab, Slack, Stripe, OpenAI/Anthropic,
   Google, npm).

Besides masking, the server closes the paths the AI could use to extract a secret indirectly:

- `overrides` and `assertions` sent by the AI can't reference secret variables
  (`{{CLIENT_SECRET}}`, `{{$totp:SEED}}`): secrets only come in through the connector's auth.
- The AI's assertions run against the already-sanitized response. A `matches: "^ab"` on a token
  reflected by the API reveals nothing through pass/fail.
- The body is sanitized in full and only then truncated (4000 characters): a secret straddling the
  cut never leaks halfway.
- With a connector, the URL only accepts paths on the `baseUrl` origin (the Quick Request rule), so the
  AI can't send the inherited credential to another host.

Personal data is another layer, before the sanitizer: fields marked with `x-sensitive` in the
project's schemas come out as `[REDACTED_PII:<type>]` in all execution data (responses, `select`,
assertions, `captures`, node output and logs, webhook events), and format-based detection is
optional. The AI can't remove the mark through `edit_project`. Details in
[personal data and the agent](security-model.md#personal-data-and-the-agent).

Limits: a secret shorter than 4 characters is masked only when it's the whole value (otherwise
every occurrence of "abc" would vanish from responses), and an API that returns the secret transformed
(reversed, encrypted, hashed) isn't recognized. The guarantee covers what VVPost hands to the
agent: an agent that also has a terminal or file access reaches whatever the system user
can reach, and MCP doesn't stop it from *using* a connector's auth within the limits above
([reading a secret and using a secret](security-model.md#reading-a-secret-and-using-a-secret)). The adversarial tests are in
`test/mcp.test.ts`, the editing ones in `test/mcp-edit.test.ts` and `test/project-ops.test.ts`, and the
end-to-end test of the binary in `scripts/e2e-mcp.mjs`.
