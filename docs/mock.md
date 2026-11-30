**English** · [Português](mock.pt-BR.md)

# Response examples and mock server

Each endpoint can store example responses. They document the endpoint and are what the local mock
server returns, so a front end or a test can move forward before the API exists (or without a
network).

## Examples on the endpoint

They live in `endpoints[].examples` in the connector file:

```json
{
  "id": "get_user",
  "name": "Buscar usuário",
  "method": "GET",
  "path": "/users/{id}",
  "examples": [
    { "id": "ok", "name": "Achou", "status": 200, "body": { "id": "{{$path.id}}", "nome": "Ana" } },
    { "id": "sumiu", "name": "Não achou", "status": 404, "body": { "error": "NOT_FOUND" }, "delayMs": 300 }
  ]
}
```

- `status` (100 to 599), optional `headers`, and a `body` as text or JSON. Without a
  `Content-Type`, the mock uses `application/json` for JSON and `text/plain` for text.
- In the body, `{{$path.<name>}}` and `{{$query.<name>}}` echo what came in the request, and the
  dynamic variables (`{{$uuid}}`, `{{$timestamp}}`, `{{$isoTimestamp}}`, `{{$randomInt}}`) change on
  every response. Environment variables aren't available: the mock doesn't read secrets.
- `delayMs` delays the response, to simulate latency.
- `schema` (optional) is the JSON Schema for that response's body. With it, the example stops being
  just an illustration and gets checked. See [Schema-checked examples](#schema-checked-examples).

Three ways to create them:

- In **Quick Request**, with the request linked to an endpoint, **Salvar a resposta como exemplo do
  endpoint** (Save the response as an endpoint example; request menu or `Ctrl+K`) stores the last
  response: status, `Content-Type` and body. Other headers are left out, because `Set-Cookie` and
  the like carry session data. A response truncated by the size limit, or a binary one, can't
  become an example.
- In the **Catálogo** (Catalog), the connector editor has **Exemplos de resposta (mock server)**
  (Response examples) on each endpoint, in JSON.
- The [OpenAPI importer](import-export.md) brings in the documented responses: each named example
  of the JSON response, or one generated from the schema, with its status and schema (up to 8 per
  operation). Reimporting the spec doesn't touch the examples the project already has.

The AI edits them over MCP with the `upsertExample` and `deleteExample` operations of
`edit_project`.

In a flow-based project, examples live in `examples` on the endpoint's request flow, in the same
format.

## Schema-checked examples

An example with a `schema` is checked in both directions.

- **The example follows the schema.** `vvpost validate` rejects an example whose body doesn't fit
  its `schema`, and CI stays red until someone fixes one or the other. A text body that is JSON
  counts as that JSON. `{{$path.id}}` and the other variables the mock substitutes don't count as
  type errors. In the app, the Catalog flags the example that doesn't fit its schema. A save from
  the app or over MCP that leaves an example out of its schema warns right away.
- **The API follows the example.** A scenario's `matchesExample` assertion checks the real
  response body against the `schema` of the example with the same status. That way the docs and
  the API can't drift apart without the test noticing ([tests.md](tests.md#assertions)).

```json
{
  "id": "ok",
  "name": "Achou",
  "status": 200,
  "body": { "id": "{{$path.id}}", "nome": "Ana" },
  "schema": { "type": "object", "required": ["id", "nome"], "properties": { "nome": { "type": "string" } } }
}
```

The OpenAPI importer fills each example's `schema` with the response schema from the spec. An
example in the spec that doesn't follow its own schema is imported anyway, and the import summary
lists the operation. Exporting to OpenAPI goes the other way: the `schema` becomes the response
schema.

## Mock server

In the app, **Mock** on the status bar starts the server on `http://127.0.0.1:4490` (change it with
`VVPOST_MOCK_PORT`); the number after the port counts the requests served. In the terminal,
`vvpost mock` does the same until `Ctrl+C` and prints one line per request
([cli.md](cli.md#commands)).

- The path is the connector's `basePath` (with inheritance) plus the endpoint's `path`: the
  endpoint above, in a connector with `basePath` `/api/v1`, answers on `GET /api/v1/users/42`. The
  `baseUrl` isn't used.
- Among matching routes, the one with fewer parameters wins (`/users/me` before `/users/{id}`).
  The `X-VVPost-Connector: <id>` header picks the connector when two serve the same path.
- If nothing is requested, the first 2xx example is returned (or the very first one). To get
  another: `?__example=<id or name>`, `?__status=<code>`, the `X-VVPost-Example` and
  `X-VVPost-Status` headers, or `Prefer: code=404` and `Prefer: example=sumiu`.
- With no example, the endpoint answers `501`; a requested example that doesn't exist, `404` with
  the list of those that do; a known path with another method, `405`; a path outside the
  workspace, `404`. Every response carries `X-VVPost-Mock: <connector>/<endpoint>#<example>`.
- CORS is open (including preflight), so a local front end can call it directly. It only accepts
  connections from `127.0.0.1`.
- The workspace is reread on every request: an example saved just now answers right away, with no
  restart.
