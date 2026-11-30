**English** · [Português](tests.pt-BR.md)

# Test scenarios: the scenario × environment matrix

![Scenario matrix per environment](assets/screenshots/cenarios.png)

Scenarios are *table-driven* tests for an endpoint: the endpoint defines the request once, and each
scenario only says what changes (body, headers, query, route parameters) and what it expects from
the response. The **Cenários de teste** (Test scenarios) module (`Ctrl+5`) runs the batch in one or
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

- **`target`**: `status`, `responseTimeMs`, `body`, `body.<path>` (with `[0]` for lists) or
  `headers.<name>`.
- **`operator`**: `equals`, `notEquals`, `lessThan`, `lessThanOrEqual`, `greaterThan`,
  `greaterThanOrEqual`, `contains`, `matches` (regular expression), `exists`, `notExists`,
  `matchesSchema` (`expected` is a JSON Schema, with the same validator as the Catalog) and
  `matchesExample`. `matchesExample` only works with `target` `body` and takes no `expected`: the
  body must follow the `schema` of the [example response](mock.md#schema-checked-examples) with the
  same status as the response. With no example with a schema for that status, the assertion fails
  and says why.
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
- In the app, **Arquivo de dados…** (Data file…), next to the environments, picks the file. The
  matrix cell shows how many iterations passed (`2/3`), and the detail has iteration buttons (`#1`,
  `#2`…) to see each one. The **x** goes back to running without the file. **Rodar no runner** (Run
  on the runner) is disabled with a data file.
- In the CLI, `vvpost run --data casos.csv` (or `.json`). Text and JUnit mark the iteration (`#2`),
  and JSON carries `iteration` on each result and `data` on the batch
  ([cli.md](cli.md#run-options)).

## Flows in the matrix

A multi-node flow ([flows.md](flows.md)) is also a test: it runs in full, and what it checks are the
`condition` nodes with `failWhenFalse` (assertions) and the requests' `poll`, which fails with
`POLL_TIMEOUT` when the condition doesn't hold in time. Something like "request the discount and
track the status until it leaves In progress" is a flow, not a scenario.

In the module's endpoint list, the regular flows that use the connector (one of its request nodes
or `extends`) come along, with a **FLUXO** (FLOW) badge in place of the method. A flow that uses
three connectors appears under all three; base flows and request flows aren't included, because
they already are the connector and the endpoints. In the matrix, flows sit in the **Fluxos** (Flows)
group, one row per flow and one column per environment, with what each one checks in the assertions
column:

- **Rodar** (Run) executes the selected scenarios and flows (`Rodar 2 cenários e 2 fluxos`, "Run 2
  scenarios and 2 flows"). Each flow runs once per environment on the same engine as
  Flow Studio and `vvpost run --flow`, with up to **Fluxos em paralelo** (Flows in parallel) at the same time
  (default 4, from 1 to 16, remembered on the machine; in the CLI, `--concurrency`). A flow with a webhook
  node runs alone at the end. **Cancelar** (Cancel) stops them all. The data file doesn't change flows, as in the CLI. **Rodar no
  runner** takes the scenarios and flows on screen (`--connector` and `--flow` on the runner), and
  the report fills in the cells for both.
- A flow with cases ([flows.md](flows.md#flow-cases)) has one row per case (`Desconto ·
  Sem saldo`), with the case's assertions and expected error in the assertions column; the inspector shows
  the case's variables and, after a run, the node with the expected error as **esperado** (expected) and what the case
  checked that didn't hold.
- The cell says **passou** (passed, with the duration), **falhou** (failed: the node's name, an
  assertion, exhausted polling or an HTTP error status) or the error type (`rede`, network;
  `config`), with the same colors as scenarios.
- Clicking the flow or a cell shows in the inspector the file, what it checks, the result in each
  environment and, for the chosen run, the failed node highlighted and every node with its status,
  request, HTTP status and polling attempts. **Abrir no Flow Studio** (Open in Flow Studio) opens the
  flow on the canvas.
- **Só falhas** (Failures only) keeps the flows that didn't pass in some environment.

## Live hints

The cause of a known error (balance, registration, a limit in another system) lives in a section of
the documentation, and the endpoint or the flow points to it with `hints`. When a result matches,
the hint shows up live in the cell detail, on the flow node (Tests and Flow Studio), in `vvpost run`
and over MCP, with a preview of the section and **Abrir na doc**, which opens the page at the anchor.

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

- **On a success** (HTTP 200), a row counts when its column names the body field or the status:
  a `statusCode` or `Status` header for `body.statusCode`, `Status` for the HTTP status. A loose value
  that only happens to appear in a cell doesn't become a hint.
- `field` pins the body field whose value the table looks up (`body.statusCode`,
  `body.retorno.messageCode`), on success or error. One hint per field shows each with its own row, and
  the title starts with the field (`statusCode: 8 · Sem saldo`). This is the case of an API that returns
  200 with an internal status in the body.
- `row` pins the row by the text of one cell, for when the error cites nothing in the table.
- A cell cites the value when it equals it or starts with it and a separator (`8 - Sem saldo`,
  `422 Unprocessable`).
- The flow and scenario inspectors list the configured hints, with **Abrir na doc**, before and after a
  run; the one that matched in the picked run is marked. The cell's hover mentions the hint.
- **With `when`**, it decides: `status` (one or a list), `code` (the error code, such as `TIMEOUT`
  or `HTTP_STATUS`) and `assertions` (the same as scenarios', over the response), all together. The
  preview is the matching table row or, without one, the section (cut).
- In a flow, `flow.hints` applies to the request nodes and `when.node` picks the node by name. The
  endpoint's hints also apply on the node that calls the endpoint.
- `title` replaces the title (default: the table row, or the section heading).
- The `hint-doc-missing` lint ([lint.md](lint.md)) flags a hint whose page or anchor doesn't exist.

## In the app

- **Rodar N cenários** (Run N scenarios) executes the selected scenarios in every selected
  environment, 4 requests at a time, through the same dispatcher and the same auth as Quick
  Request (the cached token is shared). `Ctrl+Enter` runs and `Esc` cancels. Each row has a checkbox
  to add or remove it from the batch, each endpoint checks its own, and the header's checks or
  unchecks all of them. **Rodar no runner** sends the whole batch, so it's disabled when any
  scenario or flow is unchecked.
- Clicking a scenario shows in the inspector what it sends and checks, even before running: the
  endpoint, the overrides, the assertions and the result in each environment, which opens the
  cell's detail. From there you can **Rodar este cenário** (Run this scenario), **Editar cenário**
  (Edit scenario) and **Abrir endpoint** (Open endpoint).
- Each cell opens the detail. The first failed assertion is highlighted, with expected and actual
  side by side; the others are under **Ver todas as N asserções** (See all N assertions). The
  detail has **Abrir endpoint** (in the Catalog), **Abrir no Quick Request**, **Inspecionar
  resposta** (Inspect response) and **Editar cenário**.
- The failure type changes the cell's look and shows in the detail: **assertion failure** (solid
  red, with how many failed), **transport failure** (network, timeout, TLS: dashed red, `rede`),
  **configuration error** (secret with no value, connector, auth, dependency: yellow, `config`) and
  **policy block** (blue, `política`). History uses the same colors.
- Right-clicking a cell lets you run just that cell again, copy the failed assertions, or open the
  scenario in Quick Request (`Ctrl+Shift+Enter`) with the assembled URL, headers and body of the
  scenario, in the same connector and environment.
- **Editar cenários** (Edit scenarios), the pencil on each row and the **+** on each endpoint open
  the editor for overrides (body, headers with "remove inherited", no inherited headers, query and
  route parameters), chaining and assertions, which writes the connector file. In **Encadeamento**
  (Chaining), **Depende de** (Depends on) lists the connector's other scenarios and **Captura**
  (Capture) stores response values under a name (the source is checked before saving); changing a
  scenario's id updates the `dependsOn` of whatever depended on it. Below each assertion, the
  workspace's environments: none checked means all, and checking some writes `environments`. In
  Quick Request, the request menu has **Gerar cenário de teste a partir da request** (Generate a
  test scenario from the request): whatever differs from the endpoint becomes an override.
- Right-clicking an endpoint or scenario also generates the documentation for that level
  ([catalog.md](catalog.md#rich-documentation)).
- Each batch goes to **Histórico** (History, `Ctrl+9`) with each scenario's requests, at the
  configured level ([quick-request.md](quick-request.md#history)).
- With the Enterprise module and a configured Control Plane, **Rodar no runner** sends the workspace
  without secrets to an organization runner, with the scenarios and flows on screen, shows the
  output live and fills in the same matrix ([cli.md](cli.md#remote-execution)). Before sending, a
  confirmation shows the destination (the Control Plane and the project), the folder with its file
  count and size, the environments with the names of the secrets the runner will resolve, the
  connectors and the scope. Local vault values aren't shown and never leave the machine, and
  cancelling sends nothing.
