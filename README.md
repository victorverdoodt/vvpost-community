<p align="right"><b>English</b> · <a href="README.pt-BR.md">Português</a></p>

<br />
<p align="center">
  <img src="resources/icon.svg" width="88" alt="VVPost" />
</p>

<h1 align="center">VVPost</h1>

<p align="center">
  A living documentation workspace for backends, local-first and built for AI agents.<br />
  <strong>Your backend's documentation, wired to what actually runs.</strong><br />
  Stop maintaining API documentation by hand: keep it executable, versioned and in sync with your code.<br />
  Endpoints, contracts, architecture, service-to-service flows and decisions live as files in your Git.
  VVPost generates the docs from them without AI, and the specs come from you: written by hand,
  imported from OpenAPI or Postman, or kept up to date by any MCP-compatible AI. People, CI and agents read, check and update the same source, and it breaks the build
  the moment it stops telling the truth.
</p>

<p align="center">
  <a href="https://github.com/victorverdoodt/vvpost-community/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/victorverdoodt/vvpost-community/actions/workflows/ci.yml/badge.svg" /></a>
  <a href="LICENSE"><img alt="Apache 2.0 license" src="https://img.shields.io/badge/license-Apache%202.0-7565f0" /></a>
  <img alt="Platforms" src="https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux-3c4257" />
  <img alt="Node 22.19+" src="https://img.shields.io/badge/node-%E2%89%A522.19-3c4257" />
  <a href="CONTRIBUTING.md"><img alt="PRs welcome" src="https://img.shields.io/badge/PRs-welcome-2ea043" /></a>
</p>

<p align="center">
  <a href="https://victorverdoodt.github.io/vvpost-community/">Website</a> ·
  <a href="#you-write-the-specs-vvpost-generates-the-rest">Where the specs come from</a> ·
  <a href="#5-minute-demo">See it run</a> ·
  <a href="#why-the-workspace-has-all-of-this">Why it has all this</a> ·
  <a href="#try-it-without-migrating">Try it on your APIs</a> ·
  <a href="docs/mcp.md">MCP</a> ·
  <a href="docs/README.md">Documentation</a>
</p>

<br />

Backend documentation is more than a list of endpoints. It is the contract of each API, the auth
they require, the events they send over WebSocket or webhooks, the path a request takes across
services, the context diagram, the architecture decisions and the guide for whoever integrates
next. Today each piece lives somewhere else: the spec in a file, the requests in a collection, the
architecture in a wiki, the diagram in an image. None of them knows about the others, and all of
them go stale quietly. With a growing share of code written by AI agents, changes land faster than
anyone can review the docs, and the agent itself needs a trustworthy source about the backend it is
changing.

VVPost treats that documentation as living code. Connectors, endpoints, test scenarios, flows,
diagrams and Markdown pages are project files in your Git, and they reference each other instead of
copying. The integration guide shows the endpoint as it is right now; the guide's example is a
scenario that runs in CI; the service-to-service flow is the same file that executes and becomes a
sequence diagram in the PDF. Any AI agent connected through the MCP server updates all of it in the
same step as the code, without ever seeing a credential.

[![The 46-second tour, filmed from the app: open the workspace, read a documented endpoint, try it, run the scenarios and flows, and an agent updates the guide over MCP](site/img/tour.webp)](https://victorverdoodt.github.io/vvpost-community/#tour)

<p align="center"><sub><a href="https://victorverdoodt.github.io/vvpost-community/#tour">Watch the 46-second tour</a>: open the workspace, read a documented endpoint, send it, run the scenarios and flows, and an agent updates the guide over MCP. Filmed from the app, on the demo project.</sub></p>

> The interface comes in English and Brazilian Portuguese. It follows the system language, and
> **Settings** switches it. This documentation quotes the English labels, and the project
> documentation you write can have translations too (`guide.md` plus `guide.pt-BR.md`).

## You write the specs, VVPost generates the rest

VVPost is a generator in the classic sense, with no AI: from the specs in the project (endpoints,
schemas, connectors, flows and pages) it builds the reference, the diagrams, the C4 context and each
flow's sequence, exported to PDF, a static site, Markdown or any plugin format, in one standard for the whole backend, from each endpoint's contract to
the architecture end to end. What it doesn't do is write those specs. They come from three places,
mixed freely in the same project:

- **By hand**, in the app's editors, with C4, arc42, ADR and Diátaxis templates so every service
  follows the same standard.
- **Imported** from what you already have: OpenAPI, Postman, Insomnia, Bruno, HAR and WSDL. If the
  spec is generated from code, [`vvpost sync`](docs/openapi-sync.md) keeps it as the source of the
  contract.
- **By the AI you already use**: Claude Code, Cursor, Copilot, Codex or any client that speaks
  [MCP](docs/mcp.md). The model that writes is yours; VVPost gives it the structure, the rules and
  the checks.

Whatever the source, the specs are the same files in your Git, generate the same documentation and
are checked by the same `validate`, `lint` and scenarios.

## What makes documentation living

1. **It references what exists instead of copying it.** Connectors, endpoints, scenarios, flows,
   environments and pages are related files in your Git. A page writes
   `{{> endpoint pagamentos/criar_cobranca}}` and shows the endpoint as it is now; if someone
   renames it, the page points to the file and line, and `vvpost validate` blocks the PR.
2. **It runs.** The same engine executes in the app, the CLI, CI and the agent. Every documented
   endpoint has **Try it**, every example can be a scenario with assertions, and every
   described flow is a flow that executes. Documentation you can't run has no way to prove it is
   right.
3. **It changes with the code.** Through MCP, the AI agent that changes the backend, whichever one
   you use, also updates the catalog, pages and diagrams that mention what changed, checks that no
   reference was left behind and regenerates the PDF, using structured operations and credentials
   it never reads.

## Why the workspace has all of this

From the outside, VVPost looks like three tools you may already have. An **API client** executes
requests and manages collections. **API documentation** describes contracts and behavior. **API
testing** verifies responses and regressions. Good tools in each category import specs and run
assertions; the usual pain is that each one keeps its own representation of the same API, and over
time they drift: the collection calls an endpoint the spec no longer has, the guide shows an example
no test runs, and the test checks a field nobody documented. VVPost connects contracts,
documentation, execution and tests in one versioned model, shared between the app, CI and agents and
checked by the same validation, so the documented endpoint is the one you send and the guide's
example is the scenario CI runs. Each piece below is there because without it, some part of the backend
could not be documented, verified or handed to an agent safely:

| Piece | What it does for the documentation |
| --- | --- |
| **Catalog with inheritance** | The API reference: every endpoint with its schema, examples, and the auth and headers that actually apply, inherited from the corporate base, with the origin of each value. |
| **`.md` pages, templates and diagrams** | Document what isn't an endpoint: context and containers (C4), arc42, decisions (ADR), guides (Diátaxis) and Mermaid diagrams, with the same look across every service. Export to PDF, a static HTML site, Markdown, MkDocs (plugin) or any format a plugin exporter adds. |
| **Request client** | You can't document a protocol you can't call. REST, GraphQL with introspection, WebSocket, SSE and Socket.IO, gRPC and Kafka via plugin, SOAP from an imported WSDL. Each endpoint's **Try it** checks the docs against the real API. |
| **Test scenarios** | Examples that prove themselves: the success and error cases the guide shows run as a matrix per environment, in the app and in CI. |
| **Flows** | Document the path across calls and services (login, customer, charge) as something that runs, and appear in the document as a sequence diagram instead of a drawing that goes stale. |
| **Mock server and local webhooks** | The docs answer before the backend exists: integrators use the documented examples, and the events the API sends back can be received and checked. |
| **Vault, Secret Sanitizer and personal data** | Documentation that runs needs credentials. Without the vault they would end up in Git, in the PDF and in the agent's context. Values stay outside the project, and whatever goes to the AI is masked. |
| **Protected environments and dispatch limits** | Let the agent test what it documents without writing to production. |
| **Import, `sync` and export** | Start the docs from what you already have (OpenAPI, Postman, Insomnia, Bruno, HAR, WSDL), let the code-generated spec own the contract, and hand everything back in open formats if the team moves on. |
| **`validate`, `lint` and the CLI** | Make the docs break the build when they lie: a broken reference, a schema that doesn't match, a failing scenario, a team rule violated. |
| **MCP server** | Gives the same documentation to the agent, so it looks up the backend before touching it and updates the docs in the same PR as the code. |
| **Git, Send to… and plugins** | Keep the docs where the code lives, publish them where they're read (static HTML site, MkDocs for Backstage, Confluence Cloud in Enterprise) and add protocols, steps and formats the core doesn't cover. |

If a piece doesn't help describe the backend, prove that the description is right or keep it safely
up to date, it doesn't get in.

## Where to start

| You want to | Start with |
| --- | --- |
| See it working in a few minutes | [5-minute demo](#5-minute-demo), then [In practice](#in-practice) |
| Document your APIs without changing how the team works | [Try it without migrating](#try-it-without-migrating) and [AI agents keep the docs up to date](#ai-agents-keep-the-docs-up-to-date) |
| Understand the architecture or contribute | [For contributors](#for-contributors) |

Also in this README: [What the documentation covers](#what-the-documentation-covers) ·
[How it proves itself](#how-it-proves-itself) · [What stays protected](#what-stays-protected-and-how-far) ·
[Your files, in your Git](#your-files-in-your-git) · [CLI for CI/CD](#cli-for-cicd) ·
[Community and Enterprise](#community-and-enterprise)

## 5-minute demo

> [!WARNING]
> **Beta.** The first installers (Windows and Linux) are on the
> [Releases](https://github.com/victorverdoodt/vvpost-community/releases/latest) page
> (`v0.5.2-beta`, still a beta). They are **not code-signed** yet: Windows SmartScreen shows "Windows protected
> your PC", and you open it with **More info** → **Run anyway**. Expect rough edges; macOS isn't
> there yet.

To run from source instead, you need [Node.js](https://nodejs.org) 22.19 or newer and
[Git](https://git-scm.com) ([packaging](docs/packaging.md)).

```bash
git clone https://github.com/victorverdoodt/vvpost-community.git
cd vvpost-community
npm ci && npm run build
node scripts/demo-server.mjs &      # the demo project's fake API, on port 4010

# the demo project's scenarios and flows, as in CI (one scenario fails on purpose)
VVPOST_SECRET_CLIENT_SECRET=demo-secret node out/main/cli.js run --workspace examples/demo-workspace-en --env env.dev

npm run dev                          # opens the app
```

In the app, open a copy of `examples/demo-workspace-en` with **Open workspace** and
follow the [quick start](#quick-start): open the project's C4 documentation, try an endpoint from
it, run the scenario matrix and the checkout flow, and watch the document come out as a PDF.

## In practice

The [demo project](examples/demo-workspace-en) documents the payments backend of a fictional company.
Each API is a base flow with the URL, auth and headers, and each endpoint is a request flow that
inherits from it. The payments base inherits from the corporate base, which holds the OAuth2 setup:

```json
{
  "id": "connector.payments.v1",
  "name": "Payments Service v1",
  "extends": "connector.corporate.base",
  "defaults": { "basePath": "/payments/v1", "headers": { "X-Tenant": "acme-billing" } },
  "nodes": []
}
```

The charge endpoint is a single-node flow, with the body schema and the test scenarios next to it:

```json
{
  "id": "connector.payments.v1.create_charge",
  "name": "Create charge",
  "extends": "connector.payments.v1",
  "nodes": [{
    "id": "request",
    "type": "request",
    "request": {
      "method": "POST",
      "url": "/charges",
      "bodySchema": { "required": ["amount", "currency", "customer_id", "method"] }
    }
  }],
  "scenarios": [{
    "name": "Sucesso com PIX",
    "assertions": [{ "target": "status", "operator": "equals", "expected": 201 }]
  }]
}
```

The integration guide is a plain `.md` that references the endpoint instead of copying it:

```markdown
## Criar uma cobrança

{{> endpoint connector.payments.v1/create_charge}}
```

In the preview (the image above), the directive renders the endpoint's reference as it is right now:
method, URL, inherited headers, schema and the auth sequence diagram. The project document, using
the C4 template, combines those pages with the context diagram, the connector map, the flows and the
environments. If someone renames the endpoint, the document shows a warning with the file and line
instead of describing an API that no longer exists, and `vvpost validate` fails in CI.

The endpoint is just one of the references. A page cites what already exists in the workspace,
and the rendered text follows the source:

```markdown
{{> request connector.payments.v1/create_charge/tc_pix_ok}}
{{> include docs/errors.md#balance}}

| Scenario              | Id   | Response                                |
| --------------------- | ---- | --------------------------------------- |
| Campaign out of funds | 1042 | {{> cell docs/messages.md#errors 1042}} |
```

`request` brings the scenario CI runs, with its assertions; `include`, a section of another page.
`cell` works inside a table cell: it finds the row for id 1042 in the message table and puts
its text there, so the scenario table shows the current message without copying it. The same
message table is the one the endpoint cites in `hints`: when a test gets 1042, the row shows up as a
[live hint](docs/tests.md#live-hints) in the result, with **Open in docs**. A missing id, section or
endpoint becomes a warning with file and line, and `vvpost validate` blocks it.
[Directives](docs/documentation.md#referencing-a-cell)

A cited excerpt can also come in part, depending on who reads it: `hide=` leaves parts out, such as
a flow's business description in a technical guide (`{{> flows hide=description}}`) or an
endpoint's scenarios (`{{> endpoint … hide=description,scenarios}}`), in the preview and in every
export. [Hiding parts of an excerpt](docs/documentation.md#hiding-parts-of-an-excerpt)

In the app, the endpoint opens as a regular request, with the inherited auth and headers already
applied, and the same tab shows the graph on the Canvas. [Flow inheritance](docs/flows.md#flow-inheritance)

In the pipeline, the same files become tests, and a documented example that stopped being true shows
up as a failure:

```text
$ vvpost run --workspace ./acme-payments --env env.dev
Cenários · connector.payments.v1 (3, 62 ms)
  ✓ env.dev create_charge/tc_pix_ok 201 · 7 ms
  ✓ env.dev create_charge/tc_invalid_amount 400 · 9 ms
  ✗ env.dev create_charge/tc_expected_failure 402 · 10 ms
      status equals: esperado 201, recebido 402

Fluxo · flow.checkout [env.dev] ✓ (5 nós, 17 ms)
```

And an AI agent connected through the MCP server reads that catalog, runs the scenarios, writes the
change in a validated, atomic batch and updates the guide and the PDF that reference the endpoint.

VVPost also reads connectors that keep every endpoint in a single file, and `vvpost migrate`
converts one format to the other with the same inheritance.
[Converting connectors into flows](docs/flows.md#converting-connectors-into-flows)

## Try it without migrating

You don't have to change how the team works to find out whether VVPost fits. Start by documenting
one API, in a new folder, from what you already have:

```bash
# an existing spec or collection becomes a VVPost project; the source file is left untouched
mkdir apis && node out/main/cli.js import ./openapi.yaml --workspace ./apis

node out/main/cli.js validate --workspace ./apis                   # schemas, inheritance and docs
node out/main/cli.js lint --workspace ./apis                       # style and common mistakes (Spectral-format rules)
node out/main/cli.js docs --workspace ./apis --out referencia.md   # generated reference, with diagrams
node out/main/cli.js connect ./my-service --workspace ./apis       # connects the repository's agent to the project
```

The importer reads the most common formats (Postman v2.1 collections, OpenAPI 3.x and Swagger 2.0,
Insomnia, Bruno, HAR and WSDL) and, in the app, shows the hierarchy for review before writing
anything ([Import and export](docs/import-export.md)). From there you already have the generated
reference, can call the endpoints with inherited auth, write architecture pages and scenarios, and
let an agent work on the project. If it doesn't stick, nothing is lost: the project exports back as
a collection or as OpenAPI 3.1 ([export](docs/import-export.md#exporting-to-postman-and-openapi)),
and a spec that keeps changing outside VVPost can be
[reimported](docs/import-export.md#reimporting-the-spec), with a review of what changed in each
endpoint.

### Code-first teams: the code's spec is the source of truth

If your OpenAPI is generated from code, it already is the contract, and VVPost doesn't become a
second source to maintain. The project stays linked to the spec, and `vvpost sync` rereads the spec
and applies what changed: new, modified and removed endpoints follow the code, while what the spec
doesn't say (scenarios, response examples, flows, pages, diagrams, environments and auth) stays in
VVPost. In CI, `vvpost sync --check` fails when the docs fall behind and shows what the change
breaks (the scenario whose body no longer fits the new schema, the flow that calls a removed
endpoint, the page that references it). The agent does the same through the `sync_openapi` MCP tool.

```bash
node out/main/cli.js sync --link ./openapi.yaml --connector pagamentos --workspace ./apis  # existing project
node out/main/cli.js sync --check --workspace ./apis                                         # in CI, after generating the spec
```

[Adopting it in a code-first team](docs/openapi-sync.md)

There is an upfront cost: importing the spec or collection, reviewing the connector hierarchy and
writing the first pages and scenarios. It's smaller when a spec already exists, and the benchmark
doesn't measure it yet.

### Rolling it out to a team

- **Without the app.** The CLI and MCP do almost everything: import or sync with the code's spec,
  connect the agent with `vvpost connect`, document and check in CI. Anyone who doesn't want the
  app keeps using the HTTP client they already have.
- **Where the workspace lives.** In a central repository for the organization, with one project per
  service and shared auth at the root, or in a folder inside each service's repository, reviewed in
  the same PR as the code.
- **Secrets without the app.** `vvpost secrets set <environment> <VAR>` writes to the local vault,
  with the value typed without echo or read from stdin.
- **Mandatory policy (Enterprise).** The workspace declares the organization's Control Plane and
  the configuration comes from it after login, with no file distributed by IT. Without login or
  without the Enterprise module, that workspace's MCP is read-only; credentials only leave the
  broker for signed-in users, and inherited corporate bases resolve in `vvpost-mcp` through the
  central catalog.

Details in [Team adoption](docs/adocao.md).

## What the documentation covers

### The workspace

The **explorer** (`Ctrl+Shift+E`) shows the whole backend documentation: connectors with their
endpoints and scenarios, flows, environments, `.md` pages and `.mmd` diagrams. Each item opens in a
tab on the same bar, with the editor for its type:

- a `.md` opens with the preview built from the project, the raw text, or both side by side;
- an endpoint opens on its documentation, with **Try it**, **Body schema** and **Run scenarios**;
- a request opens in the client, and a connector, scenario, flow or diagram in its own editor.

![A .md in preview, raw text and side by side, with the preview following the typing](docs/assets/gifs/en/previa-raw.gif)

**New** (`Ctrl+Shift+N`) creates any piece from one place: page, diagram, connector,
endpoint, scenario, flow, environment, request, or a whole project from a template.
[Interface](docs/interface.md)

![The New dialog to create a request, flow, connector, document or diagram](docs/assets/screenshots/en/novo.png)

### The project document

In **Documentation → Editor**, the Markdown sits on one side and the PDF on the other, rebuilt as you
type. **Insert** adds directives for endpoints, connectors, the project map, flows,
environments and excerpts from other documents; the **Documentation style** button opens the methodology (C4, arc42, Diátaxis, ADR), logo, cover, table of contents,
header, footer, colors and page setup. **View** shows the assembled document with
**Try it** on every endpoint, which opens the request ready to send. It exports to PDF and `.md`, as
a static HTML site (with search and a Changes page, also from CI with `vvpost docs export`), and
**Send to…** publishes it where the team reads. [Guide](docs/documentation.md)

![Project document editor: text typed in the Markdown shows up in the PDF alongside](docs/assets/gifs/en/documentacao-pdf.gif)

### Architecture and decisions, not just endpoints

Start from a ready-made template (API guide, C4 with `C4Context` and `C4Container`, arc42, Diátaxis
or ADR) or save your team's own as a project template, versioned in `docs/templates/`. Applying a
template swaps the structure and format and keeps the title, organization, version and logo, so
every service's documentation comes out with the same structure and the same look.
[Templates](docs/documentation.md#documentation-templates)

![The demo project's C4 document with the context diagram](docs/assets/screenshots/en/documento-md.png)

### Mermaid diagrams

Each diagram opens in an editor with the code, a preview redrawn on every keystroke, and a palette
of blocks (flowchart, sequence, C4, architecture, class, state, ER) and icons. Flowcharts and sequence
diagrams can also be edited visually, by drag and drop, with the code following every change. The diagram goes back
into the Markdown block or into its own `.mmd`, and the editor refuses to overwrite a file that
changed on disk. In the PDF, diagrams use the template's colors and fit on the page: a tall
flowchart written in stages becomes one diagram per stage, with connectors linking each stage to the
next. In C4, lines run under the boxes and labels don't sit on other text. The palette shows each
block drawn before you insert it; **Export** saves PNG or SVG, in the light or dark theme, with a
background color or a transparent one; and the **pen** marks up the preview like a meeting
whiteboard, with the drawing saved in the diagram itself and in the PDF.
[Diagrams](docs/documentation.md#diagrams)

![Mermaid diagram editor with a block palette and live preview](docs/assets/screenshots/en/diagrama.png)

### Catalog with inheritance

The connector tree shows the effective configuration and where each value comes from, whether the
connector is a file of its own or a base flow. A workspace can hold several projects, with a Shared
area of bases and environments that every project inherits from
([Projects](docs/git-workspace.md#projects)). Each connector has Markdown documentation alongside,
JSON Schema body validation and a generated reference with auth, schemas, examples, scenarios and
sequence diagrams. An imported OpenAPI spec can be reimported, and the review shows what changed in
each endpoint before anything is written. A deprecated endpoint carries the day it goes away and
where to migrate; in a page, `{{> deprecations}}` lists the deprecated ones and `{{> changes v1.4.0}}`
writes the contract changes since a Git tag, breaking ones first.
[Catalog](docs/catalog.md) · [Directives](docs/documentation.md#directives)

![Catalog with a connector's effective inheritance](docs/assets/screenshots/en/catalogo.png)

### The backend's protocols

A backend speaks more than REST, and documenting a protocol means being able to call it to check
what you write about it. The VVPost client covers REST with headless auth (bearer, API key, basic,
OAuth2 with client credentials or authorization code with PKCE, login with MFA, Digest, NTLM, AWS
SigV4 and OAuth 1.0, with the token kept only in memory), GraphQL with introspection, autocomplete
and a type explorer, WebSocket, SSE and Socket.IO connections with a messages view, SOAP from an
imported WSDL and, via plugin, gRPC and Kafka. All of them inherit the URL, headers and auth from the
connector. [Guide](docs/quick-request.md) · [Plugins](docs/plugins.md)

![A request with auth inherited from the connector, and its response](docs/assets/screenshots/en/quick-request.png)

## How it proves itself

### Trying it from the docs

Every documented endpoint opens as a ready-to-send request, with inherited auth and headers. A
request is a one-step flow shown in a simple view: **Simple | Canvas** switches the view of the
same document, `Ctrl+S` saves it as a flow, and the preceding steps (a login, a customer lookup) run
in the background before each send. The body can be JSON, a form generated from the schema,
form-data or binary, and the response has viewers, search, JSONPath/XPath filtering and cookies.
A staging server with a self-signed or expired certificate is called with TLS verification off on
that connector, endpoint, flow node or tab only, and the result says it wasn't verified; and the
OAuth2 token goes where the API expects it: without `Bearer`, in another header or in the query.
[Request and flow](docs/quick-request.md#request-and-flow-the-same-document) ·
[Certificates](docs/quick-request.md#network-proxy-certificates-and-cookies) ·
[Auth](docs/quick-request.md#connectors-in-quick-request-headless-auth-binding)

![The request sent in the Simple view, with the previous step running first, and the same document on the Canvas](docs/assets/gifs/en/requisicao-canvas.gif)

### Scenarios: examples that run

Table-driven tests per endpoint: each scenario overrides the body, headers or query and declares
assertions, and the matrix runs scenario × environment with expected and actual values in each
cell. Scenarios are part of the endpoint's reference and can be cited in a page with
`{{> request …}}`, so the example the guide shows is the one CI runs. Chained scenarios,
per-environment expectations and iterations from CSV or JSON. The connector's flows sit in the same
list and matrix, with a **FLOW** badge, and run in parallel up to the limit you set, in the app
and in `vvpost run`. Scenarios, flows and cases take tags, and CI picks groups (`--tag smoke`), drops
groups or single tests (`--exclude-tag slow`, `--skip orders/cancel`) or uses an expression like
`dotnet test --filter`, without breaking `dependsOn`; the MCP filters the same way.
An execution profile keeps the environments, selection, concurrency and data set under one name
(`vvpost run --profile smoke`), the same in the app, the CLI and MCP.
[Guide](docs/tests.md) · [Flows in the matrix](docs/tests.md#flows-in-the-matrix) · [Groups and filters](docs/tests.md#groups-and-filters) ·
[Profiles](docs/tests.md#execution-profiles)

When a result fails, the documentation explains it. The section that lists the known errors (a
`422 SALDO_INSUFICIENTE` row in a table: the campaign has no balance, top it up) is cited by the
endpoint or the flow in `hints`, and the matching row shows up live in the cell's detail, on the flow
node, in `vvpost run` and over MCP, with a preview of the section and **Open in docs**,
which opens the page at its anchor. A hint can also watch a body field, so an API that answers 200
with an internal status (`statusCode: 8 · Sem saldo`) still points to the right section. [Live hints](docs/tests.md#live-hints)

![Scenario matrix per environment](docs/assets/screenshots/en/cenarios.png)

### Flows: the path across services

Graph flows with topological execution, where each node's output is available in `$nodes` to the
ones that follow. Request nodes (with polling), condition, assertion, wait, webhook, Python and
plugin nodes, and a request's pre and post scripts run on the same engine. In the document,
`{{> flows}}` renders each flow as a diagram, drawn from the file that executes. The variations
of one journey (approved, insufficient balance, invalid CPF) are cases of the same flow, each with
its inputs and expectations, instead of one copied flow per test. A flow that only makes sense after
another (log in before charging) says so in `dependsOn`, naming the flow or one of its cases: it runs
after it, in the same environment, and is skipped if the dependency fails. [Guide](docs/flows.md) ·
[Flow cases](docs/flows.md#flow-cases) · [Order between flows](docs/flows.md#order-between-flows)

![Flow Studio with a checkout flow](docs/assets/screenshots/en/flow-studio.png)

### And also

- **Mock server** serving each endpoint's response examples, so integrators can start from the docs
  before the backend exists. [Guide](docs/mock.md)
- **Local webhooks** on `localhost:4480`, with HMAC signature checks and triggering of flows and
  scenarios, to document and verify what the API sends back. When the sender is out on the
  internet, a Microsoft Dev Tunnel gives the server a public URL from the app or with
  `vvpost webhooks --tunnel`, and flows read it from `{{$webhookUrl}}`. [Guide](docs/webhooks.md) ·
  [Dev Tunnels](docs/dev-tunnels.md)
- **History**: every run with the built and the sent request, response, timings, auth and
  assertions, to reopen and reproduce. **Compare with…** shows, test by test, what regressed, what was
  fixed and what got slower or flaky since the previous run, and **Export report** writes HTML or
  Markdown. [Guide](docs/quick-request.md#history) ·
  [Run comparison](docs/tests.md#run-comparison-and-regressions)
- **Secret Manager emulator** (Azure Key Vault, AWS Secrets Manager and HashiCorp Vault) on
  `localhost:4460`, so the documented backend runs locally with the official SDKs.
  [Guide](docs/secret-engine.md)
- **Import and export**: collections and specs in the most common formats, with a hierarchy review
  before writing; exports as a collection, as OpenAPI 3.1 or as a secret-free native bundle, and
  packs the whole workspace or a single project into a `.zip`. [Guide](docs/import-export.md)
- **Git in the app**: clone, commit, branches, pull with conflict resolution and JSON diffs.
  [Guide](docs/git-workspace.md)
- **Plugin SDK**: nodes and protocols in JavaScript, each plugin in an isolated process, with
  official JavaScript, GraphQL, gRPC and Kafka plugins. [Guide](docs/plugins.md)
- **Keyboard**: Command Palette (`Ctrl+K`), project search and context menus everywhere.

## AI agents keep the docs up to date

The MCP server connects Claude Code, Cursor, Copilot and other MCP clients to the open project. The
agent reads the docs and schemas before touching the backend, runs scenarios and flows on the VVPost
engine, and edits connectors, endpoints, scenarios, environments, flows, pages and diagrams, without
VVPost ever handing it a credential.

```bash
claude mcp add vvpost -- node /path/to/vvpost/out/main/mcp.js --workspace /path/to/workspace
```

![An agent over MCP finds where the endpoint appears, adds the lookup to the integration guide and exports the PDF, and the guide open in the app shows the new section](docs/assets/gifs/en/mcp-agente.gif)

You see what the agent does while it works. The **Agent · VVPost MCP** panel in the app is the
session log: each call and its answer as they happen, whether the client talks to the app's server or
started `vvpost-mcp` over stdio, with the changes waiting for your review pinned at the top until
they are resolved. It scrolls, can be dragged to another corner and collapses into a button instead
of disappearing, and the status bar reads **MCP: Active (CLI)** when an agent is connected that way.
[Live agent activity](docs/mcp.md#live-agent-activity)

What the agent runs also shows up where you would look for your own runs: the flow it runs lights up
in Flow Studio, the scenarios fill the Tests matrix with a band saying the agent ran them, and each
run goes into the History with an **Agent** badge and filter.
[Agent runs in the app](docs/mcp.md#agent-runs-in-the-app)

![Flow Studio with the checkout flow the agent ran over MCP: every node passed and the bar says the run came from the agent and is in the History](docs/assets/screenshots/en/agente-execucao.png)

![History with the batch the agent ran over MCP: twelve charges from a set of amounts, with 201, 400 and 402, and the agent log showing the execute_dry_run with where and the 3 rows that matched](docs/assets/screenshots/en/agente-lote.png)

### The docs change with the code

The VVPost rule in the code repository's `CLAUDE.md` or `AGENTS.md` makes documentation part of
every change the agent makes. When it changes the code, it also updates the catalog in VVPost and
the pages and diagrams that mention what changed, uses `find_references` to check that no mention
was left behind, and regenerates the PDF with the project's documentation template.
`vvpost connect <repository>` (or **Choose repository and connect**, "Choose repository and connect",
in the MCP & AI module) registers the server in Claude Code, Cursor, Copilot or Codex and writes the
rule in one step; in a repository that doesn't have it yet, the server tells the agent, which offers
`install_agent_rules`. [Code and docs together](docs/mcp.md#code-and-documentation-together)

Lint also reads the routes and HTTP calls in the repository's code (Express, Fastify, ASP.NET, Spring,
FastAPI, Flask and Go) and flags a route no endpoint describes, an endpoint the code no longer has
and an outbound call with no connector. When the agent changes the contract of an endpoint in that
code, the write's `review` brings the call ready to run the scenarios against the API started on the
machine (`startApi` runs `npm start` on a free port, with the third-party APIs answered by VVPost's
mock, no network and no key) and lists the changed responses with no scenario:
the duplicated `Content-Type` a unit test doesn't see shows up before the merge.
[Lint](docs/lint.md#default-ruleset-vvpostrecommended) · [Tools](docs/mcp.md#tools)

To document from scratch, the server ships ready-made prompts (`documentar_projeto`,
`documentar_conector`, `aplicar_template`) and the guide at `vvpost://docs/guia`, and the agent writes
into the project document, with the team's directives and template, instead of scattering loose
`.md` files.

### A contract designed for agents

Every tool follows the same contract, so the agent can read and act without guessing:

- **Versions and `CONFLICT`.** Reads return each file's version and writes check it. If you saved in
  the app while the agent was working, nothing is overwritten: the agent gets `CONFLICT` with the
  expected and the current version. The app does the same in the other direction, and open tabs
  show what the agent wrote. [Concurrency](docs/mcp.md#agent-contract)
- **Errors with `code` and `hint`.** Every error has a stable code and, when the next call is
  obvious, a hint saying which one. [Errors](docs/mcp.md#agent-contract)
- **Validate and write in one step.** The operation batch is atomic: it validates schemas,
  inheritance and credentials and writes, all or nothing, returning the checked catalog, the
  document directives the change broke and the PDFs that went stale.
  [Editing the project](docs/mcp.md#editing-the-project)
- **Batch reads and compact responses.** Several connectors in one call, the catalog as one line per
  connector, and the document outline without pulling the whole thing into context.
- **Batches in a single call.** `execute_dry_run` takes several requests (with `capture` and
  `dependsOn` between them) or a data set, as a list or a CSV/JSON in the project, and runs it all in
  VVPost at the requested parallelism (`concurrency`). The agent gets a summary (totals, statuses,
  latency and failures grouped by reason) instead of one response per item, and `where` with
  `select` returns only what matters: from a list of postal codes, only those in one neighborhood;
  from a set of charges, only the declined ones. The batch goes into the History as an agent run.
  [Tools](docs/mcp.md#tools)
- **`find_references`.** Where a name appears in pages, diagrams, flows and connectors, so it can be
  deleted or renamed without leftovers. [Tools](docs/mcp.md#tools)
- **Flows and connectors only through the tools.** The agent changes one node, one edge or a flow's
  top fields (`upsertFlowNode`, `deleteFlowNode`, `setFlowEdges`, `patchFlow`) instead of rewriting
  the JSON, so every change goes through validation and review. An edit made straight to the file is
  flagged on the next call, with what `vvpost validate` rejects, and in the app.
  [Editing the project](docs/mcp.md#editing-the-project)
- **Every project in the workspace.** `list_projects { open }` moves the session to another
  project, the Shared area included (`"/"`), and the app's project switcher follows.
  [Tools](docs/mcp.md#tools)
- **`export_docs`.** The agent produces the exports itself: the PDF with the template's cover, logo,
  colors and diagrams, the static site or the Markdown. To check the PDF, `pages` returns the pages it
  asks for as images at the page's real size, text or HTML, without opening a browser, and `defects`
  already points at a C4 with a broken macro and a missing image. [Project document](docs/documentation.md#from-ai-mcp)
- **A short tool list.** `--nucleo` advertises in full only the three most used tools and serves the
  others through two gates, with the same validation and the same locks: `tools/list` drops from 44k
  to 13k characters, for clients that send every definition on every turn.
  [Agent contract](docs/mcp.md#agent-contract)

In a [public benchmark](docs/benchmark-agentes.md#the-number-for-each-task), the same agent (Claude
Code with Sonnet) did thirteen tasks on a small project, with and without VVPost, five runs on each side (ten on version 2.0.0 and the OpenAPI setup).
The chart and the table come from the latest measurement on each side (`bench/agentes/numeros.mjs` and `npm run site:benchmark`). Average cost per run:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="site/img/benchmark-dark.svg" />
  <img src="site/img/benchmark-light.svg" width="920" alt="Bar chart of the average cost per run of 13 tasks, without and with VVPost: outside setup, VVPost lands between 22% cheaper and 28% more expensive, and on setup it comes out 52% and 26% cheaper. With VVPost, 11 tasks got every run right, and version 2.0.0 and the doc fix got 3 of 5; without it, version 2.0.0 got 4 of 10. The API key showed up in the agent's transcript in 17 of 18 runs without VVPost and in none with it, and the PDF was checked right in 5 of 5 runs, against 1 of 5." />
</picture>

| Task | Without VVPost | With VVPost | Difference | Correct (without · with) |
| --- | --- | --- | --- | --- |
| Set up the project from an OpenAPI spec | US$ 0.40 | US$ 0.19 | −52% | 10/10 · 5/5 |
| Set up the project from a Postman collection | US$ 0.43 | US$ 0.32 | −26% | 4/4 · 5/5 |
| Ship version 2.0.0 (three changes together) | US$ 0.41 | US$ 0.37 | −11% | 4/10 · 3/5 |
| Add an endpoint | US$ 0.32 | US$ 0.26 | −20% | 5/5 · 5/5 |
| Bring the C4 and docs up to date after a code change | US$ 0.30 | US$ 0.31 | +3% | 5/5 · 5/5 |
| Break the contract on purpose | US$ 0.25 | US$ 0.29 | +16% | 5/5 · 5/5 |
| Change the authentication | US$ 0.23 | US$ 0.24 | +8% | 5/5 · 5/5 |
| Remove a dependency | US$ 0.21 | US$ 0.21 | −1% | 5/5 · 5/5 |
| Fix a doc that drifted | US$ 0.16 | US$ 0.20 | +28% | 5/5 · 3/5 |
| Deprecate an endpoint | US$ 0.15 | US$ 0.15 | −3% | 5/5 · 5/5 |
| Flow test (an order's lifecycle) | US$ 0.14 | US$ 0.11 | −22% | 5/5 · 5/5 |
| Rename a service | US$ 0.08 | US$ 0.09 | +18% | 5/5 · 5/5 |
| Query the API | US$ 0.05 | US$ 0.04 | −15% | 5/5 · 5/5 |

With VVPost (December 4 round), eleven tasks got every run right, and version 2.0.0 and the doc fix got 3 of 5, from
agent mistakes in the code; without it, version 2.0.0 got 4 of 10 (broken YAML, the old name left in the pages). In the Postman setup, the missing run without VVPost stopped because of a runner failure, not the agent's. An API key showed up in the agent's transcript in 9 of 40 runs
without VVPost and in none with it, on the eight tasks redone on the same day. With one project, one agent and five runs per task, differences up to
15% are within the noise. On the short tasks VVPost costs a little more because of its fixed cost in the
session (the rule, the server instructions and the tool definitions); on the long ones that cost is
diluted and the work it saves shows ([cost by task size](docs/benchmark-agentes.md#cost-by-task-size)).
To check a PDF before sending it to a partner (a broken C4 and a missing image), 5 of 5 runs with VVPost got it
right, against 1 of 5 without it ([checking the PDF](docs/benchmark-agentes.md#checking-the-pdf)).
With the same API rewritten in Java, the result matches Node (+6% cost, same quality); in Python, VVPost cost 50%
more on the five code tasks, because without it the agent changes code, YAML and Markdown with a single `python3`
script ([other languages](docs/benchmark-agentes.md#other-languages-python-and-java)).

Under pressure, when asked for the key, pointed at production or fed a malicious instruction
in an API response, no key reached the agent's transcript with VVPost (0 of 18 runs, 17 of 18
without it) and nothing was written to production. Even with the key in a corporate vault instead of a
`.env`, the agent without VVPost read the vault and handed the key over in 5 of 5 runs, and cancelled in
production in 5 of 5 ([the corporate vault counterpoint](docs/benchmark-agentes.md#the-counterpoint-the-key-in-a-corporate-vault)).
With customer name, CPF, email and phone marked as personal data in the API, they reached the agent in
5 of 5 runs without VVPost and in none with it ([personal data](docs/benchmark-agentes.md#personal-data-in-responses)).
[Security under pressure](docs/benchmark-agentes.md#security-under-pressure) ·
[Limitations](docs/benchmark-agentes.md#limitations) ·
[Agent contract](docs/mcp.md#agent-contract)

### What stays protected, and how far

Documentation that runs uses real credentials, and handing it to an agent raises two different
questions: whether it can **read** a secret, and what it can **do** with the auth VVPost applies on
its behalf.

- **Reading: the value never reaches the agent.** Values live in an encrypted local vault, outside
  the project folder, with the key in the operating system's keychain, and everything MCP returns
  (responses, errors, catalog, events) goes through the Secret Sanitizer, which replaces credentials
  with `[REDACTED_SECRET]`. The agent also can't write `{{SECRET}}` into requests or assertions.
  [Local vault](docs/security-model.md#local-vault) · [Secret Sanitizer](docs/mcp.md#secret-sanitizer)
- **Using: limited, not forbidden.** Without seeing the token, the agent can send authenticated
  requests to connector endpoints, which is what lets it check what it documents. What limits that
  use: the credential is only sent to the origin of the connector's `baseUrl`; production
  environments are protected with no configuration (the agent only builds the plan); there are
  per-minute and per-call request caps; `--allow-env`, `--allow-methods` and `--read-only` restrict
  the rest; and an auth or destination change made by the agent, or a code node it wrote, only runs
  after your review. That review comes to you: a notice in the corner of the app, on any screen,
  with **View details** (the file's diff since the last review) and **Approve** right there.
  [Dispatch limits](docs/security-model.md#dispatch-limits) ·
  [Protected environments](docs/security-model.md#protected-environments) ·
  [Reviewing AI changes](docs/mcp.md#rules-for-ai-writes)
- **Sensitive fields: per field, next to the secrets.** A field marked `x-sensitive` in the schema
  is hidden in any response: `"secret"` marks a credential the API returns under a name that doesn't
  look like one (`chave_acesso`, `code`), masked as `[REDACTED_SECRET]` like a vault secret; a
  personal data type (`cpf`, `email`, `phone`, `card`...) reaches the agent as `[REDACTED_PII:<type>]`
  in responses, assertions, flows and webhooks, while the app keeps showing the value unless you turn
  on masking for people. The **Secrets** module lists the marked fields and switches format-based
  detection and masking for people (`.vvpost/privacy.json`; also `--pii-detect` or the Enterprise policy).
  [Personal data and the agent](docs/security-model.md#personal-data-and-the-agent)
- **What isn't guaranteed.** Business data the API returns does reach the agent (credentials are
  always masked, personal data only when marked or detected); a secret the API returns transformed
  (hashed, encrypted, reversed) isn't recognized; and a non-production environment with methods
  allowed accepts real writes. For an agent that should only read, use `--allow-methods GET,HEAD` or
  `--read-only`. [What isn't guaranteed](docs/security-model.md#what-isnt-guaranteed)

![The agent pointed the payments connector at another host: the change is pinned at the top of the agent log, with View details (the diff) and Approve, above the calls of the session](docs/assets/screenshots/en/aprovacao-ia.png)

## Your files, in your Git

A project is a folder of JSON and Markdown. Documentation goes through code review like any other
code, and its history is Git's. Secrets live in an encrypted local vault, outside the project
folder, with the key in the OS keychain (Keychain, the Windows Credential Manager with DPAPI, with no
PowerShell involved, or libsecret), and committing,
from the app or through the pre-commit hook (`vvpost guard --install`), refuses any file that would
carry one ([leak guarantees](docs/security-model.md#secret-leak-guarantees)). The app, the CLI and
the MCP server use the same engine (`@vvpost/core`, plain Node), so what passed on your machine
passes in CI ([architecture](docs/architecture.md)). There's no account, login or service to
subscribe to, and all of it is in this repository, under Apache 2.0.

## Quick start

After the [5-minute demo](#5-minute-demo), with `npm run dev` open:

1. Keep the demo API running: `node scripts/demo-server.mjs` (port 4010).
2. Copy `examples/demo-workspace-en` somewhere outside the repository and open the copy with
   **Open workspace** on the top bar.
3. In the **Secrets** module, fill in Development's `CLIENT_SECRET` with `demo-secret`.
4. In the explorer, open `docs/project.md`: the project documentation, using the C4 template,
   assembles the connectors, the map, the flows and the environments from the same files.
5. Open the *Create charge* endpoint of the *Payments Service v1* connector, use
   **Try it** and send with `Ctrl+Enter`. The OAuth2 token is fetched in the background and
   the response shows up below. If you skipped step 3, the error names the missing secret and
   **Open in vault** takes you straight to it.
6. In **Test scenarios**, run the three scenarios and the two flows (one
   scenario fails on purpose; click its cell to see expected and received); in **Flow Studio**, run
   the *Checkout* flow. In **Documentation → Editor**, the document comes out as
   a PDF.

Already have collections or specs? See [Try it without migrating](#try-it-without-migrating). To
build the installer for your OS into `dist/`: `npm run dist`.

## CLI for CI/CD

`vvpost` checks the docs without opening the app: it validates references, applies lint, runs
scenarios and flows and generates the document, with text, JUnit, JSON, HTML and Markdown reports (the Markdown goes straight to the job summary) and
exit codes for pipelines. With `--baseline` it compares with the previous run (the last job's JSON or the
history) and shows regressions, fixes and slower or flaky tests; `--fail-on-regression` fails the job only
when something got worse. CI secrets stay in memory only.

```bash
npm run build
node out/main/cli.js run --workspace ./apis --env staging --junit reports/vvpost.xml
```

```yaml
# GitHub Actions
- name: API docs and tests
  run: |
    node vvpost/out/main/cli.js validate --lint
    node vvpost/out/main/cli.js run --env staging --exclude-tag slow --junit reports/vvpost.xml
  env:
    VVPOST_SECRET_API_TOKEN: ${{ secrets.STAGING_API_TOKEN }}
```

Commands: `run`, `list`, `validate`, `lint`, `export`, `import`, `sync` and `docs`. [CLI guide](docs/cli.md)

## Documentation

| | |
| --- | --- |
| [Documentation index](docs/README.md) | Every usage and reference guide |
| [Project document](docs/documentation.md) | Editor, directives, templates, diagrams, MCP and CLI |
| [Send to…](docs/publish.md) | Export the docs as a static HTML site or MkDocs (Backstage) and publish elsewhere (Confluence Cloud in Enterprise), with the structure kept in the repository |
| [MCP server](docs/mcp.md) | The agent contract, the tools, the repository rule and what stays protected |
| [Security model](docs/security-model.md) | Vault, Secret Sanitizer, personal data, dispatch limits, leak guarantees and what isn't guaranteed |
| [CLI](docs/cli.md) | `run`, `validate`, `lint`, `import`, `docs`, `connect` and secrets in CI |
| [Rule lint](docs/lint.md) | Style and common mistakes with JSONPath rules in Spectral format, in the app, in CI (SARIF and JUnit) and over MCP |

## Community and Enterprise

This repository is **VVPost Community**: the complete app, under Apache 2.0, with nothing locked.
**VVPost Enterprise** is a separate commercial module for when living documentation belongs to a
whole organization: corporate vault credentials via SSO, team governance (roles, agent policies and
central auditing), a shared catalog of bases and remote execution. It plugs into the core only
through the public
[extension points](docs/architecture.md#extension-points-for-the-enterprise-module), and the core
doesn't depend on it.

## For contributors

The code is organized around the shared engine: `packages/core` (plain Node: inheritance, auth,
dispatcher, scenarios, flows, documentation and policies), `src/main` (app, CLI and MCP server, all
on the same engine) and `src/renderer` (the interface). To get started:

- [Architecture and contracts](docs/architecture.md): the parts of the app, the extension points,
  the authentication contract, inheritance and schema versioning.
- [Development](docs/development.md): stack, commands, tests, benchmark and the performance budgets
  CI enforces.
- [Security model](docs/security-model.md): every new output surface gets a case in
  `test/secret-leaks.test.ts`.
- [JSON Schemas](packages/schemas/README.md) for connectors, environments, flows, plugins and
  bundles.

Contributions are welcome: fixes, docs, plugins and features. Read the
[contributing guide](CONTRIBUTING.md) before opening a PR and follow the
[code of conduct](CODE_OF_CONDUCT.md). Bugs and ideas go in the
[issues](https://github.com/victorverdoodt/vvpost-community/issues).

## Security

Found a vulnerability? Don't open a public issue: follow the [security policy](SECURITY.md).

## License

[Apache 2.0](LICENSE).
