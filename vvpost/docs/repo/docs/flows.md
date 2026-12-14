**English** · [Português](flows.pt-BR.md)

# Flow Studio: canvas, Context Engine and the Python node

Flow Studio orchestrates requests as a graph. Each node's output lives in `$nodes.<Name>`, and the
following nodes reference it with `{{ $nodes.Name.data.field }}`, with no assignment scripts. The
canvas (React Flow) only loads when the **Flow Studio** tab opens; the engine and the Python
executor are another main-process chunk, loaded on the first run.

![Flow Studio with the checkout flow run and the node inspector](assets/screenshots/en/flow-studio.png)

## The flow file

Each flow is a `*.flow.obk` in any folder of the workspace (the app creates them in
`flows/`), validated by the [`flow.json`](../packages/schemas/schemas/flow.json) schema. The canvas
saves node positions; they don't affect execution.

```json
{
  "$schema": "https://vvpost.dev/schemas/v1/flow.json",
  "id": "flow.checkout",
  "name": "Checkout",
  "nodes": [
    { "id": "login", "name": "Login", "type": "request",
      "request": { "method": "POST", "url": "{{BASE_URL}}/auth/login", "body": { "user": "{{USER}}" } } },
    { "id": "cart", "name": "Cart", "type": "request",
      "request": { "method": "GET", "url": "{{BASE_URL}}/carts/{{ $nodes.Login.data.cartId }}",
                   "headers": { "Authorization": "Bearer {{ $nodes.Login.data.token }}" } } },
    { "id": "total", "name": "Total", "type": "python",
      "python": { "code": "output = {'amount': sum(i['price'] for i in nodes['Cart']['data']['items'])}" } },
    { "id": "has_total", "name": "HasTotal", "type": "condition",
      "condition": { "target": "$nodes.Total.data.amount", "operator": "greaterThan", "expected": 0 } },
    { "id": "charge", "name": "Charge", "type": "request",
      "request": { "connector": "connector.billing.v2", "endpoint": "charge_customer",
                   "body": { "amount": "{{ $nodes.Total.data.amount }}", "method": "PIX" } } }
  ],
  "edges": [
    { "from": "login", "to": "cart" },
    { "from": "cart", "to": "total" },
    { "from": "total", "to": "has_total" },
    { "from": "has_total", "to": "charge", "branch": "true" }
  ]
}
```

The node's name is what goes in `$nodes`: letters, digits and `_`, unique within the flow. Renaming
a node in the inspector updates the references to it in the other nodes.

## How a flow runs

- **Topological order.** A node starts when every node connected before it has finished. Nodes with
  no dependency between them run in parallel (up to 6 at a time). Cycles are rejected.
- **Immutable `$nodes`.** A node's output is frozen when it finishes, and each node only sees the
  nodes before it in the graph: the result doesn't depend on which parallel branch finished first.
  Referencing a node that isn't upstream, or a field that doesn't exist in the output, is a node
  error (`EXPRESSION_ERROR`), instead of carrying on with an empty value.
- **Condition.** The `condition` node uses the same operators as the scenarios' assertions
  (`equals`, `greaterThan`, `exists`, `matchesSchema`...) on a path in `$nodes`. Edges leaving
  through the "yes" handle (`branch: "true"`) are followed when the condition holds; those from the
  "no" handle, when it doesn't. The branch not taken is skipped, and a node that joins two branches
  runs with whichever one was followed.
- **Assertion.** A condition with `failWhenFalse: true` doesn't pick a branch: when it doesn't
  hold, the node fails with `ASSERTION_FAILED` (with the received value in `actual`), the flow ends
  as failed in the app and the CLI (`vvpost run` exits with 1), and the nodes after it only run when
  it holds. Its edges don't need `branch` (or use `"true"`; `"false"` is rejected).
- **Errors.** A node with an error skips the nodes that depend on it; independent branches keep
  going. A 4xx/5xx response is an error, unless the node sets `ignoreHttpErrors` (then a condition
  decides). A step that expects an error (completing twice → 409) sets `expectStatus` (`409` or
  `[403, 409]`): the node passes with that status, the response goes to `$nodes`, and any other,
  even 2xx, fails with `UNEXPECTED_STATUS`.
- **Cancel** stops the requests and scripts in progress and doesn't start the remaining nodes.

## Flow inheritance

Connector, endpoint and request are the same kind of file: a flow that can inherit from another
with `extends`. A **base flow** plays the connector's role: it keeps in `defaults` what applies to
every request of whoever inherits from it (base URL, `basePath`, headers, mTLS, scripts and auth
that isn't a separate request) and, when the API has its own login, the login node. A **request
flow** inherits from the base and has a single request node, with the scenarios and examples: it's
the endpoint.

The app's explorer shows this inheritance as a tree: each base with the bases that inherit from it
(expanded at first) and its requests, with the scenarios. A request opens in the Simple view, like
any one-node flow; the base opens in the connector editor. Files that become connectors and
endpoints aren't repeated in the Flows section, which keeps the multi-step flows.

The connector editor also edits a base: on save, the base and its request flows are rewritten, and
no `.connector.obk` is created. A base's id is changed through the flow. In a workspace with
no `.connector.obk` files, a new connector (New → Base flow) is created as a base flow. In
Flow Studio, with no node selected, the **Base** panel edits the flow's `extends`, base URL,
`basePath` and headers, and the `oauth2` node has the same form as a connector's OAuth2 auth.

```json
{
  "$schema": "https://vvpost.dev/schemas/v1/flow.json",
  "id": "billing",
  "name": "Billing",
  "version": "2.0.0",
  "extends": "corp.base",
  "defaults": {
    "basePath": "/billing/v2",
    "headers": { "Authorization": "Bearer {{ $nodes.Login.data.token }}" }
  },
  "nodes": [
    { "id": "login", "name": "Login", "type": "request",
      "cache": { "expiresIn": "data.expires_in" },
      "request": { "method": "POST", "url": "/auth/login",
                   "body": { "user": "{{API_USER}}", "password": "{{API_PASSWORD}}" } } }
  ]
}
```

```json
{
  "$schema": "https://vvpost.dev/schemas/v1/flow.json",
  "id": "billing.charge_customer",
  "name": "Efetuar cobrança",
  "extends": "billing",
  "nodes": [
    { "id": "request", "name": "Request", "type": "request",
      "request": { "method": "POST", "url": "/charges", "body": { "amount": 1000 },
                   "bodySchema": { "type": "object", "required": ["amount"] } } }
  ],
  "scenarios": [
    { "id": "ok", "name": "Sucesso",
      "assertions": [{ "target": "status", "operator": "equals", "expected": 201 }] }
  ]
}
```

- **Inheritance.** The rules are the connectors'
  ([architecture.md](architecture.md#inheritance-precedence-and-conflicts)): the most specific
  `baseUrl` wins, `basePath` accumulates, headers merge by name, `tls` and `auth` come whole and all
  scripts run, from root to child. A flow can inherit from a connector (`*.connector.obk`)
  and a connector from a base flow: it's a single chain.
- **Login as a node.** A request node with `cache` in a base is the login: it runs once, its output
  stays in memory only (never on disk or in history) and the `defaults` header that reads
  `$nodes.Login` carries the token on every request. The headless auth rules apply: one request at a
  time for the same environment, renewal before expiry (`expiresIn`, the output path with the
  validity in seconds, or `ttlSeconds`) and, on a 401, the token leaves the cache and the request is
  retried once. The login's relative url goes after the base's base URL and `basePath`;
  `"basePath": false` on the node puts it right after the base URL.
- **OAuth2 as a node.** An `oauth2` node in the base (client credentials, password or authorization
  code with PKCE, with the fields of a connector's `oauth2` auth) requests the token, and the
  `access_token` goes in `Authorization` on every request of whoever inherits, with renewal through
  the `refresh_token`. It follows the same rules as login: memory only, one request at a time and a
  401 retried once.

  ```json
  { "id": "oauth2", "name": "OAuth2", "type": "oauth2",
    "oauth2": { "type": "oauth2", "grantType": "client_credentials", "tokenUrl": "/oauth/token",
                "clientId": "{{CLIENT_ID}}", "clientSecret": "{{CLIENT_SECRET}}" } }
  ```
- **Auth that isn't a request.** Digest, NTLM, AWS SigV4 and OAuth 1.0a sign or negotiate the call
  itself, so they go in `defaults.auth`, as in a connector. Bearer, API key and Basic fit there too.
- **Running the base.** Running a base flow (in Flow Studio, MCP's `execute_flow` or the CLI) tests
  its auth. The login or OAuth2 actually runs, with a new token, which lands in the same cache as
  the requests. The result shows where the token came from and until when it's valid, never the
  token. A base with no auth that requests a token shows up as skipped. Over MCP, a base with auth
  written by the AI only runs after the user's review, and the environment follows `--allow-env`.
- **Inheriting flows with more nodes.** A flow with `extends` and several nodes sends each request
  without a `connector` through the base, with inheritance applied.
- **One auth for several APIs.** When two APIs on different origins use the same login, the auth
  becomes a base of its own, with no `baseUrl` and the login at an absolute url
  (`{{AUTH_URL}}/oauth/token`). Each API is a base that inherits from it and defines its own
  `baseUrl`, and the requests inherit from the API. The token is requested once and serves both,
  and the header only goes to each API's origin. Since the auth has no origin of its own, the APIs
  don't get the origin-change warning. MCP builds this design with `upsertFlow` and shows it in
  `get_api_catalog` as a tree: the auth, with the two APIs as its children.
- **Ids.** A base uses the connector id format (lowercase, digits and `. _ -`). The id of a request
  flow that starts with the base's (`billing.charge_customer`) gives the endpoint id
  (`charge_customer`), which is what the CLI, MCP and chained scenarios use.

Base flow limits: the base has only one auth node (the login or `oauth2`), and a header can only
read the login's output. Base flows and flow endpoints appear in the Catalog, Scenarios, MCP and the
CLI as the connectors and endpoints they are. Editing through the Catalog, MCP's connector
operations or an import writes to the flows: the base only changes when its configuration changes, a
new endpoint gets its own file next to the base, and a deleted endpoint takes its file with it.
Renaming a base or moving it to another file is done through the flow (`upsertFlow`). Endpoint
order lives in each request flow's `order`; without `order`, the endpoint comes after, by file name.
A base's written documentation sits alongside it, in `<name>.flow.vvpost.md`, like a connector's
`.connector.vvpost.md`. Anything outside these rules shows up as a workspace warning, with the file
and the reason, and the rest stays usable.

### Converting connectors into flows

Connectors in `.connector.obk` (with the endpoints inside) keep working. To bring them into
the flow model, `vvpost migrate` (or MCP's `migrateConnector` op) replaces each connector with a
base in `flows/<id>/<id>.flow.obk` and one request flow per endpoint next to it, one per
file. `extends`, defaults, auth (the login with cache or the `oauth2` node), scenarios and
documentation come along, and the resolved inheritance stays the same: the CLI, MCP and chained
scenarios keep using the same ids. Children that inherit from the connector now inherit from the
base.

An import (OpenAPI, Postman, VVPost bundle and the other formats) follows the workspace's format: in
a workspace with `.connector.obk` files, it writes connectors; in the others, including an
empty workspace, it writes flows. Reimporting a spec works the same in both formats.

In the app, the explorer warns when the project has `.connector.obk` files and offers
**Convert to flows** (also in the palette, "Convert connectors to flows…"). The conversion first shows which connectors change and which stay as they are, and only
writes after confirmation, all at once. "Not now" hides the warning for that folder.

`--dry-run` shows the files that would be created, changed and deleted without writing anything.
Connectors in a project's Shared area (they're converted at the root) and those using something a
flow can't represent (a plugin endpoint, for example) stay as they are, with the reason. Running it
again changes nothing.

## Each node's output in `$nodes`

| Node | Format |
| --- | --- |
| `request` | `{ data, status, headers, durationMs }`: `data` is the body as JSON (or the text); headers lowercased |
| `condition` | `{ data: { result, message, actual } }`; `actual` keeps the value's type (`500`, not `"500"`) |
| `wait` | `{ data: { waitedMs } }` |
| `python` | `{ data }`: the value assigned to `output` |
| `plugin` (node type) | `{ data }`: the value the plugin returns |
| `plugin` (adapter) | `{ data, status, headers, durationMs }`, like a request |

## Request node

Goes through the same dispatcher and the same headless auth as Quick Request: with `connector`, the
baseUrl, inherited headers, auth (with the cached token shared with Quick Request and scenarios)
and mTLS apply. With `connector` + `endpoint`, the endpoint is the base and the node's fields work
like a scenario's overrides (`headers`, `query`, `pathParams`, `rawPathParams`, `body`; a `null`
header removes the inherited one). Without an endpoint, `method` and `url` describe the request.
Each flow run goes into history with the nodes' requests
([quick-request.md](quick-request.md#history)).

References in text (`url`, headers, query, text body) come in as text; in query and route
parameters, URL-encoded. In a JSON body, a value that is only the reference,
`"{{ $nodes.Total.data.amount }}"`, becomes the referenced value with its type (number, object,
list). Data from a response is never interpolated again: if an API returns the text
`{{API_TOKEN}}`, it goes on literally to the next node and doesn't become the environment's secret.

The request shown in the inspector (and returned by MCP's `execute_flow`) carries the full URL: with
a connector, the baseUrl and basePath come before the path.

The connector's and endpoint's pre and post scripts
([quick-request.md](quick-request.md#pre-and-post-scripts)) run around the node, with the variables
the scripts define applying to the flow's following nodes; a failed `vv.test` fails the node with
`ASSERTION_FAILED`, and the tests stay in the node's result. `"scripts": false` on the node turns
that off. For scripts specific to this flow, use `javascript.request-script` nodes before and after
the request node and `"fromScript": "<pre node>"` on it: the request goes out as the script left it
(method, URL, headers, query and body).

`"requestScripts": { "pre": "...", "post": "..." }` on the node are the request's own scripts, like
those in a Quick Request tab: they run after the connector's and the endpoint's (and also with
`"scripts": false`). On the canvas, the node inspector edits them under **Node scripts**. A flow ending in a request node also opens in the Simple view, in Quick Request
([quick-request.md](quick-request.md#request-and-flow-the-same-document)).

![The same PIX charge flow in the Canvas view](assets/screenshots/en/requisicao-canvas.png)

### Polling: repeat until a condition holds

For asynchronous processing (a job, a queue, a status that changes later), `poll` repeats the
request until the condition holds. The condition reads each attempt's response by the node's own
name:

```json
{ "id": "status", "name": "Status", "type": "request",
  "request": { "connector": "billing.v2", "endpoint": "get_job",
               "pathParams": { "id": "{{ $nodes.Create.data.jobId }}" },
               "poll": { "until": { "target": "$nodes.Status.data.state", "operator": "equals", "expected": "DONE" },
                         "intervalMs": 2000, "timeoutMs": 60000 } } }
```

- `intervalMs` (default 1000) is the wait between attempts and `timeoutMs` (default 30000) the total
  time. `maxAttempts` caps the attempts (default: as many as fit in the time).
- 4xx/5xx responses during polling don't stop the node (a 503 while the job starts up, for
  example); the response that ends the polling follows the `ignoreHttpErrors` rule.
- If the condition doesn't hold in time, the node fails with `POLL_TIMEOUT` and the last response
  stays in the output. The node's result carries `attempts`, the number of attempts.

A flow like this (request, polling and assertion) also runs in the test area: it appears in the
connector's list, marked as a flow, and runs in the per-environment matrix
([tests.md](tests.md#flows-in-the-matrix)).

## Flow cases

Several tests that follow the same path and only change the inputs and what they check (discount
approved, insufficient balance, invalid CPF...) are one flow with `cases`, not one flow per test. The flow
runs in full once per case:

```json
"cases": [
  { "id": "aprovado", "name": "Aprovado", "vars": { "cpf": "123", "valor": 10 },
    "assertions": [{ "target": "$nodes.Solicitar.data.status", "operator": "equals", "expected": "APROVADO" }] },
  { "id": "sem-saldo", "name": "Sem saldo", "vars": { "cpf": "000", "valor": 10 },
    "expectError": { "node": "Solicitar", "code": "HTTP_STATUS" },
    "assertions": [{ "target": "$nodes.Solicitar.status", "operator": "equals", "expected": 422 }] }
]
```

- **`vars`:** `{{cpf}}` in request, condition and webhook nodes becomes the case's value. Text that is
  only `{{valor}}` in the body or in `expected` receives the value with its type (the `10` goes as a number); in
  the middle of a text, or in the URL and headers, it goes in as text. Case variables take precedence over the
  environment's and also reach the connector's headers. Secrets don't go in `vars`: use an environment
  `{{VAR}}`.
- **`assertions`:** checked at the end, against the output of any node, with the same syntax as conditions. In `expected`, a `{{ $nodes... }}` reference works anywhere: the whole value, inside text, or inside an object or list (`"contains"` with `{ "id": "{{ $nodes.Create.data.id }}" }` finds the item the flow created).
  They also apply to a node that failed with an HTTP error status (the response stays in the output).
- **`expectError`:** the case expects this node to fail (with the `code`, if given). The case passes if it
  fails; the nodes after it are skipped. Without `expectError`, any node with an error fails the case.

A case passes when no node fails other than the expected one and its assertions hold. In the test area,
each case is a row in the matrix; `vvpost run` runs each case in each environment (in JUnit, the suite
`flow.<id>.<case>`); over MCP, `execute_flow` runs all of them or the `caseId`, and `edit_project` creates and
deletes cases with `upsertFlowCase` and `deleteFlowCase`. Running the flow in Flow Studio runs it without a case.

## Order between flows

A flow that only makes sense after another one (create the record before querying it, log in before
charging) says so in `dependsOn`. A case can also have its own, which adds to the flow's:

```json
"dependsOn": ["flow.cadastro", "flow.cobranca#aprovado"],
"cases": [
  { "id": "estorno", "name": "Estorno", "dependsOn": ["#compra"] },
  { "id": "compra", "name": "Compra" }
]
```

- **`"<flow>"`** waits for every case of that flow; **`"<flow>#<case>"`**, only that case;
  **`"#<case>"`**, another case of this flow (only in a case's `dependsOn`). It applies to the plain
  flows in the workspace; a base flow or a request flow doesn't count.
- **Same environment:** in each environment, the flow runs after its dependencies in that environment.
  Flows with no dependency between them still run in parallel, up to the concurrency limit.
- **Outside the selection:** a dependency that wasn't picked joins the run anyway, like the
  `dependsOn` of [scenarios](tests.md).
- **Failed, skipped:** if a dependency doesn't pass (it failed, errored, was skipped or canceled), the
  flow doesn't run at all: it comes back with `outcome: failed`, no nodes, and `skipped` with the code
  `DEPENDENCY_FAILED` and the dependency. The skip propagates to whatever depends on it.
- **A cycle** (A depends on B, which depends on A) and a reference to a flow or case that doesn't exist are
  a configuration error only for the flows that reach them; the others run. `vvpost validate` reports both.
- `dependsOn` gives the order, it doesn't pass data: a flow doesn't read another flow's `$nodes`.

The same rule applies on all four paths, through the same code (`@vvpost/core/flows/dependencies`):
`vvpost run` (in the text output, `-` and `DEPENDENCY_FAILED: ...`; in JUnit, `<skipped>`; in the summary,
"skipped (dependency)", which exits with code 1), the test area (the skipped flow's cell shows the
dependency that failed), Flow Studio's **Run** (runs the dependencies first and says what ran)
and the MCP `execute_flow` (returns the dependencies summarized in `dependencies`; `plan: true` shows
`runsFirst`). In Flow Studio, with no node selected, **Runs after** edits the flow's `dependsOn`;
over MCP, `edit_project` has `setFlowDependsOn {flowId, caseId?, dependsOn}`.

## Flow hints

`hints` on the flow links a node's error to a section of the documentation, with the preview in the
node's result; `when.node` picks the node. The format and the table that finds the row on its own are
in [tests.md](tests.md#live-hints).

## Wait node

The `wait` node just waits before moving on: `{ "type": "wait", "wait": { "ms": 5000 } }`. It's
for giving time to something that can't be queried; when it can be queried, prefer polling.
Cancelling the run interrupts the wait.

## Webhook node

The `webhook` node waits for an event from the [local webhook server](webhooks.md), for
asynchronous flows: create an order and wait for the payment callback, or react to the event that
triggered the flow. `hook`, `path` (exact or with `/*`, accepts `{{ $nodes... }}`), `method` and the
`until` condition filter the event, and `timeoutMs` (default 60000) is how long to wait:

```json
{ "type": "webhook", "webhook": { "path": "/callbacks/{{ $nodes.Pedido.data.id }}", "until": { "target": "$nodes.Callback.data.body.status", "operator": "equals", "expected": "paid" } } }
```

The output in `$nodes.<name>.data` has `id`, `receivedAt`, `method`, `path`, `query`, `headers`
(lowercased), `body` (JSON and forms already parsed) and `hook`. In the app and in `vvpost run`, the
server starts on its own; with no server, the node fails with `WEBHOOK_UNAVAILABLE`, and with no
event in time with `WEBHOOK_TIMEOUT`.

## Python node

The script runs in a separate subprocess. It receives `nodes` (the same `$nodes` tree, as a
dictionary) and assigns the result to `output`, which must be JSON-serializable; `print()` goes to
the node's logs, shown in the inspector.

```python
items = nodes['Cart']['data']['items']
print('itens:', len(items))
output = {'count': len(items), 'amount': sum(i['price'] for i in items)}
```

- **Interpreter:** the first Python 3.8+ on PATH (`python3` or `python`; on Windows `python`,
  `py -3` or `python3`). The `VVPOST_PYTHON` variable points to another executable.
- **Version:** `"version": "3.11"` (the inspector's **Minimal Python**, Minimum Python, field)
  declares the minimum version the script needs. With an older Python, the node fails with
  `PYTHON_NOT_FOUND` without running the script, and the message says which version it found and in
  which executable. The version that ran each node appears in the `vvpost run` report
  (`✓ Total · 41 ms · Python 3.12.3`) and in the `python` field of the node's result in `--json`.
- **Protocol:** data goes over `stdin` as JSON and the result comes back on a marked line of
  `stdout`.
- **Isolation:** Python's isolated mode (`-I`: no `PYTHONPATH` and no user site packages), in an
  empty temporary folder deleted at the end, with a minimal environment (only `PATH` and what's
  needed on Windows: no app token or variable reaches the script), a time limit (`timeoutMs`,
  default 10 s), up to 16 MB of output and 1 GB of memory (on Linux).
- **Network:** without `network`, the script has no network: a Python audit hook (PEP 578) refuses
  DNS and connections, and on Linux with user namespaces the process also runs in an empty network
  namespace, where not even a raw socket gets out. With
  `"network": ["api.example.com", "*.acme.com:443"]` (the inspector's **Network** field),
  only those hosts; `"*"` gives back the user's network access. With the network restricted, the
  script also can't start subprocesses, load `ctypes`/`cffi` or walk objects through `gc`, which
  are the ways around the hook. The error names the rejected host:
  `PermissionError: [VVPost] o host x não está liberado em "Rede" do nó Python`.
- **Limitation:** the audit hook isn't an operating-system boundary (PEP 578 itself says so), and
  files remain accessible with your user's permissions. Outside the Linux network namespace, code
  written to get around the hook may still succeed; only run scripts you trust.

## Plugin nodes

Plugins installed and enabled in the Extensions and Plugins tab add node types (`plugin.node`, e.g. the
JavaScript node) and protocol adapters (`plugin.adapter`, e.g. GraphQL with the connector's auth).
Each plugin runs in its own process, with the permissions its manifest declares. Node format, errors
and the trust model are in [plugins.md](plugins.md).

## On the canvas

- **On opening:** the flow fits the screen at up to 100% zoom. A flow too wide or too tall to fit
  legibly opens at 60%, at its start (the first node on the left); **Fit to screen**, in the canvas
  right-click menu or in the controls, shows the whole flow.
- **+ Request / + Condition / + Wait / + Python**
  and the **+ Plugin…** picker create the node; with a node selected, the new one comes out already
  connected to it. Drag from a node's right handle to another's left handle to connect them;
  `Delete` removes the selected node or edge.
- **Catalog endpoints:** the **Endpoints** column, to the left of the canvas, lists each connector's
  endpoints, with search. Drag one onto the canvas and the request node is created where you drop
  it, with `connector` + `endpoint`; Enter or double-click adds it without dragging, connected to the
  selected node. The node only stores the reference, so all the inheritance comes along at run time:
  the chain's baseUrl and basePath, headers, auth, mTLS, scripts and the endpoint's default body. The
  inspector shows what the node inherits (chain, base, auth and its origin, headers and scripts), and
  the card shows the endpoint's method and name. The column collapses with the arrow and remembers
  the choice.
- **Body from the form:** on an endpoint node with `bodySchema`, the body opens in the schema's
  form, as in [Quick Request](quick-request.md#form-from-the-schema), starting from the endpoint's
  body; **JSON** goes back to text. `{{ $nodes... }}` works in any text field.
- **Autocomplete:** in an inspector field, typing `{{` or `$nodes.` suggests the upstream nodes and
  the fields from the last run.
- **Visual Data Picker:** after a run, the tree of the upstream nodes' responses appears in the
  inspector. Click a field to write the reference into the last focused field: `{{ $nodes... }}` in
  text, `$nodes...` in the condition and `nodes[...]` in the Python script.
- Each node's state (running, ok, error, skipped and the time) shows on the node itself, and the
  inspector shows the assembled request (with environment `{{VAR}}`s still without a value), the
  logs and the output.
- **Tabs:** each open flow (from the list, from an "Open in Flow Studio" or created with **+**)
  gets a tab, as in Quick Request. Closing the tab doesn't discard the draft: the flow stays in the
  list with its unsaved changes.
- **Python script editor:** Monaco (Python highlighting, indentation, multiple cursors and
  autocomplete for `nodes['Name']` and the keys from the last run) only loads when a Python node is
  opened in the inspector. While it loads, the text field with the same autocomplete takes its
  place.
- **Open in Quick Request**: in a request node's context menu, or at the
  top of the inspector, opens the node in a Quick Request tab with connector, endpoint and
  environment, and the `{{ $nodes... }}` replaced by the values from the last run. A reference with
  no value stays as it is and the warning says which one: run the flow up to the node to fill it.
- **Error on the property:** when a node fails, the inspector marks the field that caused the error
  (the URL with the invalid reference, the header with the missing variable, the Python script, the
  inheritance's connector) and the error notice has **Go to property**. The
  run report carries the path in `error.property` (`request.url`,
  `request.headers.Authorization`, `python.code`).

### Confirmation before high-impact operations

Before running, Flow Studio asks when the flow (or the stretch in **Run up to here**, Run up to
here) has:

- a `DELETE` request node, in any environment;
- `POST`, `PUT` or `PATCH` in a production environment (id or name with `prod`, `produção` or
  `live`);
- a Python node with network access to any host (`*`) in a production environment.

The dialog lists each node with the reason and the environment; cancelling sends nothing. The
method comes from the node or the connector's endpoint. The CLI and MCP don't ask: there, running is
already an explicit decision.
