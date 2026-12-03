**English** · [Português](catalog.pt-BR.md)

# Connector catalog and living documentation

![Catalog with a connector's effective inheritance](assets/screenshots/en/catalogo.png)

The **Catalog** panel shows the workspace's connectors as a tree following `extends`.
Each connector has two tabs:

- **Inheritance**: the lineage diagram (from the root connector to the direct children)
  and the effective configuration with the origin of each value: the base URL, the accumulated
  `basePath`, each header with the connector that defines it and what it overrides, the auth (or
  who turns it off with `{ "type": "none" }`) and mTLS. A missing parent or circular inheritance
  flags the connector with the error without taking down the rest of the catalog. Next to each
  inherited value, **Go to definition** opens the Edit tab of the connector that
  defines the value, with the field (base URL, the header by name, auth or mTLS) focused.
- **Documentation**: the connector's and endpoints' `description`, the
  `<name>.connector.vvpost.md` file next to the connector, the headless auth flow diagram and, per
  endpoint, the assembled URL, the `bodySchema` field table, and the default body and each
  scenario's body checked against the schema. A text field validates any pasted body.

### Common responses

A response that applies to every endpoint of a connector (the 401 without credentials, the
organization's 500) is stored once in the connector's `config.responses`, or in the base flow's
`defaults.responses`, like auth and the base URL. Each endpoint of that connector and its children
inherits the responses whose status it does not define, and the nearest connector in the chain
wins. The 401 and 403 do not reach public endpoints (`requiresAuth: false`). The mock, scenario
validation, documentation and MCP see each endpoint's full list; the file stores the response once.

In the Inspector, the **Lint** panel shows the findings of the project's
[style and common-mistake rules](lint.md) (the team ruleset in `.vvpost/ruleset.yaml` or
`vvpost:recommended`): an endpoint without a description, example or scenario, a response without
a schema, a path off the pattern, a credential without `isSecret`. Clicking a finding opens its
connector, endpoint, scenario, environment or flow.

![Reimporting an OpenAPI spec](assets/screenshots/reimportar-spec.png)

A connector imported from an OpenAPI spec (it or its root has `source`) gets **Reimport spec** in the header and the context menu: the spec is read again from where it came
from, and the review shows what changed in each endpoint before writing
([Reimporting the spec](import-export.md#reimporting-the-spec)).

~~~markdown
# Billing

Visão geral do serviço, com diagramas:

```mermaid
graph LR
  Pedido --> Cobranca --> Recibo
```

## Efetuar cobrança {#charge_customer}

Tudo até o próximo título de mesmo nível vai para o endpoint `charge_customer`.
~~~

A heading ending in `{#id}` starts the section for endpoint `id`; the rest of the file is the
overview. Markdown comes from arbitrary repositories, so HTML goes through DOMPurify and Mermaid
runs with `securityLevel: 'strict'`; `https://` links open in the system browser. During
validation, a value that is entirely a variable (`"{{AMOUNT}}"`) is only known at send time and
doesn't count as a type error; in text with a variable inside (`"{{$timestamp}}-1-1"`), pattern,
format, length and enum don't count either (the type still does). The validator is the same as the
scenarios' `matchesSchema` assertion and runs in the main process. Mermaid (the biggest part of the
panel) only loads when the first diagram appears.

An endpoint that is a request flow opens from the explorer as its request (the Simple view), with
the base's auth and headers already applied and the inheritance in the Inspector. An endpoint
defined inside a `.connector.vvpost.json` opens its living documentation, with **Try it**,
**Body schema**, **New scenario** and **Run scenarios** at the top.

![The Create charge endpoint opened from the explorer, with the response and the base's inheritance](assets/screenshots/en/endpoint.png)

## Creating and editing connectors

The **Edit** tab and the **New connector** button edit what the connector
file defines: id, name, version, `extends`, description, base URL, `basePath`, headers, auth by
type, mTLS, pre and post scripts ([quick-request.md](quick-request.md#pre-and-post-scripts)) and the
endpoints (headers, query, default body, `bodySchema`, scripts and **Authentication**: requires a credential, public or undeclared, the `requiresAuth` that the
[access gate](tests.md#access-gate-requiresauth) checks, and **Status**: in use or deprecated, the
`deprecated` that the import fills from OpenAPI, the export returns and the generated docs mark); scenarios are preserved and are edited in
the [scenarios](tests.md) module. The app validates against the schema and rejects a duplicate id,
changing the id of a connector that has children, and literal credentials: auth, passphrases and
sensitive headers need a `{{VAR}}`, because the file goes to Git. Saving discards the connector's
cached token. The `.connector.vvpost.md` is still edited outside the app.

### Body fields without OpenAPI

`bodySchema` is part of the connector format (the body's JSON Schema), so a hand-written endpoint
gets the same typed form as one imported from OpenAPI. To avoid writing JSON Schema:

- In the **Documentation** tab, every endpoint with a body has **Define body fields** (or **Edit body fields**): one row per field with
  name, type (text, integer, number, boolean, object, list), required and description; the arrow
  opens accepted values (enum), format (date, date-time, email, UUID, URI), minimum and maximum.
  Objects and lists of objects open their own fields. **Generate from default body** creates the fields from the values in the endpoint's body (none come out required).
  **Save fields** writes only that endpoint's `bodySchema`.
- In the **Edit** tab, the endpoint has the same editor in the **Fields** view and the raw
  JSON Schema in **JSON Schema**, for what the visual editor doesn't cover (`$ref`, `oneOf`,
  `allOf`; those fields show up as "advanced", and the rest of the schema doesn't change).
- From the AI, the `setBodyField` and `setBodySchema` operations of `edit_project`
  ([mcp.md](mcp.md#editing-the-project)); in the terminal, `vvpost schema <connector>/<endpoint>`
  ([cli.md](cli.md#vvpost-schema)).

### Shared schemas

A schema used by several endpoints (the `Pedido`, "order", used by create, replace and the lookup
response) lives in one place, in `schemas/<Name>.schema.json` in the project folder, and the
endpoints reference it:

```json
{ "bodySchema": { "$ref": "schema:Pedido" } }
```

The reference works in `bodySchema`, in a response example's `schema` and inside another schema
(`"cliente": { "$ref": "schema:Cliente" }`). When the workspace is read, each reference is replaced
by the schema, so sending, body validation, the mock, the Body form, the documentation and MCP all
see the full schema, and editing the file changes every use at once. In a project, the schemas from
the root's Shared area apply too, read-only; a project schema with the same name wins. A referenced
schema that doesn't exist shows up in the catalog warnings and accepts any body until it's created.

A field holding personal data gets `"x-sensitive": "<type>"` (`cpf`, `email`, `phone`, `card`... or
`true`): its value doesn't reach the AI over MCP, and the app keeps showing it
([personal data and the agent](security-model.md#personal-data-and-the-agent)). A field holding a
credential whose name doesn't look like one gets `"x-sensitive": "secret"`: the Secret Sanitizer masks
it like a token ([Secret Sanitizer](security-model.md#secret-sanitizer)). It works in any
schema in the project and survives OpenAPI import and export.

The OpenAPI import creates one schema per component
([import-export.md](import-export.md#importing-openapi-and-swagger)). In **Editar os campos do
corpo**, a body that is a shared schema edits the schema, with the list of endpoints it changes.
From the AI, `upsertSchema`, `setSchemaField` and `deleteSchema` of `edit_project`, and
`setBodyField` on a body that references a schema changes the schema.

A project imported earlier, with the same schema copied into each endpoint, can switch to sharing
with **Convert to flows** in the Explorer or `vvpost migrate`: every `$defs`
entry identical across two or more endpoints becomes a shared schema, referenced in place of the
copies (the `extractSchemas` operation). The endpoints' spec hash follows along, so a reimport
doesn't see an edit.

The fields build the Body form in Quick Request and Flow Studio
([quick-request.md](quick-request.md#form-from-the-schema)), check the default body and the
scenarios' bodies, and become the documentation's field table.

On a connector with children, the Edit tab says how many connectors and endpoints inherit its
configuration. Saving a change to something inherited (base URL, `basePath`, headers, auth or mTLS)
asks for confirmation first, with the name of each affected connector and the total number of
endpoints.

Duplicate, rename (`F2`) and delete (`Del`) for connectors, endpoints and scenarios are on the
tree's right-click menu, and go through the project's same batch write layer (all or nothing).
Connectors from the Enterprise module's shared catalog appear read-only; to customize one, create a
connector with `extends` pointing to it.

When the AI changes a connector's auth, destination or credentials over MCP, or a flow's code, the
app shows a notice in the corner with **View details** (the diff since the last review) and **Approve**, and the
Catalog shows the **AI changes to review** panel, with **View details**, **Approve** and **Approve all** ([mcp.md](mcp.md#rules-for-ai-writes)).

## Rich documentation

![Assembled project documentation, with the template's table of contents](assets/screenshots/en/documentacao.png)

Right-click (or `Shift+F10`) on the project, a connector, an endpoint or a request in the Catalog
tree, and on endpoints and scenarios in Test scenarios, opens **Generate documentation** for that level. The Catalog also has the **Project documentation** and **Generate documentation** buttons, and the Command Palette has "Gerar documentação
do projeto" (Generate project documentation).

The document opens on top of the active module, with a table of contents, and includes the project
map (inheritance between connectors, endpoints and flows), the environments, the variables in use
with their value per environment (secrets by name only), the effective inheritance with the origin
of each value, the auth (credential fields only as `{{VAR}}`) with the auth flow diagram and, per
endpoint, the call sequence, headers, parameters, body fields and JSON Schema, examples, the
requests with overrides and assertions, the written documentation and the flows that use the
endpoint.

**Save .md** writes the Markdown with the Mermaid diagrams, and **Save PDF** prints the same document (diagrams as SVG, light theme) in a hidden window with no JavaScript
and no network. Everything goes through the Secret Sanitizer, and the file is rejected if it still
contains the value of a workspace credential. The same document comes out of the CLI
(`vvpost docs`, [cli.md](cli.md#docs-options)) and MCP (`generate_docs`).

For the whole project's document, in the team's visual standard (logo, cover, header, footer,
templates such as C4 and arc42) and with excerpts from endpoints and other Markdown files, see
[Project document](documentation.md).
