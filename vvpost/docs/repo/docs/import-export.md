**English** · [Português](import-export.pt-BR.md)

# Import and export

The VVPost bundle, importers for Postman, OpenAPI, Insomnia, Bruno, HAR and WSDL, and
export to Postman and OpenAPI.

The **Import and export** panel has two tabs. **Import** takes VVPost bundles, Postman collections and
environments, OpenAPI 3.x and Swagger 2.0 specs (file or URL), Insomnia exports,
Bruno collections, HAR files and WSDL, all through the same review and the same write layer;
**Export** produces the VVPost bundle of the open project, a Postman collection or an OpenAPI spec
([Exporting to Postman and OpenAPI](#exporting-to-postman-and-openapi)), or packs the project or the whole
workspace into a [.zip](#workspace-or-project-as-zip-vvpostzip).

## VVPost bundle (`.vvpost.bundle.json`)

This is VVPost's own import and export format: a single JSON file, validated by the versioned
`bundle.json` schema (`https://vvpost.dev/schemas/v1/bundle.json`, in `@vvpost/schemas`), holding the
connectors (endpoints, scenarios and inheritance), environments, flows and the connectors' Markdown
documentation. Use it to take a project, or part of one, to another repository or another person.

- **Export** takes the whole project or a selection of connectors, endpoints, environments and
  flows, with or without scenarios and documentation. The connectors' parents (`extends`) and the connectors
  used by the flows come along, with a warning.
- **No secret value leaves.** Secret variables go out as `__REQUIRED_SECRET__`, and so does a
  regular variable with a credential-like name or format (`db_password`, a JWT), with a warning. The
  final text is still checked against the values in the [local vault](security-model.md#local-vault) (in every
  encoding) and against literal credentials in the connectors; if anything slips through, the export is
  refused, saying where, without showing the value.
- **Importing** a bundle goes through the review described below: hierarchy, merging into scenarios,
  connectors, environments and flows from outside, and the mode for ids that already exist. Flows that already exist
  stay as they are by default (**keep the project's**, keep the project's); with **import as new**, the flow
  gets a different id and its nodes follow the renamed connectors. Each document is validated against its
  own schema, and a real value in a secret variable goes to the vault, never to the file.

Connectors go into the bundle as connectors, even when the project stores them as
[base flows](flows.md#flow-inheritance): the bundle carries the regular flows, and the importer
writes them in the destination workspace's format ([Converting connectors into flows](flows.md#converting-connectors-into-flows)).
The exported Postman and OpenAPI files come out the same in both formats.

MCP (`export_project`, `import_bundle`) and the CLI (`vvpost export`, `vvpost import`) use the
same code (`src/main/bundle/export.ts` and `src/main/importers/bundle.ts`).

## Workspace or project as .zip (`.vvpost.zip`)

The `.vvpost.bundle.json` bundle carries connectors, environments, flows and the connectors' documentation.
The `.zip` carries the folder as it is: the whole workspace, with the root's Shared area and every
[project](git-workspace.md#projects), or a single project. It includes what the bundle doesn't, such as the
project document (`docs/projeto.md` and `vvpost.docs.json`), diagrams, shared
schemas, test data and webhook configuration. The root of the zip holds the manifest
`vvpost.archive.json`, which says whether it's a workspace or a project.

**Exporting.** In the **Export** tab, pick **.zip** in the format picker. With a project open, the
second picker chooses between **This project** and **Whole workspace**; in the Shared area (root) or in a
workspace without projects, the zip is the workspace. The preview counts projects, connectors, flows, environments,
Markdown files and secrets without values, and **Export .zip…** asks where to save.

- In a Git repository, it includes what Git would: tracked files and new ones, minus whatever
  `.gitignore` ignores. Outside Git, the whole folder. In no case does it include `.git`, `node_modules`, hidden
  folders (except `.vvpost`), the old secrets file or the `*.local.json` files in `.vvpost`.
- **No secret value leaves.** The [local vault](security-model.md#local-vault) lives outside the folder.
  In environments, secret variables go out as `__REQUIRED_SECRET__`, and so does a regular variable with a
  credential-like name or format, with a warning. The whole zip goes through the commit leak guard, with the
  values from every project's vault; if anything slips through, the export is refused, naming the
  file without showing the value.
- A project zip warns when a connector inherits from a base in the Shared area or in another
  project, which doesn't come along. To take everything, export the whole workspace.

**Importing.** In the **Import** tab, **Workspace or project in .zip…** opens the zip and shows what's
in it. From there:

- **Open as new workspace** asks for an empty folder, extracts the zip there and opens the workspace, with the
  same projects. A project zip becomes a single-project workspace.
- **Add as a project in this workspace** creates the project's subfolder in the open workspace, with
  `vvpost.project.json`. The id (the folder name) and the name come from the zip and can be changed; an id that
  already exists asks for another. A workspace zip without projects also comes in as a project. A
  workspace zip with projects can only be opened as a new workspace.

Nothing that already exists is overwritten. Secrets arrive without values: fill them in under the **Secrets** module. A zip
made by hand (the folder zipped up, without a manifest) works too: with `vvpost.project.json` at the root it's a
project, without it a workspace, and if everything is inside a single folder, that folder is the root.

In the CLI, `vvpost export --format zip` writes the zip of the project (from inside it or with `--project`) or of the
whole workspace (from the root), and `vvpost import <file.zip>` opens the zip as a workspace in an empty folder
or adds it as a project, with `--as <id>` for a different id ([CLI](cli.md#workspace-or-project-zip)).

In MCP, `export_project` with `format: "zip"` writes the zip inside the project (`out`, default
`dist/<folder>.vvpost.zip`; `scope: "workspace"` takes the whole workspace), and `import_bundle` with
`archive` (the path of a `.vvpost.zip` inside the project) shows the project it would become and, with
`apply: true`, adds it to the workspace (`as` and `name` change the id and the name). Over MCP a zip can only
come in as a new project, never as a workspace. Because the files come in as they are, zip connectors
that carry credentials and flows with code nodes wait for the person's review in the
app, like an AI change: until then, the agent can only build their requests.
The code lives in `src/main/bundle/archive.ts`.

## Exporting to Postman and OpenAPI

In the **Export** tab, the picker next to the title switches the format: **VVPost bundle**, **Postman**
or **OpenAPI**. The selection of connectors, endpoints, environments and flows is the same (a flow brings the
connectors it uses), and the file starts from the same bundle: parents (`extends`) come in through inheritance
(with their configuration, without the endpoints you didn't tick) and the same secret refusal applies,
checked again on the final file. Test scenarios and flows only exist in the VVPost bundle.

![Exporting to Postman](assets/screenshots/exportar-postman-openapi.png)

**Postman** writes a v2.1 collection (`.postman_collection.json`) and, next to it, one Postman environment
per chosen environment (`<name>.<environment>.postman_environment.json`):

| VVPost | Postman |
| --- | --- |
| Connector | Folder, following the `extends` hierarchy (with a single root connector, it's the collection itself). The description carries the connector's Markdown documentation. |
| Connector auth | Folder auth, with the values as they are in the project (`{{VAR}}`): bearer, API key, basic, Digest, NTLM, AWS SigV4, OAuth 1.0 and OAuth2 (client credentials, password and authorization code with or without PKCE). `{ "type": "none" }` becomes "No Auth". The API's own login becomes a **Login** request at the start of the folder, which stores the token in `{{<CONNECTOR>_TOKEN}}`, and the folder uses that variable. |
| Endpoint | Request with the inherited base URL and `basePath`, `{id}` as `:id`, the connector's headers together with the endpoint's, the query and the body (JSON, text, form-data with files, urlencoded and binary). |
| `bodySchema` | A **Body schema** section in the request description (Postman has no schema field). |
| Response examples | The request's saved responses (examples). |
| Pre and post scripts | Pre-request and test events, with the `vv` API swapped for `pm` (`vv.test`, `vv.expect`, `vv.response.*`, `vv.request.*`, `vv.variables.*`); anything without an equivalent stays as is, with a warning. |
| Variables | `{{VAR}}` unchanged; `{{$uuid}}` becomes `{{$randomUUID}}`. Variables used without an environment in the file come in empty in the collection variables. |
| Environment | Postman environment; secrets go out empty with the `secret` type. |

**OpenAPI** writes a 3.1 spec as JSON (`.openapi.json`) or YAML, if the name ends in `.yaml` or
`.yml`:

| VVPost | OpenAPI |
| --- | --- |
| Connector | A tag with its name and documentation. With a single root connector, its endpoints have no tag and each child is a tag, matching what the importer does on the way back. |
| Base URL | `servers`: one per environment, with non-secret variables replaced by their values. Without an environment, `{{BASE_URL}}/v1` becomes `{BASE_URL}/v1` with a server variable. Operations of a connector with a different origin carry their own server. |
| Endpoint | An operation on the path with the inherited `basePath`, with `summary`, `description` and `operationId` (the source operation's id or the endpoint id). Path, query and header parameters (the connector's too) with the project's value as the example, and the ones in `queryParams` as optional. |
| `bodySchema` and body | `requestBody` with the schema (`$defs` move up to `components.schemas`) and the default body as the example; form-data and urlencoded become an object schema, with files as `format: binary`. |
| Response examples | `responses` per status, with named examples and headers. |
| Auth | `securitySchemes` (one per connector that defines auth) and `security` at the top level or per operation (`security: []` on an endpoint with `requiresAuth: false`): bearer and basic as `http`, API key, OAuth2 with flows and scopes, Digest, NTLM and OAuth 1.0 as `http`, AWS SigV4 with `x-amazon-apigateway-authtype`. No values go out: the description says which variables VVPost uses for each field. |

Plugin endpoints (gRPC, Kafka) have no equivalent in either format and are left out, with a warning.
The CLI exports with `vvpost export --format postman` or `--format openapi`, and MCP with the `format` of
`export_project`. Both files come back in through VVPost's importers.

## Importing OpenAPI and Swagger

![Reviewing an OpenAPI spec import before writing](assets/screenshots/en/importar.png)

The **Import** tab also reads OpenAPI 3.0/3.1 and Swagger 2.0 specs, in JSON or YAML, picked as a
file or downloaded from a URL (the field next to **Choose files…**). The spec goes through the same
review as Postman and becomes catalog connectors:

| OpenAPI | VVPost |
| --- | --- |
| `info` | Root connector: `title` becomes the name and id, `version` the version (MAJOR.MINOR.PATCH), `description` the description. |
| `servers[0]` (Swagger: `schemes`, `host`, `basePath`) | `config.baseUrl`, with the server variables at their default values. A relative server uses the spec's URL or `{{BASE_URL}}`. Other servers show up as a warning. |
| `security` and `securitySchemes` | `config.auth` without values: bearer, basic, API key (header or query) and OAuth2 client credentials or password, with `{{<API>_TOKEN}}`, `{{<API>_CLIENT_SECRET}}` and so on for the environment to fill in as secrets. Flows that need the browser and OpenID Connect show up as a warning. |
| Operation `security` | The endpoint's `requiresAuth` ([access gate](tests.md#access-gate-requiresauth)): `true` with a requirement (on the operation or global), `false` with `security: []` or, in a spec that declares security somewhere, with no `security` on the operation and none global. An empty requirement (`{}`, optional auth) or a spec with no requirements at all leaves the field out. |
| Tag | A child connector that `extends` the root (the operation's first tag). Untagged operations stay on the root. |
| Operation | Endpoint: `operationId` becomes the id, `summary` the name, `description` the description, and `deprecated` the endpoint's `deprecated` (the export writes it back). Required query and header parameters, or ones with an example/default, come in with the example value. Optional query parameters with no example go into `queryParams` (name, description and type): documented, but left out of the request. |
| `components.schemas` (Swagger: `definitions`) | One [shared schema](catalog.md#shared-schemas) per component used, in `schemas/<Name>.schema.obk`, referenced by endpoints as `{"$ref": "schema:<Name>"}`. Renaming a field of `Pedido` is a single edit, and it applies to every endpoint that uses it. |
| JSON `requestBody` (Swagger: `in: body` parameter) | `bodySchema` in JSON Schema 2020-12, referencing the components (recursive references still work), and `body` with the spec's example or one generated from the schema (without `readOnly` fields). Text and XML come in as text with their `Content-Type`. |
| urlencoded or multipart `requestBody` (Swagger: `in: formData` parameters) | `payload` with one text field per property, with the example. File fields are left out, with a warning, so you can pick the file in Quick Request. |

`nullable`, boolean `exclusiveMinimum` and the other OpenAPI-only keywords are translated into the
JSON Schema the scenario validator uses. Cookie parameters, per-operation servers and
references to other files show up as warnings, with the operations. A spec example in a field with a
credential name (`api_key`, `password`, `client_secret`...) or a credential format (JWT, AWS
key) doesn't go into the versioned file: it becomes `{{<API>_<FIELD>}}` for the environment to fill in.

An error response (4xx or 5xx) that is identical in every operation it applies to, like the 401 of
a whole API, goes up to the root connector's [common responses](catalog.md#common-responses)
instead of becoming one copy per endpoint. The endpoints still see the response, inherited.

The root connector remembers where the spec came from (`source.location`: the URL, or the path relative to the
project folder when the file is inside it) and each endpoint stores the operation and a hash
of what came from the spec (`source.operation` and `source.hash`).

### Reimporting the spec

**Reimport spec**, in the header of a connector imported from OpenAPI in the Catalog (or in its context
menu), reads the spec again from `source.location` and opens the review. Importing the same spec
(or the same URL) from the **Import** tab does the same, even if the title changed. Each operation is
matched by `operationId` and then by method and path, in any connector of the root's
family; the hash says what changed on each side:

| Situation | In the review | Default |
| --- | --- | --- |
| New operation | **new** | Goes into the tag's connector (created if it doesn't exist). |
| Changed only in the spec | **changed in spec** | Applies the spec: name, description, method, path, headers, query, `queryParams`, `bodySchema` and body (`body` or `payload`). |
| Changed in the spec and edited in the project | **conflict** | Keeps the project's version. |
| Removed from the spec | **removed from spec** | Keeps the endpoint. |
| Endpoint made in the project with the method and path of an operation | **linked to spec** | Starts following the operation, without duplicating; if it differs, keeps the project's version. |

Shared schemas follow the same rule: each file records which spec it came from and the hash of
what came from it (`"x-vvpost": {"source", "hash"}`). On reimport, a schema nobody edited is
updated from the spec, and one edited in the project stays as it is (the review warns). A name the
project already uses for another schema gets a suffix (`Pedido_2`), and the import's references follow it.

Selecting the endpoint shows the field-by-field differences (project → spec) and lets you change the
choice (apply the spec, or delete what was removed from it). Scenarios, documentation and the rest of the endpoint
always stay; so does the id, for the flows and scenarios that point to it. An operation that only
changed tags stays where it is.

On a team where the spec is generated from code, `vvpost sync` does the reimport without review, with the
spec winning on contract fields, and `vvpost sync --check` blocks a project that fell
behind in CI ([The code's OpenAPI as the source of the contract](openapi-sync.md)).

The CLI does the same with `vvpost import <spec | URL>` or `vvpost import --reimport <connector>`
(`--spec-wins` resolves conflicts in favor of the spec and `--prune` deletes what was removed from it), and MCP with
`import_openapi` (`syncDecisions` per `<connector>/<endpoint>`). The code lives in
`src/main/importers/openapi.ts` (conversion) and in `syncSpecs` in `src/main/importers/plan.ts`.

## Importing AsyncAPI

AsyncAPI 2.x and 3.0 specs (YAML or JSON) go through the same review. The Kafka servers' channels become Kafka plugin
adapter endpoints in a connector with the server's broker (`kafka://host`): what the application sends (`send` in 3.0,
`subscribe` in 2.x) becomes **Produzir <channel>**, with the payload example (the schema's `example`s, or a value by
type) as the value, and what it receives becomes **Consumir <channel>**. With no Kafka server in the spec the base URL
is `{{KAFKA_URL}}`. Channels of other protocols (amqp, mqtt, ws) are skipped with a warning until VVPost has an adapter
for them. `vvpost docs asyncapi` generates the spec of the channels read from the code ([Documentation](documentation.md#messaging-and-asyncapi)).

## Importing .proto (gRPC) and GraphQL schemas

A `.proto` goes through the same review: each `rpc` of each `service` becomes a gRPC plugin adapter endpoint, with the
path gRPC calls over HTTP/2 (`POST /<package>.<Service>/<Method>`, the same as the routes the documentation reads from
the `.proto`), an example message built from the request fields (camelCase, int64 as text, enum by its first value) and
the `.proto` itself in the adapter field, so the call doesn't depend on server reflection. Streaming is noted in the
description, and client streaming sends the message in a list. A `.proto` that imports another file besides the
`google/protobuf` ones goes without the text (types come from reflection), with a warning. The base URL is
`{{GRPC_URL}}`.

Without the `.proto` at hand, the running server answers through server reflection: `vvpost import grpc://host:port`
(or `grpcs://`, and the same address in the panel's URL field) lists the services, asks for each one's file with its
dependencies and builds the same endpoints, with the example from the types of every file. The connector comes with the
server address as the base URL, and the adapter finds the types through the same reflection at call time. It speaks
`grpc.reflection.v1` and, when the server only has `v1alpha`, that one.

A GraphQL schema in SDL (`.graphql`, `.graphqls`, `.gql`) becomes a GraphQL plugin adapter connector: each field of
`Query` and `Mutation` (with `extend type` and the root types named in `schema { ... }`) is an endpoint
**query produtos** or **mutation criarPedido**, with the operation (one variable per argument and the return type's
scalar fields), example variables for the required arguments and `/graphql` on the base URL `{{GRAPHQL_URL}}`.
`Subscription` is skipped with a warning. An introspection result comes in the same way: the saved JSON
(`{ "data": { "__schema": ... } }` or just the `__schema`) or the API itself, with
`vvpost import https://api.example.com/graphql`: on a URL ending in `/graphql`, the import sends the introspection query
instead of downloading a file, and the connector comes with the server address instead of `{{GRAPHQL_URL}}`. A server
that turns introspection off answers with its error, and SDL is still the way. With the endpoints in the catalog, documentation coverage counts the GraphQL
operations and gRPC methods read from the code as cited.

## Importing from Postman

The **Import** tab reads v2.0/v2.1 collections and environments exported from Postman (several
files at once) and imports them straight into the open project (or into a chosen folder). Nothing is written
before the review, which shows the resulting tree and the files that will be created or changed, and
lets you adjust the import:

```
connectors/<id>.connector.obk    um conector por coleção, pasta e origem extra
environments/<nome>.env.obk             um por ambiente do Postman e um com as variáveis da coleção
```

| Postman | VVPost |
| --- | --- |
| Collection | Root connector. The most-used origin becomes `config.baseUrl`, the auth becomes `config.headers`. |
| Folder | Child connector that `extends` its parent: auth and headers keep cascading. |
| Request | Endpoint: method, path (`:id` becomes `{id}`), query, headers and body (JSON is parsed). |
| Path with a concrete id (`/pedidos/ped-1001`, `/users/42`, UUID, hash, `PROJ-123`) | Route parameter (`/pedidos/{id}`; before the last one, the resource name in the singular, like `/usuarios/{usuarioId}/pedidos/{id}`). The value goes to `pathParams` in the endpoint scenarios; without a scenario, a read (GET, HEAD, OPTIONS) gets the **Postman example** scenario (`status < 500`), and a write stays without a scenario, with the value in the warning, so `vvpost run` doesn't repeat a cancellation or a deletion on its own. Words (`/pedidos/abertos`), variables (`{{id}}`) and the API version (`/api/2`) stay as they are. |
| form-data, x-www-form-urlencoded and binary body | The endpoint's `payload` (`multipart`, `urlencoded` or `binary`), with the file fields. The file path is the one on the exporter's machine and shows up as a warning to check. |
| Request to another host | A helper connector `<folder>.<host>` that inherits from the folder and only changes the `baseUrl`. |
| Bearer, basic, API key, OAuth2 (token) auth | `Authorization`/API key header, or a query param. |
| Key in a plain header (`X-Api-Key`, `Authorization`, without the Auth tab) | The endpoint gets `requiresAuth: true`, as with a query param with a credential name. If the same header, with the same value, is in every request and the collection has no auth, it moves to the root connector: a key header becomes the API key auth (`config.auth`), and `Authorization` goes to `config.headers`. |
| Pre-request and test scripts | `pre` and `post` scripts ([quick-request.md](quick-request.md#pre-and-post-scripts)): the collection's and folders' go into the connector's `config.scripts`, the request's into the endpoint's `scripts`. `pm.*` is translated to the `vv` API (table below). |
| `pm.response.to.have.status(201)` test | Besides the script, a scenario with the assertion `status equals 201`, so the endpoint enters the test matrix. |
| Collection variables and environments | Environment files. Invalid names (`base-url`) become `base_url`, and references are rewritten. |

No secret goes into a versioned file. These are treated as secrets: variables with a
credential name (`token`, `password`, `client_secret`, `api_key`...), Postman variables of type *secret*,
variables used in authentication or with a credential format (JWT, AWS/GitHub/Stripe keys). They
get `__REQUIRED_SECRET__` and the real value goes to the [local vault](security-model.md#local-vault). A fixed
value in an auth, a sensitive header or a parameter with a secret-like name becomes a new variable
(`X_API_KEY`, `BASIC_CREDENTIALS`...) the same way. The values never reach the renderer: the
preview shows only the names.

| Postman | `vv` API |
| --- | --- |
| `pm.environment`, `pm.variables`, `pm.collectionVariables`, `pm.globals` (`get`, `set`, `unset`, `has`, `toObject`) | `vv.variables`, a single scope: the environment plus whatever scripts set. Invalid names follow the same renaming as the `{{x}}`s. |
| `pm.test`, `pm.expect` | `vv.test`, `vv.expect` (chai-style assertions). |
| `pm.response.json()`, `.text()`, `.code`, `.responseTime`, `.headers.get(name)` | `vv.response.json()`, `.text()`, `.code`, `.responseTime`, `.header(name)`. |
| `pm.response.to.have.status(n)`, `.to.be.ok`, `.to.have.header(name)` | `vv.expect(vv.response).to.have.status(n)`, a code between 200 and 299, `vv.expect(vv.response.headers).to.have.property(name)`. |
| `pm.request.headers.add/upsert/remove/get`, `pm.request.url`, `.method`, `.body.raw` | `vv.request.setHeader/removeHeader/header`, `vv.request.url`, `.method`, `.body`. |
| `postman.setEnvironmentVariable`, `responseBody`, `responseCode.code`, `responseTime` | `vv.variables.set`, `vv.response.text()`, `vv.response.code`, `vv.response.responseTime`. |

Anything without a translation (`pm.sendRequest`, `pm.info`, `pm.cookies`, `tests[...]`, `require`) stays in the
script as it was, with a warning in the preview naming what to rewrite; until then the script fails when it
runs, with `SCRIPT_ERROR` (in pre) or with the error in the Tests tab (in post). A
`pm.environment.set('name', 'value')` with a credential-looking value is taken out of the script and becomes a
secret environment variable, and a known secret written in the middle of a script becomes `{{NAME}}`.

Auths without an equivalent, non-standard methods and URLs that aren't
HTTP(S) also show up as warnings in the preview.

### Review before writing

- **Hierarchy:** rename connectors and endpoints, change a connector's parent (including to a
  connector already in the project, to inherit its auth), dissolve a folder (endpoints and
  children move up to the parent), group endpoints into a new child connector, move an endpoint to
  another connector in the import or in the project, and leave connectors, endpoints or environments out. Moving
  to a connector with a different base URL produces a warning.
- **Requests as scenarios:** requests that are variations of another endpoint (same method and
  path, or a concrete path like `/users/999` for `/users/{id}`) show up as suggestions, and
  **Merge into scenarios** turns each one into a test scenario for the endpoint: a different body, headers and
  query become `overrides` (a header or parameter that disappears becomes `null`), the concrete part
  of the path becomes `pathParams` and the Postman status test becomes the assertion (without a
  test, `status < 500`, with a warning). You can also pick the target endpoint by hand,
  including an endpoint in the project.
- **Ids that already exist in the project:** the default is **mesclar** (merge: keeps the project's connector or
  environment and adds only new endpoints, scenarios and variables, without changing values or
  secrets already saved); **import as new** uses a different id and **replace** rewrites it. Reimporting
  the same unchanged collection doesn't touch any file.

Each adjustment goes into a list with undo, and the review is recomputed in the main process on every
change. Writing uses the same project write layer as MCP (`src/main/project`), as a
batch: it validates schemas, inheritance and literal credentials for everything and only then writes; on any
error, nothing changes and the preview shows why. The conversion and adjustments live in
`src/main/importers/plan.ts` (`planImport`), which returns the layer's list of operations.

## Importing from Insomnia, Bruno, HAR and WSDL

![Reviewing the import of a Bruno folder](assets/screenshots/importar-bruno.png)

**Choose files…** also accepts Insomnia exports, loose `.bru` files and Bruno's JSON
export, `.har` and `.wsdl` files (several at once, mixed with Postman ones), and **Bruno folder…** reads a Bruno collection folder. Each format is translated into an in-memory Postman v2.1
collection and goes through the same converter and the same review: the hierarchy becomes connectors
with `extends`, credential values go to the vault, scripts are translated to the `vv` API,
and adjustments, merging into scenarios and the modes for existing ids work the same way.

| Format | What's read |
| --- | --- |
| Insomnia | v4 export (JSON, `__export_format: 4`) and v5 (YAML, `type: collection.insomnia.rest/5.0`). The workspace becomes the root connector and each folder a child; the base environment and each sub-environment (with the base underneath) become environments, and folder variables go into the collection's. `{{ _.name }}` becomes `{{name}}` (nested objects become `a_b`), `{% uuid %}` becomes `{{$uuid}}` and `{% now %}` becomes `{{$timestamp}}` or `{{$isoTimestamp}}`; other tags (`{% response %}`, `{% prompt %}`) stay as they are, with a warning. Insomnia scripts use the `insomnia.*` API, which is Postman's under another name. In a private environment, whatever it defines is a secret. gRPC and WebSocket requests, unit tests and design documents are left out, with a warning. |
| Bruno | The collection folder (`bruno.json`, `collection.bru`, `folder.bru`, the requests and `environments/*.bru`), loose `.bru` files (the batch becomes a collection; a `.bru` with only `vars` becomes an environment) and the JSON export. `vars:secret` and the `.env` file (from `{{process.env.X}}`, only the variables in use) go to the vault. Collection and folder headers go onto each request, and folder variables into the collection's. `bru.setEnvVar`/`getEnvVar`/`setVar`, `req.setHeader`/`getHeader`, `res.status`/`body`/`getHeader`, `test` and `expect` become the `vv` API; the `assert` block (`eq`, `neq`, `gt`, `contains`, `isArray`, `matches`...) becomes `vv.test` in the post script, and `res.status: eq 200` also becomes a scenario. Whatever has no translation (`bru.runRequest`, `bru.sendRequest`) shows up in the warning. |
| HAR | What DevTools, Charles, Fiddler and mitmproxy export. Each origin becomes a child connector and each method + path an endpoint, with the first call as the template; repeated calls come in only as response examples (one per status). Static files, CORS preflights and the headers the browser adds on its own (`user-agent`, `sec-*`, `referer`...) are left out. An `Authorization` that's identical across every call to an origin becomes the connector's auth. Responses become `examples` (for the documentation and the [mock server](mock.md)) without `Set-Cookie` and without fields with a credential name or format (`access_token`, JWT...), which become `<removido no import>`. |
| WSDL | WSDL 1.1 with SOAP 1.1 or 1.2, document/literal (including wrapped) and rpc styles. Each service becomes a connector with the `soap:address` URL, and each operation a `POST` with the `SOAPAction` (in SOAP 1.2, the `action` in the `Content-Type`) and a sample envelope built from the XSD: the value by type (`0`, `false`, dates, the first value of an `enumeration`, `?` for text), attributes, type extensions, and comments marking optional and repeated elements. When a service has both SOAP 1.1 and 1.2 ports, the 1.1 ones are kept. WSDL 2.0 and schemas from other files (`xsd:import` with `schemaLocation`) aren't read; the example warns. SOAP operations on the same path aren't suggested as variations of each other. |

The auths VVPost runs on the connector come in as `config.auth`, with secrets in `{{VAR}}`:
Digest, NTLM (Insomnia's `DOMAIN\user` becomes `domain`), AWS Signature v4 (Insomnia's IAM,
Bruno's and Postman's `awsv4`), OAuth 1.0 and OAuth2 client credentials and password (with the token
endpoint); the other OAuth2 flows remain a fixed token. Bearer, basic and API key remain
headers. Since in VVPost the auth that runs belongs to the connector, a request with its own auth of one of these kinds
goes into a child connector carrying it (`Pedidos (Upload)`), with a warning. In a Postman collection, these
auths come in the same way, and the requests' saved examples (`response`) become `examples`.

![Insomnia, HAR and WSDL in the same import](assets/screenshots/importar-insomnia-har-wsdl.png)

The CLI accepts the same files and the Bruno folder (`vvpost import ./colecao-bruno captura.har
servico.wsdl`), and MCP has `import_collection` (a file or folder inside the project, a URL or the
content), through the same plan as the review. The code lives in `src/main/importers/` (`insomnia.ts`,
`bruno.ts`, `har.ts`, `wsdl.ts` and the XML reader `xml.ts`, which doesn't expand entities or fetch
anything from outside).
