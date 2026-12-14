**English** · [Português](tests.pt-BR.md)

# Test scenarios: the scenario × environment matrix

![Scenario matrix per environment](assets/screenshots/en/cenarios.png)

Scenarios are *table-driven* tests for an endpoint: the endpoint defines the request once, and each
scenario only says what changes (body, headers, query, route parameters) and what it expects from
the response. The **Test scenarios** module (`Ctrl+5`) runs the batch in one or
more environments and shows the matrix, with one row per scenario and one column per environment.
The same engine runs scenarios in the CLI (`vvpost run`, [cli.md](cli.md)) and over MCP
(`execute_dry_run`, [mcp.md](mcp.md)).

## Where they live

Scenarios live in the connector file, in `endpoints[].scenarios` (schema
[`connector.json`](../packages/schemas/schemas/connector.json)), and go to Git with it:

```json
{
  "id": "charge_customer",
  "method": "POST",
  "path": "/charges",
  "body": { "amount": 1000, "method": "PIX" },
  "scenarios": [
    {
      "id": "pix_ok",
      "name": "Sucesso com PIX",
      "assertions": [
        { "target": "status", "operator": "equals", "expected": 201 },
        { "target": "body.status", "operator": "equals", "expected": "PENDING" }
      ]
    },
    {
      "id": "valor_invalido",
      "name": "Erro: valor inválido",
      "overrides": { "body": { "amount": -10, "method": "PIX" } },
      "assertions": [
        { "target": "status", "operator": "equals", "expected": 400 },
        { "target": "body.error", "operator": "equals", "expected": "INVALID_AMOUNT" }
      ]
    },
    {
      "id": "sem_auth",
      "name": "Erro: sem auth",
      "overrides": { "headers": null },
      "assertions": [{ "target": "status", "operator": "equals", "expected": 401 }]
    }
  ]
}
```

## Overrides

| Field | Effect |
| --- | --- |
| `body` | Replaces the endpoint's default body. |
| `headers` | Merged with the inherited headers. `null` removes every inherited header and the auth (the "no auth" case); a header with a `null` value removes just that one. |
| `query` | Merged with the endpoint's query; a `null` parameter is removed. |
| `pathParams` | Values for the path's `{name}` placeholders, URL-encoded (`a b` goes as `a%20b`). |
| `rawPathParams` | `pathParams` names that go as-is, unencoded: `"pathParams": { "codigo": "%E0" }, "rawPathParams": ["codigo"]` sends a raw `/pedidos/%E0`, to test a malformed path's 400 (without it, `%` becomes `%25` and the server gets some arbitrary text). |
| `config` | Only on an endpoint with `plugin` (gRPC, Kafka...): merged with `plugin.config`, field by field; `null` removes the field. |

Everything accepts `{{VAR}}` from the environment. The rest of the request (baseUrl, headers, auth,
mTLS) comes from the connector's inheritance, as in Quick Request. An endpoint with `plugin` is
called through the plugin's adapter, and the assertions read its `data` as the body
([plugins.md](plugins.md#protocols-in-quick-request-and-scenarios)).

## Assertions

Each assertion has `target`, `operator` and, except for `exists`, `notExists` and `matchesExample`,
`expected`.

- **`target`**: `status`, `responseTimeMs`, `body`, `body.<path>` (with `[0]` for lists and `.length` for their size) or
  `headers.<name>`.
- **`operator`**: `equals`, `notEquals`, `lessThan`, `lessThanOrEqual`, `greaterThan`,
  `greaterThanOrEqual`, `contains`, `matches` (regular expression), `exists`, `notExists`,
  `matchesSchema` (`expected` is a JSON Schema, with the same validator as the Catalog, or a
  [shared schema](catalog.md#shared-schemas) cited as `{"$ref": "schema:Pedido"}`) and
  `matchesExample`. `matchesExample` only works with `target` `body` and takes no `expected`: the
  body must follow the `schema` of the [example response](mock.md#schema-checked-examples) with the
  same status as the response. If the example declares a `Content-Type`, the response must carry exactly
  one, of the same type (parameters such as `charset` don't count): a duplicate header or another type
  fails. An example without a schema but with a `Content-Type` checks only the header. With no example
  for that status, the assertion fails and says why.
- **`actual`** in the result keeps the response's type (`500`, not `"500"`).

### Per-environment expectations

An assertion with `environments` only applies in those environments; outside them it doesn't even
show up in the result. That way the same scenario expects 401 in one environment and 200 in
another:

```json
"assertions": [
  { "target": "status", "operator": "equals", "expected": 200, "environments": ["env.hml"] },
  { "target": "status", "operator": "equals", "expected": 401, "environments": ["env.prod"] }
]
```

## Chained scenarios

A scenario can depend on others in the same connector and use what they returned:

```json
{
  "id": "consultar",
  "name": "Consulta a cobrança criada",
  "dependsOn": ["charge_customer/pix_ok"],
  "overrides": { "pathParams": { "chargeId": "{{$capture.chargeId}}" } },
  "assertions": [{ "target": "status", "operator": "equals", "expected": 200 }]
}
```

and, in the `pix_ok` scenario, `"capture": { "chargeId": "body.id" }`.

- `dependsOn` lists `<endpoint>/<scenario>`. Dependencies run first, in the same environment, and
  join the batch even if the filter didn't pick them.
- `capture` stores values from the response (`status`, `body`, `body.<path>` or `headers.<name>`)
  under a name. Dependents, direct or indirect, read them with `{{$capture.<name>}}` in any field
  that accepts `{{VAR}}`; the value comes in as text.
- If a dependency fails, the dependent isn't sent and ends with `DEPENDENCY_FAILED`. A cycle, or a
  nonexistent scenario in `dependsOn`, is a batch error.

The app's scenario editor edits all three (below), and the file and the AI over MCP still work.

## Access gate (`requiresAuth`)

The endpoint says whether it requires a credential: `"requiresAuth": true` (without one, the API
answers 401 or 403) or `false` (it's public). Import and `vvpost sync` fill it in from the
operation's `security` in the OpenAPI spec
([import-export.md](import-export.md#importing-openapi-and-swagger)); in a request flow the field
sits at the flow's root, next to `scenarios`. Without the field, nothing changes.

`vvpost run` (and the app's matrix and MCP's `run_scenarios`) checks it on its own:

- **Requires auth:** adds the `$sem-credencial` ("no credential") scenario to the endpoint, which
  calls the endpoint without the connector's auth, without credential headers (`Authorization`,
  `Cookie`, `X-Api-Key`...) and without a body, and passes with 401 or 403. The path's `{name}`
  placeholders use the value from one of the endpoint's scenarios (except those coming from
  `{{$capture...}}`) or `00000000-0000-0000-0000-000000000000`, which passes a text or GUID route
  constraint. For a route with another constraint (`{id:int}`), put the value in a scenario.
- **Public:** the endpoint's scenarios run without a credential, so an endpoint that started
  requiring auth fails them. A credential header written in the scenario itself is still sent.
  With no scenarios, `$sem-credencial` comes in, passing with any status except 401 and 403; for a
  login, where 401 is the right answer for invalid data, write the scenario.

With a scenario filter (`--scenario`, `scenarioIds`), `$sem-credencial` only runs if requested by
name. It isn't stored in the file, and the `endpoint-requires-auth` lint rule (info) points out the
endpoints that don't yet say whether they require auth.

In Quick Request, a public endpoint also goes without a credential, unless the tab asks for the
auth ([quick-request.md](quick-request.md#connectors-in-quick-request-headless-auth-binding)).

## Groups and filters

Scenarios, flows and flow cases take `tags` (the groups, like NUnit categories and xUnit traits).
In CI, `vvpost run` picks or drops tests by them, and the MCP does the same through the `filter`
argument of `execute_dry_run` and `execute_flow`.

```json
{ "id": "pix_ok", "name": "PIX approved", "tags": ["smoke", "payments"], "assertions": [ ... ] }
```

A flow case inherits the flow's tags and adds its own. A tag uses letters, digits and `. _ : -`,
and matching ignores case. In the app, tags are in the scenario editor and in the flow panel of the
Flow Studio (with no node selected), and the Tests screen filters the matrix by tag. Through the
MCP, `edit_project`'s `setTestTags` operation writes the tags without resending the test.

```bash
vvpost run --tag smoke                         # only the tests tagged smoke
vvpost run --tag smoke,contract                # smoke or contract
vvpost run --exclude-tag slow                  # everything but the slow ones
vvpost run --skip orders/cancel --skip flow.checkout#card-declined
vvpost run --filter "tag=smoke & !(tag=slow | id~payment)"
```

`--filter` follows `dotnet test --filter`: `field op value` conditions joined with `&` (and), `|`
(or), `!` (not) and parentheses. The fields are `tag`, `id`, `name`, `kind` (`scenario` or
`flow`), `connector`, `endpoint` and `flow`; the operators are `=` (with `*` for any text), `!=`,
`~` (contains) and `!~`. A bare value is a tag (`--filter smoke` is `tag=smoke`), and a value with
spaces goes in quotes.

**What happens to `dependsOn`.** Picking and dropping are different:

- Picking (`--tag`, `--filter`) doesn't break chains: the dependency of a picked test runs even
  without the tag, before it, as it already does with `--scenario` and `--flow`.
- Dropping (`--exclude-tag`, `--skip`) wins: a dropped test never runs, and neither do the tests
  that depend on it, directly or not, since they would run without what they need. They show up at
  the end of the output as **excluded by the filter**, with the reason (`depende de orders/create:
  tag slow excluída`), go into JUnit as `skipped`, and don't change the exit code.

To never run a test, even as a dependency, use `--exclude-tag` or `--skip`; a `!tag=slow` in
`--filter` only stops picking it. A filter that picks no test is a usage error (exit code 2), so a
mistyped tag in CI doesn't pass silently.

## Execution profiles

A profile gives a name to a way of running the tests: the environments, the selection (connectors,
scenarios, flows, tags and the `--filter` expression), the concurrency and the test data. Profiles live
in `.vvpost/profiles.json`, versioned with the project, so the team, the CI and the agents run "smoke
in staging" the same way:

```json
{
  "$schema": "https://vvpost.dev/schemas/v1/profiles.json",
  "profiles": [
    {
      "id": "smoke-hml",
      "name": "Smoke in staging",
      "environments": ["hml"],
      "select": { "tags": ["smoke"], "excludeTags": ["slow"] },
      "concurrency": 4
    },
    {
      "id": "regressao",
      "name": "Full regression",
      "environments": ["all"],
      "data": "massa/clientes.csv",
      "vars": { "API_VERSION": "v2" }
    }
  ]
}
```

| Field | What it does |
| --- | --- |
| `environments` | Like `--env`; `all` runs in every environment. |
| `select` | `connectors`, `scenarios`, `flows`, `tags`, `excludeTags`, `skip` and `filter`, the same as the `vvpost run` options. Without it: every test. |
| `concurrency`, `data`, `history` | Like `--concurrency`, `--data` (a path inside the project) and `--history`. |
| `vars` | Like `--var`, only for variables that aren't secret: the file goes to Git, so a variable marked `isSecret` in any environment is refused. Secrets keep coming from the vault or `--secrets`. |
| `reports` | `junit`, `json`, `html` and `markdown`, like `--junit`, `--json`, `--html` and `--markdown`, for `vvpost run`. |

- **CLI:** `vvpost run --profile smoke-hml`. Options given on the command line add up with the
  profile: filters (`--tag`, `--skip`...) sum, a `--filter` expression is ANDed with the profile's,
  and `--env`, `--concurrency`, `--data` and the reports (`--junit`, `--json`, `--html`, `--markdown`) replace the profile's. `vvpost list
  --profiles` lists them with how many tests each one picks, and `vvpost validate` checks them.
- **App:** on the Tests screen, the **Profile** selector next to the environments applies the
  profile; changing anything afterwards marks it as **modified**, with **Save** (overwrites the
  profile) and **Save as profile…** (a new one from what's on screen). The last profile chosen is
  remembered on this machine.
- **MCP:** `execute_dry_run` and `execute_flow` take `profile` (the scenarios or the flow run with
  the profile's environments, filter, data and vars; `filter` given in the call is ANDed with it),
  `get_api_catalog` lists the profiles in `profiles`, and `edit_project` writes them with the
  `upsertProfile` and `deleteProfile` operations.

A profile that cites an environment, connector or flow that no longer exists doesn't run (usage
error, exit code 2); a tag that marks no test or a `skip` of a removed test is a warning. The lint
rules `profile-stale-reference` and `profile-selects-nothing` show the same in the editor and in CI.

## Run reports

A run's result becomes a report in four formats, all from the same object and after the Secret
Sanitizer and the PII mask: **HTML** (a single file to read and send to someone), **Markdown** (the
CI job summary and PR comment), **JUnit** and **JSON**. All of them carry the totals per environment,
passed and failed assertions, the duration with p50 and p95, and the failures grouped by reason, with
expected and actual for each assertion; the HTML also has the test × environment matrix and the
slowest tests.

- **CLI:** `vvpost run --html report.html --markdown summary.md`, next to `--junit` and `--json` (a
  profile can set all four in `reports`). `vvpost report report.json --html …` builds the formats
  from a saved JSON. Details in [cli.md](cli.md#reports-and-the-secret-sanitizer).
- **App:** **Export report**, on the result bar of the Tests screen (what the matrix shows, scenarios
  and flows, with the chosen profile) and on a run's detail in History, saves as HTML, PDF (the
  printed HTML), Markdown, JUnit or JSON.
- **MCP:** the batch `execute_dry_run` response stays a summary and gains `assertions` (passed and
  failed) and, with more than one environment, `byEnvironment` (each one's totals). Writing report
  files is left to the CLI.

## Run comparison and regressions

Each test has a key that stays the same across runs, the same one `--skip` and the report use:
`scenario:<connector>/<endpoint>/<scenario>@<environment>` and `flow:<flow>#<case>@<environment>`, with
`#<iteration>` in data-driven runs. History keeps each test's result per run (outcome, duration,
reason and the failure message, through the Secret Sanitizer and the PII mask), with the run's
profile, commit and branch, under the same retention as the runs.

Comparing two runs sorts each test into:

| Section | When |
| --- | --- |
| **Regressions** | passed in the baseline and fails now (failure, error or flow skipped by a dependency) |
| **Fixed** | failed in the baseline and passes now |
| **Still failing** | failed in both |
| **New** and **Removed** | only now or only in the baseline (excluded by the filter isn't removed) |
| **Slower** | passed in both and took more than 1.5× and 200 ms longer than in the baseline |
| **Flaky** | flipped between passing and failing 3 or more times in the last 10 matching runs (History only) |

The default baseline is the latest finished **matching** run: the same profile or, without one, the
same selection (the same connector scenario batch in the same environments, the same flow and case in
the same environment, or the same `vvpost run` command). A profile changes the "slower" thresholds
with `compare: { "slowerRatio": 2, "slowerMinMs": 500 }`. Comparing doesn't need the database: the
engine compares two reports, and CI compares with the previous job's JSON without SQLite.

- **CLI:** `vvpost run --baseline previous.json` (the previous job's artifact) or `--baseline last`
  (the latest matching run in History, recorded with `--history`) puts the comparison in the terminal,
  the JSON (`comparison`), the HTML (the section and a "regressed" mark in the matrix) and the
  Markdown. `--fail-on-regression` exits with 1 only if something got worse (a regression or a new
  test that fails): a legacy suite with known failures stays green until something that passed
  breaks. `vvpost report compare before.json after.json` compares two reports without running anything
  ([cli.md](cli.md#comparing-with-the-previous-run)).
- **App:** in History, the **Compare with…** tab of a scenario, flow or CLI run shows the sections
  above against the previous matching run (or another one you pick) and, for a scenario regression,
  both response bodies side by side; **Export report** from History already includes the comparison.
  The **Profile** filter shows only one profile's runs. On the Tests screen, a scenario's or flow's
  detail has the **timeline** of the last 20 runs in each environment, and the matrix cell gets
  "regressed" or "flaky". Running the whole screen with a chosen (unchanged) profile records the
  profile on the run; a single scenario doesn't count as the profile.
- **MCP:** `baseline: "last"` on `execute_dry_run` (the connector's scenarios) and on `execute_flow`
  returns `comparison` with `regressions` (the key and the reason) and `fixed`, so the agent knows
  whether its change broke something.

## Data-driven runs

A data file makes the whole batch run once per row, in each selected environment. It accepts CSV
with a header (comma, semicolon or tab, RFC 4180 quoting) or JSON with a list of objects, up to
5,000 rows.

```csv
valor,status
150,200
-5,400
```

- Each column becomes an iteration variable: `{{valor}}` and `{{$data.valor}}`, on top of the
  environment's variables (a `BASE_URL` column changes the URL just for that row).
  `{{$iteration}}` is the row number, starting at 1.
- An assertion's `expected` reads the row too: `"expected": "{{status}}"` on its own becomes the
  value with its JSON type (`400` is a number, `true` is a boolean); inside a text, it comes in as
  text.
- `dependsOn` and `capture` stay inside the iteration: the dependency runs on the same row, and what
  it captured doesn't carry over to the next row.
- In the app, **Data file…**, next to the environments, picks the file. The
  matrix cell shows how many iterations passed (`2/3`), and the detail has iteration buttons (`#1`,
  `#2`…) to see each one. The **x** goes back to running without the file. **Run on runner** is disabled with a data file.
- In the CLI, `vvpost run --data casos.csv` (or `.json`). Text and JUnit mark the iteration (`#2`),
  and JSON carries `iteration` on each result and `data` on the batch
  ([cli.md](cli.md#run-options)).

### A scenario with its own data set

A scenario with `data` runs once per row of its own data set, with the expectation per row, instead
of one scenario per case. `data` is a list of objects or the path of a CSV or JSON file in the
project:

```json
{
  "id": "cep",
  "name": "CEP por linha",
  "data": "massa/ceps.csv",
  "overrides": { "body": { "entrega": { "cep": "{{cep}}" } } },
  "assertions": [{ "target": "status", "operator": "equals", "expected": "{{esperado}}" }]
}
```

The columns go into `{{column}}` and `{{$data.column}}`, and `{{$row}}` is the row number. Each row
is a result with `row` (text and JUnit show `cep[3]`). A scenario with data can't be a `dependsOn` of
another, and a file that doesn't exist makes the scenario a `CONFIG_ERROR` without sending anything.
Through MCP, `execute_dry_run` returns one line per scenario in `tables` (`rows`, `passed`) and only
the rows that diverge, and `generate_data` builds the data set of a field from the catalog schema.

## Flows in the matrix

A multi-node flow ([flows.md](flows.md)) is also a test: it runs in full, and what it checks are the
`condition` nodes with `failWhenFalse` (assertions) and the requests' `poll`, which fails with
`POLL_TIMEOUT` when the condition doesn't hold in time. Something like "request the discount and
track the status until it leaves In progress" is a flow, not a scenario.

In the module's endpoint list, the regular flows that use the connector (one of its request nodes
or `extends`) come along, with a **FLOW** badge in place of the method. A flow that uses
three connectors appears under all three; base flows and request flows aren't included, because
they already are the connector and the endpoints. In the matrix, flows sit in the **Flows**
group, one row per flow and one column per environment, with what each one checks in the assertions
column:

- **Run** executes the selected scenarios and flows (`Rodar 2 cenários e 2 fluxos`, "Run 2
  scenarios and 2 flows"). Each flow runs once per environment on the same engine as
  Flow Studio and `vvpost run --flow`, with up to **Parallel flows** at the same time
  (default 4, from 1 to 16, remembered on the machine; in the CLI, `--concurrency`). A flow with a webhook
  node runs alone at the end. **Cancel** stops them all. The data file doesn't change flows, as in the CLI. **Rodar no
  runner** takes the scenarios and flows on screen (`--connector` and `--flow` on the runner), and
  the report fills in the cells for both.
- A flow with cases ([flows.md](flows.md#flow-cases)) has one row per case (`Desconto ·
  Sem saldo`), with the case's assertions and expected error in the assertions column; the inspector shows
  the case's variables and, after a run, the node with the expected error as **expected** and what the case
  checked that didn't hold.
- The cell says **passed** (with the duration), **failed** (the node's name, an assertion, exhausted polling or an HTTP error status) or the error type (`rede`, network;
  `config`), with the same colors as scenarios.
- Clicking the flow or a cell shows in the inspector the file, what it checks, the result in each
  environment and, for the chosen run, the failed node highlighted and every node with its status,
  request, HTTP status and polling attempts. **Open in Flow Studio** opens the
  flow on the canvas.
- **Failures only** keeps the flows that didn't pass in some environment.

## Live hints

The cause of a known error (balance, registration, a limit in another system) lives in a section of
the documentation, and the endpoint or the flow points to it with `hints`. When a result matches,
the hint shows up live in the cell detail, on the flow node (Tests and Flow Studio), in `vvpost run`
and over MCP, with a preview of the section and **Open in docs**, which opens the page at the anchor.

```json
"hints": [
  { "doc": "docs/descontos.md#erros-da-concessao" },
  { "doc": "docs/descontos.md#saldo", "title": "Saldo da campanha", "when": { "status": 422, "code": "HTTP_STATUS" } }
]
```

- `doc`: the page (relative to the workspace) and, after the `#`, the section anchor (`{#id}` in the
  heading, or its slug). Without an anchor, the whole page counts.
- **Without `when`, in a section with a table**, the hint shows up on an error (4xx/5xx status or an
  error code) when a table row has a cell equal to the status, the error code or a value of the
  response body (up to 4 levels deep, case-insensitive; backticks and bold in the cell don't get in
  the way). The table has no fixed format: the columns are whatever the page already uses. The row
  with the most matching cells wins; the title is the row and the preview is the header with it.

  ```markdown
  ## Erros da concessão {#erros-da-concessao}

  | Status | Código | Causa | O que fazer |
  | --- | --- | --- | --- |
  | 422 | `SALDO_INSUFICIENTE` | Campanha sem saldo | Ponha saldo no cotawebs |
  | 409 | ORCAMENTO_DUPLICADO | Orçamento já usado | Gere outro código |
  ```

- **On a success** (HTTP 200), only a hint bound to a field with `field` shows up: the doc speaks about
  the result you chose, not about every value the response carries.
- `field` pins the body field whose value the table looks up (`body.statusCode`,
  `body.retorno.messageCode`), on success or error. One hint per field shows each with its own row, and
  the title starts with the field (`statusCode: 8 · Sem saldo`). This is the case of an API that returns
  200 with an internal status in the body.
- `row` pins the row by the text of one cell, for when the error cites nothing in the table.
- A cell cites the value when it equals it or starts with it and a separator (`8 - Sem saldo`,
  `422 Unprocessable`).
- In a flow, the run detail shows a single hint, the result's: the one from the last node that finished
  with a hint (the final polling status, for example), under **<node> result in the docs**. The cell's
  hover mentions that same hint.
- **With `when`**, it decides: `status` (one or a list), `code` (the error code, such as `TIMEOUT`
  or `HTTP_STATUS`) and `assertions` (the same as scenarios', over the response), all together. The
  preview is the matching table row or, without one, the section (cut).
- In a flow, `flow.hints` applies to the request nodes and `when.node` picks the node by name. The
  endpoint's hints also apply on the node that calls the endpoint.
- `title` replaces the title (default: the table row, or the section heading).
- The `hint-doc-missing` lint ([lint.md](lint.md)) flags a hint whose page or anchor doesn't exist.

## In the app

- **Run N scenarios** executes the selected scenarios in every selected
  environment, 4 requests at a time, through the same dispatcher and the same auth as Quick
  Request (the cached token is shared). `Ctrl+Enter` runs and `Esc` cancels. Each row has a checkbox
  to add or remove it from the batch, each endpoint checks its own, and the header's checks or
  unchecks all of them. **Run on runner** sends the whole batch, so it's disabled when any
  scenario or flow is unchecked.
- Clicking a scenario shows in the inspector what it sends and checks, even before running: the
  endpoint, the overrides, the assertions and the result in each environment, which opens the
  cell's detail. From there you can **Run this scenario**, **Edit scenario**
  (Edit scenario) and **Open endpoint**.
- Each cell opens the detail. The first failed assertion is highlighted, with expected and actual
  side by side; the others are under **View all N assertions**. The
  detail has **Open endpoint** (in the Catalog), **Open in Quick Request**, **Inspect response** and **Edit scenario**.
- The failure type changes the cell's look and shows in the detail: **assertion failure** (solid
  red, with how many failed), **transport failure** (network, timeout, TLS: dashed red, `rede`),
  **configuration error** (secret with no value, connector, auth, dependency: yellow, `config`) and
  **policy block** (blue, `política`). History uses the same colors.
- Right-clicking a cell lets you run just that cell again, copy the failed assertions, or open the
  scenario in Quick Request (`Ctrl+Shift+Enter`) with the assembled URL, headers and body of the
  scenario, in the same connector and environment.
- **Edit scenarios**, the pencil on each row and the **+** on each endpoint open
  the editor for overrides (body, headers with "remove inherited", no inherited headers, query and
  route parameters), chaining and assertions, which writes the connector file. In **Chaining**
  (Chaining), **Depends on** lists the connector's other scenarios and **Capture**
  (Capture) stores response values under a name (the source is checked before saving); changing a
  scenario's id updates the `dependsOn` of whatever depended on it. Below each assertion, the
  workspace's environments: none checked means all, and checking some writes `environments`. In
  Quick Request, the request menu has **Generate test scenario from request**: whatever differs from the endpoint becomes an override.
- Right-clicking an endpoint or scenario also generates the documentation for that level
  ([catalog.md](catalog.md#rich-documentation)).
- Each batch goes to **History** (`Ctrl+9`) with each scenario's requests, at the
  configured level ([quick-request.md](quick-request.md#history)).
- With the Enterprise module and a configured Control Plane, **Run on runner** sends the workspace
  without secrets to an organization runner, with the scenarios and flows on screen, shows the
  output live and fills in the same matrix ([cli.md](cli.md#remote-execution)). Before sending, a
  confirmation shows the destination (the Control Plane and the project), the folder with its file
  count and size, the environments with the names of the secrets the runner will resolve, the
  connectors and the scope. Local vault values aren't shown and never leave the machine, and
  cancelling sends nothing.
