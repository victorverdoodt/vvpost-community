**English** · [Português](documentation.pt-BR.md)

# Project document (documentation editor)

VVPost assembles the whole project's documentation into a single document, in the visual standard
the team defines: logo, cover, table of contents, header, footer, colors, fonts and page setup.
The text is Markdown, and excerpts from the project (endpoints, connectors, map, flows,
environments) and from other Markdown files come in through directives, always up to date. The
document comes out of the app (view and PDF), the CLI (`vvpost docs`) and MCP (`generate_docs`).

The document is generated, without AI: VVPost doesn't write pages or invent content. The text is
what you, an import or your AI agent wrote; VVPost generates the rest from the project (reference,
diagrams, map, flows), applies the template and checks that every reference still exists.

![The C4 project document, opened as .md in preview, raw text and side by side](assets/gifs/en/previa-raw.gif)

## Files

| File | What it holds |
| --- | --- |
| `vvpost.docs.json` | The template: `title`, `subtitle`, `organization`, `version`, `logo` (an image in the workspace), `cover`, `toc`, `numberHeadings`, `theme` (colors and fonts, or `theme.tokens` to read them from the [brand tokens](brand.md#in-the-documentation-and-the-pdf)), `page` (size, orientation, margins), `header` and `footer` (left, center, right and logo), `design` (stylesheet, fonts, cover and frame: [custom design](#custom-design-and-the-paged-view)), `methodology` (the name of the last template applied, for display only). The `docs` schema in [packages/schemas](../packages/schemas/README.md). |
| `docs/projeto.md` | The source document (or the file in the template's `source`). |
| `docs/**.md` | Project-level pages (overview, architecture, guides, decisions) that the document includes. |
| `*.doc-template.vvpost.json` | The project's documentation templates. |

Header and footer accept `{{title}}`, `{{subtitle}}`, `{{organization}}`, `{{version}}`,
`{{date}}`, `{{project}}`, `{{page}}` and `{{pages}}`.

## Directives

A line on its own, outside a code block, becomes an excerpt:

| Directive | Excerpt |
| --- | --- |
| `{{> summary}}` | Project summary (connectors, endpoints, flows, environments). |
| `{{> map}}` | Project map in Mermaid. Past 12 endpoints, the map shows the count per connector and the endpoints go in one diagram per connector, of up to 10. |
| `{{> c4}}` | A C4 context diagram generated from the catalog: the project, the connectors (inside the base connector's boundary) and the flows that call each one, plus the database and queues of the code ([backend facts](#backend-facts)). |
| `{{> c4 containers}}` | The C4 container diagram assembled from the code ([C4 levels from the code](#c4-levels-from-the-code)): the compose services and Dockerfiles, the databases and queues, the catalog API each one exposes and the APIs each one calls. |
| `{{> c4 components <folder>}}` | The C4 component diagram of a code folder: each area (the same as `{{> codemap}}`) with its routes, tables and background jobs, who uses whom, and the database and APIs each area uses. |
| `{{> environments}}`, `{{> variables}}` | Environments and variables per environment (secrets by name only). |
| `{{> flows}}` | The flows with their diagrams. |
| `{{> reference}}` | The whole generated reference (every connector). |
| `{{> issues}}` | Workspace warnings (ignored files, broken inheritance). |
| `{{> deprecations}}` | The deprecated endpoints (`deprecated`), with the day each goes offline (`sunset`, `YYYY-MM-DD`) and where to migrate (`successor`: `<connector>/<endpoint>` or a URL). The `{{> endpoint}}` block shows the same. |
| `{{> changes <version>}}` | Contract changes since a Git version (a tag or a commit), taken from the catalog at both points: breaking changes first (removed endpoint, changed method or path, new required body field, field gone from a response or with another type, a response's `Content-Type`, auth now required, changed base URL), then the rest (new endpoint, deprecated, new response field). The release note never forgets a break. |
| `{{> connector <id>}}` | A connector with its endpoints. |
| `{{> endpoint <connector>/<endpoint>}}` | An endpoint. |
| `{{> request <connector>/<endpoint>/<scenario>}}` | A request (scenario). |
| `{{> schema <database>[/<table>]}}` | A database schema kept in `databases/<database>.schema.json`: the ER diagram (Mermaid) of the whole database or of one schema, or a table with its columns and the tables linked to it (see [Databases](databases.md#the-schema)). |
| `{{> query <database>/<query>}}` | A saved database query: the SQL as stored in the file, the parameters with their saved values, the `{{VAR}}` variables and whether it reads or writes. In the documentation view, **Try it** next to it opens the query in the editor (see [Databases](databases.md)). |
| `{{> include <file.md>#<section>}}` | Another Markdown file in the workspace, whole or one section (by heading or `{#id}`). Includes nest up to 8 levels; cycles are errors. |
| `{{> cell <file.md>#<section> <key> [column]}}` | The text of a table row by its key, mid-line and inside another table (see [Referencing a cell](#referencing-a-cell)). |
| `{{> value <file.json>#<path> [format]}}` | A value from a JSON file in the repository (relative to its root), mid-line, in a table or in a heading: the budget in `perf-budgets.json`, the Node version in `engines`. The path uses dots (`installerMB.exeMax`, a key with a dot or slash in brackets: `devDependencies["@vvpost/core"]`); the format is `raw` (default), `major` (`^44.9.0` → 44), `version` (`>=22.19` → 22.19), `number` or `pt` (a number formatted in English or Portuguese). A missing file or key is an error with the line. |
| `{{> table <file.json>#<path>}}` | A table from a JSON file in the repository, on its own line: a list of lists (the first is the header) or a list of objects (the keys are the header). Each cell goes in as text, with `\|` escaped. For a table a script computes, such as the agent benchmark numbers (`bench/agentes/numeros.tabela.json`). |
| `{{> diagram <file.mmd>}}` | A Mermaid diagram stored in its own file (`docs/diagramas/*.mmd`), editable in the diagram editor. |
| `{{> widget <docs/widgets/file.html> [key=value ...] [data=<file.json>#<path>]}}` | A [live block](#live-blocks): HTML and JavaScript from an extension in `docs/widgets/`, running isolated on the page, with the parameters and a JSON file from the repository. |
| `{{> codemap <folder>}}` | The code map: one line per area (each folder inside `<folder>`, relative to the repository root) with its code files, in the format ``- Area: `A.cs`, `B.cs` ``. It never goes stale; a hand-written copy (in `AGENTS.md`, for example) carries `<!-- vvpost:codemap <folder> -->` right above the lines, and the `doc-code-map` lint checks it. |
| `{{> facts <kind> [prefix]}}` | The [backend facts](#backend-facts) of one kind, read from the code: tables, migrations, configuration keys, queues, jobs, permissions, databases, dependencies, error codes or a kind the project declared, with the detail and the file. The prefix filters by the start of the name (`{{> facts config Features}}`). |
| `{{> events [channels\|messages\|events\|webhooks]}}` | The [messaging](#messaging-and-asyncapi) read from the code and the IaC: each channel with who publishes, who consumes, the messages and the resource that creates it; each message's fields, the domain events and the webhooks fired. |
| `{{> security [summary]}}` | Security review |
| `{{> access [prefix]}}` | The [access per route](#access-per-route): the authentication schemes and one row per route with what it requires, with one column per role. The prefix filters by the start of the path. |
| `{{> integrations [prefix]}}` | The [external integrations](#external-integrations) read from the code: each typed HTTP client and SDK with its technology, base (configuration key or host) and the catalog connector that describes the API. |
| `{{> jobs [prefix]}}` | The [jobs and when they run](#scheduling): the interval or cron from the code and from the IaC that triggers each one, readable and with the time zone. |
| `{{> flags [prefix]}}` | The [feature flags](#feature-flags) the code reads, with the value (on, off, conditional) in each environment. |
| `{{> limits [rate-limit\|cache]}}` | The [rate limit policies and caches](#cache-and-rate-limits), with the requests and window, the time to live and the routes that ask for each one. |
| `{{> observability [metrics\|spans\|logs\|alerts\|dashboards\|slos]}}` | The [observability](#observability) read from the code and the configuration: metrics, spans, structured log events, Prometheus alerts, Grafana dashboards and SLOs. |
| `{{> errors [prefix]}}` / `{{> states [prefix]}}` | The [error codes and domain states](#errors-and-domain-states), with the catalog responses that show them. |
| `{{> req <id>}}` | A [requirement](#requirements): its title, statement and the scenarios and flows that prove it, or a note that nothing proves it yet. |
| `{{> pages type=<type> [key=value ...]}}` | A table of the pages whose [header](#page-header-and-inheritance) matches the filters, such as the accepted ADRs or the requirements no test proves ([listing pages](#listing-pages-by-header)). |
| `{{> tokens <group>}}` | The [brand](brand.md) tokens (all of them, or just a group such as `color`), with the value in each mode and the description. |
| `{{> contrast}}` | The [brand](brand.md) contrast pairs in each mode, with the WCAG ratio and whether they pass. |

The excerpt's headings come in one level below the heading the directive sits under. A directive
with an error shows up in the document as a warning with file and line, and the editor lists the
diagnostics.

### Hiding parts of an excerpt

The catalog excerpts (`summary`, `map`, `c4`, `environments`, `variables`, `flows`, `reference`,
`issues`, `connector`, `endpoint` and `request`) take `hide=` at the end to leave parts out, several
separated by commas. It's for when the excerpt carries something that doesn't belong in this
document, such as a flow description written for the business team in a technical guide:

```markdown
{{> flows hide=description}}
{{> endpoint billing/charge hide=description,scenarios}}
```

| Part | What it hides |
| --- | --- |
| `description` | Descriptions of the connector, the endpoint, the scenarios, the flows and the variables. |
| `docs` | The documentation written in the connector's Markdown (overview and `{#endpointId}` sections). |
| `diagrams` | Generated diagrams (inheritance, auth, sequence, map, C4, flows). |
| `endpoints` | The endpoints inside a connector (the table and their sections). |
| `scenarios` | The endpoint's requests (test scenarios). |
| `flows` | The flows that use the endpoint. |

It holds in the preview and in every export (PDF, `.md`, site), since they all come from the same
assembled document. Without `hide=` the excerpt is whole, as before. An unknown part, or `hide=` on
a directive that isn't a catalog excerpt (`include`, `diagram`...), is an error on that line. The
editor's autocomplete offers `hide=` after the argument and the parts after the `=`.

### Referencing a cell

To cite, in a scenario table, the text of a message that lives in another table (the error table,
the same one [hints](tests.md) use) without copying it:

```markdown
| Scenario | Id | Response |
| --- | --- | --- |
| Value above the cap | 1042 | {{> cell docs/messages.md#errors 1042}} |
```

The row is the one with a cell equal to the key, or starting with it and a separator
(`1042 - Insufficient balance`); the text is the column right after the key, or the column named
at the end (`{{> cell docs/messages.md#errors 1042 When}}`). Quote keys with spaces. `#section`
alone looks in the same page. Unlike the other directives, `cell` works mid-line; inside inline
code it is left as is. Preview, PDF and site show the current text: when the source table
changes, the preview rebuilds. A missing key, column or section is an error with the line and a
warning inside the cell itself. In the editor, hovering shows the text and `Ctrl+click` opens the
source table.

### Backend facts

VVPost reads from the code, without running anything, the objects a backend's documentation usually cites, each with a
stable name:

| Kind | What it is | Where it comes from |
| --- | --- | --- |
| `table` | Table | EF Core (`ToTable`, `[Table]` and the migrations snapshot), JPA, TypeORM, SQLAlchemy, Django, Sequelize, Prisma, Rails (`create_table`, `self.table_name`, the whole `structure.sql`) and `CREATE TABLE`; and the real database's, from the schema saved in `databases/` ([Databases](databases.md#the-schema)) |
| `view` | Database view | The schema saved in `databases/` (outside the `public` schema, with the schema: `relatorios.vendas`) |
| `column` | Database column, `<table>.<column>`, with its type | The schema saved in `databases/` |
| `migration` | Migration, with the tables it creates | Files in migrations folders (EF Core, Alembic, Knex, Rails, Flyway) |
| `config` | Configuration key (only the name, never the value) | `cfg["Smtp:Host"]`, `GetValue`, `GetSection`, `process.env` and `env.X`, Ruby's `ENV['X']` and `ENV.fetch`, `os.getenv`, `@Value`, `appsettings*.json`, `application.properties`, `.env.example` |
| `queue` | Queue or topic, with its consumer | .NET consumer with the queue name or the type (`IConsumer<OrderCreated>`), RabbitMQ, Kafka, BullMQ, MassTransit, Azure Service Bus, DotNetCore.CAP (`[CapSubscribe]`) and the worker that reads the table outbox and dispatches it (a `Where`/`find`/`SELECT` read with a publish in the same file) |
| `publish` | Queue, topic or exchange the code publishes to, with the technology and the message type | The consumer's constant (`db.Enfileirar(TrabalhoEmail.Nome, new Email(...))`), MassTransit and NServiceBus (`Publish<T>`), RabbitMQ (`BasicPublish`, `sendToQueue`, `basic_publish`), Kafka (Confluent, kafkajs, `KafkaTemplate`, `ProducerRecord`), SQS and SNS (by `QueueUrl`/`TopicArn`: the URL, the environment variable or the configuration key), EventBridge (the `DetailType`), Azure Service Bus, Pub/Sub, Celery, `StreamBridge` and Redis/NATS `publish`; DotNetCore.CAP (`ICapPublisher`); and the table outbox (transactional outbox): writing the event to the table (`db.OutboxMessages.Add`, `Set<OutboxMessage>().Add`, `outboxRepository.save`, `prisma.outbox.create`, `OutboxMessage.objects.create`, `INSERT INTO outbox...`) publishes to the outbox, with the event type (`nameof(X)`, `typeof(X).Name`, `Type = "x.y"`, `new X(...)`, the `INSERT` `type` column) as the message; the channel joins the write and the worker even when the names differ (`OutboxMessages`, `OutboxMessage`, `outboxRepository`) |
| `message` | Message type: what is published, consumed or raised as a domain event | The `new` in the publish call, `IConsumer<T>`, MediatR `INotificationHandler<T>`, `AddDomainEvent(new X())`, Spring `publishEvent` and `@EventListener` |
| `webhook` | Webhook the system fires, by event name | `SendWebhook("order.created", ...)`, `webhooks.dispatch('order.paid', x)`, `new XWebhook("event")` |
| `job` | Background or scheduled job | `BackgroundService`, Quartz, Hangfire, `@Scheduled`, Agenda, Bree (`{ name, cron }`), APScheduler, Celery, Sidekiq, ActiveJob |
| `permission` | Permission or access policy, with its label | Constants of a permissions class, `AddPolicy`, Django permissions |
| `role` | Role, with the policy that requires it | `[Authorize(Roles = "A,B")]`, `RequireRole`, `IsInRole`, `hasRole`/`hasAnyRole`, `@Secured`, `@RolesAllowed`, NestJS `@Roles`, `require_role` |
| `auth` | The API's authentication scheme, with the issuer and lifetime when the code says | ASP.NET Identity and its bearer token, `AddJwtBearer` (the literal `Authority` or the configuration key), OIDC, cookie, Entra ID, Keycloak, `FallbackPolicy`; Spring (`oauth2ResourceServer`, `httpBasic`, `anyRequest().authenticated()`); Passport, `JwtModule`, `@fastify/jwt`, `jsonwebtoken`, NextAuth; `OAuth2PasswordBearer` and DRF; Devise |
| `database` | Database | The driver or provider (`UseNpgsql`, `provider = "postgresql"`, `pg`, `psycopg`) |
| `dependency` | Package | `package.json`, `.csproj`, `requirements.txt`, `pom.xml`, `go.mod`, Gradle, `pyproject.toml` |
| `infra` | Infrastructure resource, with its type | Terraform (`resource "aws_sqs_queue" "orders"` becomes `aws_sqs_queue.orders`), CloudFormation, SAM and `serverless.template` (the logical id, `OrdersTable`), in YAML or JSON |
| `error` | Error code the API returns | The code passed to an error class (`new ApiError(409, 'SLOT_TAKEN')`, `raise ApiError("X")`), the code field of an error object (`{ code: 'INTERNAL_ERROR' }`) and the `type` of an ASP.NET `ProblemDetails` |
| `integration` | External integration: a typed HTTP client or an SDK, with its technology and base | .NET class taking `HttpClient` (registered by `AddHttpClient<I, T>()`), `AddHttpClient("name", ...)` and `AddRefitClient<T>()` with `BaseAddress`, `@FeignClient`, `axios.create({ baseURL })`, `httpx.Client(base_url=...)`; SDKs for S3, SMTP, SES, SendGrid, push (FCM, Expo, APNs, Web Push), Twilio, Stripe, Mercado Pago and AI (Anthropic, OpenAI, Gemini, Bedrock) |
| `schedule` | When a job runs: the expression, the time zone and the target | IaC: EventBridge Scheduler and rules, SAM `Schedule` events, Cloud Scheduler, Kubernetes `CronJob`; code: `PeriodicTimer` and `Timer` in a `BackgroundService`, `[TimerTrigger]`, Hangfire, Quartz `WithCronSchedule`, node-cron, Celery beat |

In the text, cite the fact in inline code with the kind in front: `` `table:patients` ``, `` `config:Smtp:Host` ``,
`` `permission:team.manage` ``. The document shows only the name (`patients`), and the citation is checked: when the
object leaves the code (the table left the model, the key was renamed), the build and `vvpost validate` fail on that
line, with the similar name that exists. The `doc-fact-copied` lint points at a fact name written by hand without the
kind (`` `team.manage` ``) and has the citation in the hint. `{{> c4}}` draws the code's database (with the table
count) and queues next to the connectors.

In a git repository, the files come from `git ls-files` (what `.gitignore` excludes stays out), up to 40 thousand code
files; GitLab, with 33 thousand, gives 4.9 thousand facts in about 8 s on the first read and under 2 s afterwards.

#### Project patterns and exclusions

Every team has home-grown patterns no built-in source knows (section-based RBAC like `.ExigePaciente(Secao.Tarefas)`,
features switched on by `Funcionalidades:X`). Declare them under `facts` in `vvpost.docs.json`, without a plugin: each
pattern becomes a citable fact like the built-in ones, with the kind you choose. And drop what a built-in source read
that isn't the project's (an `IJob` interface of your own that isn't Quartz):

```json
{
  "facts": {
    "patterns": [
      { "kind": "section", "regex": "\\.ExigePaciente\\(Secao\\.(\\w+)", "detail": "patient section", "files": "src/**/*.cs" },
      { "kind": "flag", "regex": "\"Funcionalidades:(?<name>\\w+)\"", "name": "name" }
    ],
    "exclude": [{ "kind": "job", "name": "Reminder.*", "files": "src/Schedule/**" }]
  }
}
```

In a pattern, `regex` is a JavaScript regular expression searched in each file's text; `name` is the group with the name
(number or group name; default: the first group); `detail` is fixed text, with `$1` or `$<name>`; `files` is the files'
glob, relative to the repository root (default: the code files); `flags` adds `i`, `m`, `s` or `u`. In an exclusion,
`name` is an expression matching the whole name, and `kind` and `files` narrow it. Patterns and exclusions apply to
citations (`` `section:Tarefas` ``), `{{> facts section}}`, the lint, search, `vvpost sync` from the diff and coverage.
An invalid expression becomes a warning in `vvpost docs coverage` and the rest still applies.

#### Backend coverage

`vvpost docs coverage` tells, per fact kind, how much of the backend the documentation cites (the reverse of measuring
how much of the documentation is cited):

```text
kind        facts           cited  mentioned  missing
config        112     40 (35.7%)         31       41
route          95     95 (100.0%)         0        0
section        10      6 (60.0%)          0        4
```

- **cited**: checked by validate. The `<kind>:<name>` citation, the header's `affects:`, `{{> facts <kind> [prefix]}}`,
  `{{> events}}` (queues, publishes, messages and webhooks), `{{> access}}` (authentication schemes, roles and the
  permissions and policies the routes require),
  `{{> schema <database>[/table]}}` (tables, views and columns), `{{> c4 containers}}` (the databases), the catalog
  endpoint with the route (routes and calls) and the catalog response example with the code (error codes);
- **mentioned**: the name shows up in a page or the catalog without a citation, and nobody checks it stays right;
- **missing**: no page and no catalog object talks about it.

It lists the first uncited facts of each kind (`--limit <n>`, `--kind <kind>`), exits with 1 below `--min <0 to 100>`
(the cited share of the total) and answers in JSON with `--json -`. Over MCP, `get_docs_project { coverage: true }`.
Development-only dependencies are left out.
In a front end that calls an API from another repository (the openapi-fetch client, `api.GET('/x')`, counts as a
call), a call that matches the catalog of a [reference project](git-workspace.md) is cited.

#### Messaging and AsyncAPI

`{{> events}}` joins both sides of each channel: the queue or topic with who publishes to it (`publish`), who consumes
it (`queue`), the messages that go through it and the IaC resource that creates it (the Terraform or CloudFormation
queue by its cloud name: `name = "orders-queue"` matches the `orders` channel). A publish through the consumer's
constant (`Enfileirar(TrabalhoEmail.Nome, ...)`) lands on that consumer's queue. Then come each message's fields, read
from the type declaration in the repository (record, class, interface, dataclass), the domain events with their
handlers and the webhooks fired. `{{> events channels}}`, `messages`, `events` or `webhooks` show one part only. Cite
a channel or message in the text with `` `publish:orders` ``, `` `message:OrderCreated` `` or `` `webhook:order.paid` ``.

The lint flags unpaired channels: `code-queue-unpaired` (warning) for a consumer nobody publishes to and for an IaC
queue no code uses, and `code-publish-unconsumed` (info) for a publish with no consumer or IaC resource in the
repository (it may be another service: cite `` `publish:x` `` on the integration page). It only flags the side the code
shows: with no producer read in the repository, a consumer without a producer isn't a finding.

`vvpost docs asyncapi` writes the AsyncAPI 3.0 of the same model: each channel with its address and messages, a `send`
operation when the repository publishes and a `receive` when it consumes, each message's payload from the declaration's
fields, and `x-vvpost-source` with each side's file and line (`--out asyncapi.yaml`, `.json` writes JSON, `--json -`).
The way back is the import: `vvpost import asyncapi.yaml` (or the **Import and export** panel) accepts AsyncAPI 2.x and
3.0 and brings the Kafka servers' channels into the catalog as Kafka plugin endpoints: what the application publishes
becomes **Produzir** (with the payload example as the value) and what it consumes, **Consumir**, in a connector with the
server's broker. Channels of other protocols (amqp, mqtt, ws) are skipped with a warning.

#### Security review

Each reference reads the latest **VVPost Security** review for the open project when the page is composed. Only explicit references appear. Put each directive on its own line.

```markdown
{{> security summary}}

{{> security policy}}

{{> security controls}}

{{> security changes}}

{{> security references}}
{{> security coverage}}
{{> security requirements}}
{{> security compliance}}
{{> security exceptions}}
{{> security triage}}
{{> security trace}}
{{> security trend}}
```

Use `trend` for up to 180 recent measurements of project posture. Use `coverage`, `requirements` and `compliance` for the measured control count, individual checks and totals by outcome. Coverage measures the plugin's local controls. It does not certify compliance or measure lines of code. `exceptions` lists owners, reasons and expiry dates. Check expiry even with a snapshot. Use `triage` for advisory reviews and `trace` for remediation jobs, commits, tests and revalidation. `references` distinguishes declared tags from the CWE mapping to OWASP Top 10 2021.

Use `findings` for the full table. In the review panel, use `{{> security finding <id>}}` for one finding or `{{> security evidence <id>}}` for its source, date, review decision and last observed remediation job status. Use `history` for recent events. A missing finding raises a diagnostic. A change in scope can remove a finding from the next report. Job status alone does not establish remediation.

Exports include the cited metadata, including file names when requested. Raw messages, code snippets and detected values are omitted. Review the result before sharing.

For reproducible CI builds, review the JSON from the documentation tab and save it as `docs/security.json`. Append `snapshot` to a directive, for example `{{> security summary snapshot}}`. This form uses only the versioned file. Refresh it after accepting a new review.

#### Access per route

Each route in the code is read with what it requires: `.RequireAuthorization("Policy")`, `.AllowAnonymous()` and what
comes from a `MapGroup` in the same file (the prefix and the parent group's requirements), `[Authorize(Policy = "X")]`,
`[Authorize(Roles = "A,B")]` and `[AllowAnonymous]` on the action and the class, `@PreAuthorize("hasRole('X')")`,
`@Secured`, `@RolesAllowed` and `@PermitAll`, Express middleware between the path and the handler (and a
`router.use(auth)` before it), FastAPI `Depends`/`Security`, `@login_required` and `@permission_required`.
`{{> access [prefix]}}` shows the authentication schemes (`auth` facts) and one row per route with what it requires
(policy, role, permission, login, anonymous) and, when the project has roles, one column per role: ✓ allowed, — not
allowed, ? the role doesn't say.

In ABP, an application service without `[Route]` (`BookAppService : ApplicationService`, `CrudAppService<...>`) is read
by the framework's convention: `/api/app/<service>` with the class name without `AppService` in kebab-case, the verb
from the start of the method (`Get`/`GetList` → GET, `Update` → PUT, `Delete` → DELETE, `Create` → POST, the rest POST),
the `id` parameter as `{id}` and the rest of the name as the last segment (`GetAuthorAsync(Guid id)` →
`GET /api/app/book/{id}/author`). `CrudAppService` brings the five inherited routes, and the method's and the class's
`[Authorize]` apply to each.

Homegrown checks go in `facts.access` and `facts.roles` in `vvpost.docs.json`. Each marker is an expression searched in
the route's chain, attributes and group, with the requirement it stands for (`$1` and `$<name>` for the groups; a
permission by its constant, `Permissoes.TimesGerir`, becomes its code, `times.gerir`). Roles say what each one
satisfies, with `*` for any part; anything not in a declared role's list is "not allowed":

```json
{
  "facts": {
    "access": [
      { "regex": "\\.ExigePaciente\\(\\s*Secao\\.(\\w+)\\s*\\)", "requires": "secao:$1" },
      { "regex": "\\.Exige\\(\\s*(Permissoes\\.\\w+)\\s*\\)", "requires": "permission:$1" },
      { "regex": "\\.SoEquipe\\(\\)", "requires": "papel:equipe" }
    ],
    "roles": {
      "Doctor": ["papel:equipe", "permission:pacientes.cadastrar", "secao:*"],
      "Patient": ["secao:Gestacao", "secao:Tarefas*"]
    }
  }
}
```

The `code-route-unprotected` lint (warning) flags a route that requires neither login nor a policy in the code and that
the catalog doesn't mark as public (`"requiresAuth": false`), and `code-route-auth-mismatch` (warning) flags the code
disagreeing with the endpoint's `requiresAuth`. With a `FallbackPolicy` (or `anyRequest().authenticated()`) an unmarked
route requires login; a route whose group comes from another file (a `RouteGroupBuilder` received as a parameter) shows
as "do grupo" and stays out of the lint. An API with no authentication scheme or requirement at all is public and isn't
flagged.

### Backend contract

Extractors only see what the code says. The backend contract, `contrato.obk` in the project folder (or split into
`backend/*.obk`), holds what the code doesn't: the schedule created in the AWS console, the integration through an SDK
no pattern knows, the other team's queue, the summary and the owner. It is written in Open Backend, one line per
object: `kind name "summary" key=value rel->kind:name @file:line`, with `description` on a line below when needed.

```text
openbackend 0 contrato
kind outbox "Outbox" {table: string, channel: string}
integration ViaCep "Address lookup by ZIP code" connector->connector:viacep
schedule nightly-report expression="cron(0 3 * * ? *)" timezone=America/Sao_Paulo target=job:DailyReport
outbox orders-outbox table=OutboxMessages channel=orders table->table:OutboxMessages
```

The `.obk` is the contract's only working format. The old `vvpost.backend.json` is no longer read: lint points it out
(`backend-invalid`) and `vvpost backend migrate` imports it into `contrato.obk` (and each `backend/*.backend.json` into
`backend/*.obk`), checking the round trip before deleting the JSON. `vvpost backend export` returns the contract as
JSON, in the `https://vvpost.dev/schemas/v1/backend.json` schema, for another tool.

`objects.<kind>.<name>` is cited as `` `kind:name` `` like any fact. Each object has a summary, `description`,
attributes, links and sources; `status`, `owner`, `tags`, `origin` and `ignore` go as attributes. The contract and the code merge into
one model that citations, `{{> facts}}`, `{{> integrations}}`, `{{> jobs}}`, the C4 and the coverage read: the contract
wins field by field, the code fills what the contract doesn't say, and `ignore=true` takes the object out even if the
code has it. Without the file nothing changes. A page cites the code, never the contract: the "Where" of the tables,
the search and the C4 lead to the file and line in the code (the object's `@file:line`, relative to the code repository,
also with `code.root`); an object declared without code shows no path.

The contract is extensible without changing VVPost: `kinds` declares a new kind (the table outbox above) with the JSON
Schema of its `attributes`; it is citable, listed by `{{> facts outbox}}` and counted in the coverage. A plugin fact
source can bring a kind the same way (`kindSchemas`). The built-in `integration` (`technology`, `base`) and `schedule`
(`expression`, `timezone`, `target`) kinds have their attributes checked too.

`vvpost backend init` writes `contrato.obk` with what the code has today (`origin=extracted`; `--kind` to
pick kinds, otherwise everything but routes, calls, dependencies, migrations and columns), to start writing `summary`
and `links` on top. `vvpost backend sync` refreshes the extracted objects (attributes and place), adds the new ones of
the kinds the contract has, renames what changed name in the same file and points out what is gone; what was written
by hand (`origin: declared`, summary, description, links) is never rewritten. `--check` only reports and exits with 1
when the contract is behind the code: the CI gate.

`vvpost backend import events.yaml` brings an AsyncAPI (2.x or 3.0) into the contract as `origin: declared`, for the
team that writes the spec before the code: each `send` operation becomes a `publish`, each `receive` a `queue`, each
message a `message` and, with a payload, a `message-schema` with the fields and types. The objects carry the
`asyncapi` tag, and importing again updates only those; what already exists written by hand stays, and what the code
already has is only reported. It goes to `contrato.obk` or, with `--file backend/events.obk`, to another file;
`--check` shows what would change without writing. Through MCP it is `backend_contract` with `action: import` and
`spec`. `{{> events}}` and `vvpost docs asyncapi` then see the imported channels and fields like the code's.

Through MCP, `edit_project` changes the contract one object at a time, without rewriting the file: `upsertBackend`
(creates, or changes the summary, attributes, links and sources of an existing one), `renameBackend` (links to it follow
the new name) and `deleteBackend`. Each object stays in the file it is in, and what the batch did not touch comes back
unchanged. `search_docs` finds contract objects of any kind, routes included, with the summary, the links and where the
code declares them, even in a project that has only `contrato.obk` and no code beside it. A name may have a space in
the middle (the route `GET /pedidos`); such a name is not cited in text as `kind:name`.

Lint: `backend-invalid` (error) for an invalid `.obk`, attributes outside the schema or the old `vvpost.backend.json`; `backend-stale` (error) for an object recorded
from the code (`origin=extracted` with a source) that the code no longer has; `backend-drift` (warning) for an
extracted attribute that differs from the code (change to `origin=declared` when the contract is right);
`backend-link-missing` (warning) for a link to an object that doesn't exist; and, with `strict=true` on the first line,
`backend-undeclared` (warning) for what the code has and the contract doesn't declare. An object that no installed
extractor reads (the ecosystem's extractor is missing) is not called stale: `vvpost backend sync` warns and leaves it.

#### Backend tab in the app

In **Documentation**, the **Backend** tab brings coverage and the contract together without a terminal. Coverage shows,
per kind of fact, how many are cited, only mentioned and missing, with a bar; opening a kind lists the ones still to
cite, with the code file and line, and the copy button puts the ready citation (`` `tarefa:backup` ``) on the
clipboard to paste into a page. When the stack's official extractor is missing, the tab shows the command that
installs it. Without a contract, **Create the contract from the code** writes `contrato.obk` like `vvpost backend
init`. With a contract, the tab lists the objects per kind (from the code, written by hand, ignored), shows what the
code changed since the last sync (`vvpost backend sync --check`: new, updated, renamed, gone from the code) and **Sync
with the code** writes like `vvpost backend sync`, always after a confirmation and without touching what was written
by hand. The old `vvpost.backend.json` gets **Import into .obk** (`vvpost backend migrate`). The command palette opens
the tab with "Backend coverage and contract". **Import AsyncAPI…** picks the spec file and runs `vvpost backend import`, with
the objects marked "from AsyncAPI". A kind declared only in the `facts.patterns` of `vvpost.docs.json`
counts as read by the sync: its object that leaves the code is reported as gone, like the extractors' ones.

The **Code and pages** section is `vvpost sync --code` in the tab: when it opens, it compares the code with the pages
since the last finished sync, lists the names that changed in the code (**Replace in the pages** replaces them, after a
confirmation) and the pending items with the page line that cites them (a click opens the page); **Mark up to date** is
`vvpost sync --done`. **Export AsyncAPI…** saves the AsyncAPI of the code's messaging (`vvpost docs asyncapi`) as
YAML or JSON.

### External integrations

An outbound call only becomes a `call` fact with a literal URL. The rest of what the backend talks to becomes an
`integration` fact: the typed HTTP client (the base comes from configuration, `AddHttpClient<IZipCode, ViaCep>()` plus
the `ViaCep(HttpClient http)` class) and the SDKs (S3, SMTP, push, payments, AI). The base is the configuration key that
looks like an address (`Pdf:Gotenberg` read into `url`, `Ia:Visao:Url`, `Smtp:Host`, `process.env.ZIP_URL`,
`${mail.url}`) or the written host (`viacep.com.br`); an OAuth scope is not a host. Each integration is linked to the
catalog connector with the same host in its base URL or, failing that, one word of the name or host in the connector's
id or name.

`{{> integrations [prefix]}}` shows one row per integration with the technology, base, connector and place in the
code; cite one with `` `integration:ViaCep` ``. `{{> c4 containers}}` draws the integrations no connector describes
(S3, SMTP, push) as external systems used by the container that holds the code. The `code-integration-uncataloged`
lint (info) points at the HTTP integration (typed client or written host) with no connector, so the catalog describes
and tests what the code calls.

### Scheduling

A job is a fact; when it runs is a `schedule` fact, read from where it is: EventBridge Scheduler
(`aws_scheduler_schedule`, `AWS::Scheduler::Schedule`) and EventBridge rules (with the `aws_cloudwatch_event_target`
that names the function), SAM `Schedule` events, `google_cloud_scheduler_job` and the Kubernetes `CronJob`; in the code,
the `PeriodicTimer` (or `Timer`) of a `BackgroundService`, `[TimerTrigger]`, Hangfire's `RecurringJob.AddOrUpdate`,
Quartz `WithCronSchedule`, node-cron and Celery beat. The detail has the expression, the time zone when the source
states it (EventBridge rules are UTC) and the target (`rate(1 hour) · UTC → aws_lambda_function.report`); the code's
interval becomes an ISO 8601 duration (`PT15M`).

`{{> jobs [prefix]}}` joins each schedule to the job it triggers (same name, or the IaC target with every word of the
job's name: `aws_lambda_function.attachment_cleanup` → `AttachmentCleanup`) and shows one row per job, plus the
schedules that trigger no job in the code, with the readable time (`every 15 min`, `daily at 03:00`) and the time zone.
It cites the `job` and `schedule` facts.

### Feature flags

A flag is a `flag` fact, apart from the configuration key: what the code reads from the flags section of the
configuration (`cfg.GetValue<bool>("Funcionalidades:Marcadores")`, `FeatureManagement:Beta`, `${features.pix}`), the
.NET `IFeatureManager` and `[FeatureGate]`, the OpenFeature, LaunchDarkly, Unleash, GrowthBook, Flagsmith, Django Waffle
and FF4j SDKs, and the `FEATURE_X`, `FF_X` and `ENABLE_X` variables. The value in each environment comes from
`appsettings.<Environment>.json`, `application-<profile>.yml`/`.properties`, `.env.<environment>` and the compose and
Kubernetes `environment`; only on, off, conditional (`EnabledFor`) or a number is read, never another value.

`{{> flags [prefix]}}` shows one row per flag with how the code reads it and one column per environment; cite one with
`` `flag:Marcadores` ``. The `code-flag-unread` lint (warning) points at the flag the configuration sets and the code no
longer reads.

### Kubernetes and Helm

Each object of a Kubernetes manifest (Deployment, StatefulSet, DaemonSet, Service, Ingress, HTTPRoute, Gateway, CronJob,
Job, HorizontalPodAutoscaler, ConfigMap, PersistentVolumeClaim) is an `infra` fact by `Kind/name`
(`` `infra:Deployment/api` ``), with the image and the references: the Service to the workloads through the selector,
the Ingress to the Services, the HPA to its target, the workload to its ConfigMaps and to the other services in its
environment (`value: "cartservice:7070"`). In a Helm chart, a name built by the template becomes the chart's name (the
folder with `Chart.yaml`) or the `.Values.<service>.name` service; `Chart.yaml` is the `Chart/<name>` fact with the
version and the dependencies. `{{> c4 containers}}` draws the workloads (a StatefulSet with a database or queue image is
drawn as the database or queue) and the Ingress, through the Services.

### Cache and rate limits

Two facts: `rate-limit`, the limit policy (`AddRateLimiter` with `AddPolicy` and `AddFixedWindowLimiter`, the
`RateLimitPartition` of an endpoint, express-rate-limit, NestJS `ThrottlerModule`, slowapi, Resilience4j
`@RateLimiter`) with the kind, the requests and the window; and `cache`, the key the code writes with each parameter as
`{}` (`` `cache:cep:{}` ``) and its time to live (`IMemoryCache`, `IDistributedCache`, `HybridCache`, Redis,
cache-manager, Django), the OutputCache policies and Spring's `@Cacheable`. A policy named by a constant
(`public const string Limite = "cep"`) is found from the route that uses the constant. Each route keeps the limits and
caches it asks for (`.RequireRateLimiting(x)`, `[EnableRateLimiting]`, `@Throttle`, `.CacheOutput`, `[OutputCache]`,
`@cache_page`, the limiter middleware in Express), and `{{> limits [rate-limit|cache]}}` lists each policy with its
routes.

### Observability

Six facts, to cite in a `type: runbook` page: `metric` (`Meter.CreateCounter`, `CreateHistogram`, prom-client,
Micrometer, `prometheus_client`, client_golang, OpenTelemetry), `span` (`ActivitySource`, `StartActivity`,
`tracer.startActiveSpan`, `@WithSpan`), `log-event` (`[LoggerMessage(EventId = 3, ...)]`), `alert` (Prometheus rules,
also in a `PrometheusRule`), `dashboard` (a Grafana dashboard versioned as JSON in a `dashboards/` or `grafana/` folder,
by its uid, with the metrics its panels query) and `slo` (OpenSLO `kind: SLO`, Sloth).
`{{> observability [metrics|spans|logs|alerts|vvcloud|dashboards|slos]}}` shows one table per section. The `code-metric-missing`
lint (warning) points at the alert or dashboard that queries a metric of the service (same prefix as a code metric)
that the code no longer emits.

VVCloud signals are citable alerts too (`alert:vvcloud.route_latency`): an app that runs on VVCloud (the Terraform
`resource "vvcloud_app"`, or code that reads its vault, `AddVVCloud` and `VVCLOUD_CONFIG_FILE`) is watched by the
platform's fixed rules, and each one becomes a fact on the line that links it: `health`, `latency`, `memory`, `cpu`,
`route_latency` and `route_errors` (each route's p95 and 5xx through OpenTelemetry, linked to the
`http_server_request_duration_seconds` metric), the Postgres ones when the app has a database (`connections`, `locks`,
`long_query`, `slow_query`), `incident`, `log_error` and `deploy_guard`. The detail carries the threshold (VVCloud's
default, or the `VVCLOUD_TELEMETRY_*` written in the same file, as in the Terraform `extra_env`) and where to see it
live: the VVCloud MCP tool (`telemetry_alerts`, `incidents`, `log_errors`) and the webhook event. With no section,
`{{> observability}}` shows the signals in their own table; `{{> observability vvcloud}}` shows only them. The
`code-vvcloud-no-otel` lint (warning) points at an app on VVCloud without the OpenTelemetry SDK and the OTLP exporter:
VVCloud already sets the collector address on the service, but without the SDK the route signals never open and only
the probes count.

### Errors and domain states

The error codes (`error`, from the error class, the code field and the ProblemDetails `type`) and the domain states
(`state`: the status, situation, state and phase enums of C#, Java, Kotlin, TypeScript, Python, Go, PHP, Rails, Prisma,
SQL and GraphQL, with their values) are linked to the catalog responses: `{{> errors [prefix]}}` shows, for each code,
the class that raises it and the response examples that show it, and `{{> states [prefix]}}` each state with its values
and the responses that carry all of them. Coverage counts a state as cited when a catalog response carries all its
values (the `enum` of a response schema).

### Page header and inheritance

A page can start with a header, which makes it a documentation object. It does not show in the document:

```markdown
---
type: guide
id: orders-service
extends: docs/templates/service.md
status: in use
affects: connector:orders, table:orders
---
```

The keys are `type`, `id`, `extends`, `status`, `affects`, `date`, `supersedes` and `requires` (see
[English syntax](#english-syntax) for the old Portuguese names). With `extends`, the page is the base page with the sections it rewrites: each top-level
section of the base is inherited, unless the page has a section with the same title or the same `{#id}`, which takes
its place. A section the base doesn't have stays where the page put it, right after the page's previous section (at
the start, before the first override; with no override, at the end), and the text before the first heading replaces
the base's when there is any. The base can extend another one (up to 8 levels); a cycle or a missing base is an error.

What several pages share (the template of a service, an ADR, an integration) lives in one place, and changing the base
changes all of them. In the editor, the **Section origins** panel shows each section as inherited (with the file),
overridden here or only on this page; a click goes to the line or opens the base at that section. The
`doc-extends-orphan` lint warns about a section with `{#id}` that overrides a section the base no longer has (it now
becomes a section of this page only, probably by accident). A page with `extends:` included whole by `{{> include}}`
matches its sections against the base before its headings move down, and what the base includes counts for
`doc-page-outside`.

#### Template contract

A base that is a template says which sections every page that extends it must write, with `requires:` in
its header: the section's title or `#id`, comma separated.

```markdown
---
type: template
requires: Overview, #security
---
## Overview

_What the service does._

## Security {#security}

_How it authenticates._
```

The `doc-template-unfilled` lint flags, on the page's `extends:` line, a required section the page kept with the
template's text, or one that neither has. What each base in the chain requires adds up, and a rewrite in a base in
the middle of the chain, below the one that requires it, counts.

#### Document types from plugins

A plugin can bring document types (`contributes.docTypes`, [plugins.md](plugins.md)): a kit's user manual, a company's
runbook. The page picks the type in its header, without writing the base's path:

```markdown
---
type: manual-usuario
---
## Montagem

Encaixe a tampa. {{> figura vista=explodida}}
```

It extends the type's base page as with an `extends:` (an `extends:` written on the page wins), and the lint checks what
the type asks for: the sections the base requires (`doc-template-unfilled`) and the figures of each view
(`doc-type-figures`), on the `type:` line, and the type's rules (`rules` in the manifest, such as a technical number
written by hand instead of `{{> value}}`), on the finding's line. When two enabled plugins bring the same id, write
`type: <plugin id>/manual-usuario` (`doc-type-unknown` flags that case and a `<plugin>/<id>` type of a disabled plugin).
`vvpost docs types` lists the types, the base, the required sections, the figures, the rules and the output; with `--json -`, also the writing
guide (through MCP, in `vvpost_cli`). In the app's editor, each type shows under "From plugins" in the templates menu:
picking it starts the page with its `type:`.

When the project's document (the `source` in `vvpost.docs.json`) is of a type that brings the output format (`output` in
the manifest: cover, table of contents, page, header, footer, colors and design), the view, the paged page, the PDF and
`export_docs` use it without a copy in `vvpost.docs.json`, and what `vvpost.docs.json` writes wins, field by field. A
kit's manual comes out in A4 with the kit's design with just the `type:` on the page.

#### Inheritance across projects

In a workspace with projects ([git-workspace.md](git-workspace.md)), the shared base lives in Shared (the root) and
each project's pages inherit from it. The path rule applies to `extends:`, `{{> include}}`, `{{> diagram}}` and
`{{> cell}}`:

| Written | Where it looks |
|---|---|
| `docs/x.md` | in the project; if the project doesn't have it, in Shared |
| `./x.md`, `../x.md` | from the file the text came from (inside a Shared base, it stays there) |
| `/docs/x.md` | always in Shared, even if the project has a file with the same path |

```markdown
---
extends: /docs/modelos/projeto.md
---
## Operação

Runs on this project's cluster.
```

A project file with the same path wins over Shared, like the logo and the page templates: to pin the shared base, use
the `/`. The base's directives are assembled in the inheriting project: the `{{> c4}}`, endpoints and fact citations
of a shared skeleton show the open project, and a `{{> include docs/contexto.md}}` in the base takes the project's
context when it has one. Outside a workspace with projects, `/docs/x.md` is `docs/x.md` from the root, as before.

In the **Section origins** panel, a section that came from Shared says so, and a click switches to Shared and opens the
base. Each project's lint warns about a section that left the shared base (`doc-extends-orphan`), and `write_docs_page`
on a Shared base returns `inheritedBy` with the project pages that inherit from it and changed along.

### English syntax

The documentation syntax is in English: directive names and arguments (`{{> events channels}}`, `{{> access}}`,
`{{> c4 containers}}`, `{{> c4 components <folder>}}`), the header keys (`type`, `extends`, `affects`, `date`,
`supersedes`, `requires`, `requirements`) and the `{{> pages}}` keys (`type=`, `sort=`, `columns=`, `file=`,
`title`, `proven=yes|no`). The Portuguese names of the first versions still work as aliases (`{{> eventos canais}}`,
`{{> acesso}}`, `{{> c4 conteineres}}`, `tipo: requisito`, `herda:`, `afeta:`, `substitui:`, `exige:`, `ordem=`,
`colunas=`, `provado=não`), and the `doc-syntax-deprecated` lint (warning) points at each line with the English one
ready. `vvpost lint --fix`, `fix_diagrams { apply: true }` and the **Fix diagrams** button in the Lint panel rewrite them. Free
values, such as an ADR's `status` or a section title, stay as written.

### Requirements

A requirement is a page with `type: requirement` and an `id` in the header. The first heading
is its title and the first paragraph its statement; the rest of the page is free text (why, examples, decisions):

```markdown
---
type: requirement
id: req-login-lockout
status: accepted
---
# Lock the login after 5 wrong passwords

The sixth attempt within 15 minutes returns 429 and does not check the password.
```

A test proves it by naming the id in `requirements`: an endpoint scenario, a flow case or the whole flow (the case adds
to the flow's list).

```json
{ "id": "lockout", "name": "Sixth attempt", "requirements": ["req-login-lockout"], "assertions": [{ "target": "status", "operator": "equals", "expected": 429 }] }
```

Another page cites the requirement with `{{> req req-login-lockout}}`: the title, the statement and the tests that
prove it (`auth/login/lockout`, `flow.signup#lockout`) are assembled there, so the text doesn't drift from the page
and the list of proofs comes from the catalog. The lint flags a requirement no test proves (`doc-req-unproven`) and an
id that doesn't exist, in a page's `{{> req}}` or in a test's `requirements`, or that two pages use
(`doc-req-missing`, with the similar id in the hint). A requirement is a page, not a separate format: it is versioned,
reviewed and inherited like the others, and the requirements of a project are just the pages of that type.

### Certification: what a person reviewed

The agent writes fast; a person needs to know what they already read and approved. Certifying says "I reviewed it and
it is right" for a page (any `.md` in the project), an endpoint (`<connector>/<endpoint>`, without its scenarios) or a
scenario (`<connector>/<endpoint>/<scenario>`). Whatever isn't certified is a draft.

```bash
vvpost certify docs/payments.md shop/create-order   # certifies them as they are now
vvpost certify                                      # the state of each certified item
vvpost certify --changed                            # only what changed or is gone (exits with 1)
vvpost certify --remove docs/payments.md            # back to draft
```

The certification keeps the item's hash, who certified it (Git's `user.name` or `--by`) and the day in
`vvpost.certified.json`, in the project, and goes into Git with everything else: the PR shows who certified what. Any
later change (by the agent, another person, a sync) shows up in lint as `doc-certified-changed`, with the item's file
and line, until someone reviews it and certifies again; an item that no longer exists is `doc-certified-missing`. Line
endings and key order don't count: the same endpoint in `.obk` or in JSON has the same hash.

In the app, the page, endpoint and scenario tabs have **Certify** (an endpoint stored as a request flow, which
opens in the Simple view, has the same button next to Simple/Canvas); once certified, they show who and when, with
**Remove**; after a change, the warning and **Certify again** (with unsaved changes, Save first). Through MCP,
`get_source` returns `certified` (`by`, `at` and `changed` when it changed) on the page and on the connector's
endpoints and scenarios, and `lint_project` returns the findings. The agent never certifies: `vvpost_cli` refuses
`certify`.

### Listing pages by header

`{{> pages}}` assembles a table of the `docs/` pages whose header matches the filters, so an index of decisions,
requirements or services is never written by hand:

```markdown
{{> pages type=adr status=accepted|proposed sort=-date}}
{{> pages type=requirement proven=no}}
{{> pages file=docs/services/ columns=id,affects,file}}
```

A filter is `key=value` with the header key (`type`, `status`, `date`...): `a|b` is either, `*` means the page has
the key, `key!=value` leaves pages out, and a list in the header (`affects: a, b`) matches any of its items. Values
ignore case, and `type` treats synonyms as one (`requirement`/`req`, `adr`, `guide`/`how-to`,
`explanation`/`concept`, `tutorial`, `template`, `proposal`/`rfc`). Besides the header there are `file` (matches the start of the path), `title` and,
for requirements, `proven` (`yes` or `no`). `sort=<key>` orders (`-` for descending; without it, by file) and
`columns=` picks the columns; by default the table has the title plus id, status and date when any page has them. A
value with spaces goes in quotes (`status="in use"`). Translations are left out, and a filter that matches nothing
says so instead of failing.

### Decisions (ADR) and what a page affects

An ADR is a page with `type: adr` in the header, one per decision, which the index assembles with
`{{> pages type=adr sort=-date}}`. Two header keys are checked by the lint, on any page:

```markdown
---
type: adr
id: adr-5
status: accepted
supersedes: adr-2
affects: connector:shipping, endpoint:shipping/quote, table:quotes, config:SHIPPING_TOKEN
---
```

- `supersedes` names the replaced page by id (or path), and the replaced page says so in its status
  (`superseded`/`substituída`). `doc-supersedes` flags an id that doesn't exist and a replaced page still accepted.
- `affects` cites the catalog (`connector:`, `endpoint:<connector>/<endpoint>`, `flow:`) and the code's facts
  (`table:`, `config:`, `queue:`...). `doc-affects-missing` flags what no longer exists, so a decision about something
  that left the project gets reviewed. An item without a known kind stays as text, and a fact kind the code has none
  of isn't checked.

### Proposed change before the code

A larger change (new endpoint, queue, integration) can be agreed in writing before the code, as a page with
`type: proposal` and what it will change in `affects:`:

```markdown
---
type: proposal
id: prop-tracking
status: accepted          # proposed → accepted → done (or rejected)
affects: connector:mail, route:GET /orders/{id}/tracking, table:tracking, config:MAIL_TOKEN
requirements: req-tracking
---
# Order tracking by the mail service

## Why
## What changes
## Out of scope
## How to verify      (the scenarios and flows with requirements: [req-tracking])
```

While it is open (proposed or accepted), what `affects:` names may not exist yet: that is not a broken reference
(`doc-affects-missing`) but the list of what is left (`doc-proposal-pending`, info). When the code arrives, `vvpost
sync --code` (and `sync_code` in MCP) says in each pending item an open proposal planned which one it is, `(planned in
proposal prop-tracking, docs/proposals/tracking.md)`: the item stays pending, because the catalog and the reference
pages still need it, but with the why one click away. Once everything in `affects:` exists and its requirements are
proven, `doc-proposal-done` suggests `status: done`; the page stays as the record, and what was a decision becomes an
ADR. `{{> pages type=proposal status=proposed|accepted}}` lists what is agreed and not done yet.

## In the app

![Editor with the Markdown source and the PDF preview, rebuilt while typing](assets/gifs/en/documentacao-pdf.gif)

In **Documentation**, **Editor** opens the source (Monaco, with directive
autocomplete) next to the preview, which rebuilds on its own as you type (`Ctrl+Enter` rebuilds
right away, `Ctrl+S` saves). Above the text, the simplified editor bar formats the selection without
you having to remember the syntax: headings 1 to 3, bold (`Ctrl+B`), italic (`Ctrl+I`),
strikethrough, code, link, lists (bulleted, numbered and task), quote, code block, table and
horizontal rule. Clicking again undoes it (a heading or a list of the same type goes back to plain
text). The same bar appears in `.md` tabs.

Hovering over a directive shows the excerpt it builds with the project as it is now: the text of
another doc in an `{{> include file.md#section}}`, the connector with its inheritance chain in a
`{{> connector ...}}`, the endpoint, the request or the diagram. `Ctrl+click` (`Cmd+click` on macOS)
on the directive opens the file the excerpt comes from for editing: the include's `.md` in a tab,
with the cursor on the section heading; the connector, endpoint, scenario or `.mmd` in its own
editor. This works in the project document editor and in `.md` tabs.

Without hovering, the text itself shows what each directive builds: below each
`{{> include ...}}`, `{{> connector ...}}`, `{{> endpoint ...}}` and the like, a collapsed preview
of the excerpt appears (the included text, the connector with its inheritance, the endpoint, a
directive error), like VS Code's peek definition. **Show all** opens the whole
excerpt right there, **Open** opens its file. The preview isn't part of the file and doesn't
move the cursor: the text you're typing stays put when a new excerpt appears above it. The eye icon
at the end of the formatting bar turns the previews on and off (the choice is remembered); they come
from the same build as the side preview, so they also show up with only the text open.

Side by side, the preview and the text move together, like VS Code's Markdown preview: scrolling
one side brings the other to the same spot (inside an included excerpt, the scroll moves through it
proportionally while the text passes the directive's line), clicking an excerpt in the preview
shows and highlights the lines it came from (the directive, for a built excerpt), double-clicking
puts the cursor there, and the excerpt on the cursor's line is marked with a bar in the preview.

The preview has two formats, in the **Page | PDF** picker above it: **Page** shows
the document as in **View** and updates quickly as you type (it's the one where clicking
and scrolling link the preview to the text); **PDF** is the real file, with cover, header, footer and
page breaks. The choice is remembered. In **View** and **Page**, each diagram is only drawn
when it nears the visible area and is released when it moves away (its space stays reserved), and
off-screen tables skip layout: the whole project document, with hundreds of diagrams and tables,
opens without pushing the app to gigabytes of memory.
The **Preview | Raw | Side by side** picker in the header shows only the
preview, only the text or both; the choice also applies to `.md` tabs and is remembered.
The **Style** tab edits the format and shows the methodology in use (C4, arc42, Diátaxis,
ADR or a team template), with **Change…** to pick another; the **Documentation style** button, at the top of any Documentation tab, opens it directly. **Insert** adds directives, and **Templates** applies a template or saves the current one as
a project template or a personal one. **View** shows the assembled document in the template's
standard, with **Try it** on each endpoint (opens Quick Request) and each flow (opens Flow
Studio). In a large document, when the text's table of contents scrolls off screen, a **pinned
table of contents** appears alongside, with the sections and the one being read highlighted; the
arrow button returns to the text's table of contents, and the pinned one disappears when that
reappears. It takes the same place and width as the generated reference's table of contents (you
can move it to the other side and resize it). **Export PDF** and **.md** come out in
the same standard.

In the PDF, diagrams use the template's colors and fit on one page. A flowchart that's too tall,
written in stages (one top-level `subgraph` per stage and no node outside them), comes out as one
diagram per stage, titled "Etapa 2 de 5 · …" ("Stage 2 of 5 · …"), with connectors saying which stage
a step comes from and which one it continues in. A large flowchart without stages produces a warning
on its line, suggesting it be split.
Any other diagram that would only fit on a page shrunk below 60% of its size comes out in page-high
bands, cut in the gap between nodes (nothing gets cut off or leaves a blank page).

## Live blocks

A live block is HTML and JavaScript inside the documentation: a calculator, a business-rule simulator, a chart of the
repository numbers, the panel a customer asked for. It runs in the viewer and in the editor's **Page** preview, and the
AI creates one on request (from the central chat or over MCP, with `write_docs_page`).

Written on the page itself, in a `widget` code block:

````markdown
```widget
<title>Installment simulator</title>
<label>Amount <input id="v" type="number" value="1000"></label>
<output id="o"></output>
<script>
  const calc = () => (o.textContent = (v.value / 12).toFixed(2) + ' per month')
  v.oninput = calc
  calc()
</script>
```
````

Or as a reusable extension, in a `docs/widgets/<name>.html` file cited with the directive, which passes parameters and
a JSON file from the repository:

```markdown
{{> widget docs/widgets/costs.html title="Cost per model" data=bench/agentes/numeros.json#linhas}}
```

`/docs/widgets/...` belongs to Shared: the same extension works in every project of the workspace (a project with a
file at the same path uses its own).

For a 3D preview or a chart that needs a library and a larger file, with no network:

```markdown
{{> widget /docs/widgets/preview.html asset=out/preview.stl lib=/docs/widgets/lib/three.min.js,/docs/widgets/lib/STLLoader.js}}
```

`lib=` embeds `.js` files from a `widgets/` folder (of the project, of Shared or of a plugin, `plugin:<id>/widgets/...`)
before the block's HTML, in order, up to 2 MB in total and outside the block's ceiling. `asset=` brings a whole file
from the repository (a model's light mesh, an image), up to 4 MB.

Inside the block, `window.vvpost` has:

| Field | What it is |
| --- | --- |
| `vvpost.params` | The directive's `key=value` pairs, as text. |
| `vvpost.data` | The JSON from `data=` (the whole file or the path after `#`), built with the document and already without the vault's secret values; `null` without `data=`. |
| `vvpost.asset` | The `asset=` file, read-only: `name`, `size`, `arrayBuffer()` (a copy of the bytes) and `text()`; `null` without `asset=`. |
| `vvpost.theme`, `vvpost.colorScheme` | The app colors. They also become CSS variables: `var(--vvpost-fg)`, `var(--vvpost-surface)`, `var(--vvpost-panel)`, `var(--vvpost-accent)`, `var(--vvpost-border)`, `var(--vvpost-muted)`, `var(--vvpost-font-sans)`, `var(--vvpost-radius-card)`... |

The HTML `<title>` becomes the block name (for screen readers and in the PDF), and the height follows the content.

Security: the block runs in a `sandbox="allow-scripts"` iframe, with an opaque origin and this CSP:
`default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; media-src data:; font-src data:; form-action 'none'`.
It cannot see the app, the preload, Node, cookies or storage; it cannot reach the network (no CDN, no `fetch`, no
outside images) and cannot navigate the app or itself away. Nothing goes from the block back to the app except its
height. New data only comes in when the document is built (`data=`), which goes through the Secret Sanitizer like the
rest of the document. Everything the block uses goes inside the HTML (inline scripts and styles, `data:` images), up to
256 KB per block and 256 KB of data, plus `lib=` and `asset=`; the `doc-widget-network` lint points out anything that tries to reach the network.
Blocks only run in the workspace documentation: in a catalog plugin README or a connector description, the block shows
as code.

In the exported HTML site (`vvpost docs export`, `export_docs` and Send to… a folder), each block becomes a file in
`assets/widgets/` opened in the same kind of isolated iframe, with the same CSP, the parameters, the data and the site
colors (light or dark, following the reader's system). In the PDF, the block becomes a box with the title and a note
that it is interactive; in the exported Markdown and in plugin publishers, it stays as the ` ```widget ` block.

## Diagrams

![Live Mermaid diagram editor](assets/screenshots/en/diagrama.png)

Each Mermaid diagram in the view has an **Edit** button (it appears on hover). It opens the
**Diagrams** tab, a live editor: the code on the left (Monaco, `Ctrl+S` saves) and the
preview on the right, redrawn on every keystroke, with zoom and syntax errors shown immediately.
Clicking a node in the preview selects its id in the code. In the document's **Editor**, the
**Diagram** button opens the ` ```mermaid ` block the cursor is in (or a new one), and **Apply to document** puts the code back into the text.

### Visual editing (drag and drop)

![Visual view of a sequence diagram, with columns and messages to drag](assets/screenshots/en/diagrama-visual.png)

Above the preview, **Preview | Visual** switches the right side to a visual editor
of the same code, in the spirit of the Mermaid Live Editor and draw.io. There is no second file and
no conversion step: every gesture becomes a small edit in the code (undone with `Ctrl+Z` in the
code), and whatever you type in the code shows up in the visual. Only the touched line is rewritten,
so comments, `classDef`, `style`, `click` and anything the visual doesn't understand stay as they
were (a warning names the lines that stay code-only). The choice of view is remembered.

- **Flowcharts** (`flowchart`, `graph`): a canvas. Drag a shape from the bar (process, rounded,
  start/end, decision, database, subprocess, input/output) onto the canvas to create a node; pull
  from a node's handle and drop it on another node to link them; drag a link's end to reconnect it.
  With a node selected, the bar edits its text and shape; with a link selected, its text and style
  (solid, dotted, thick). `Delete` removes the selection (with its links, `style` and `click`, and
  `linkStyle` indices are renumbered), double-click renames, and the direction selector rewrites the
  header (`flowchart LR`, `TB`...). Positions you drag are only for arranging during the session;
  the final drawing is Mermaid's (**Re-layout** goes back to the automatic layout). Each `subgraph`
  shows as a frame around its nodes: **Subgraph** creates one, dragging a node into or out of a frame
  changes its subgraph (the **Node subgraph** selector does the same, with **New subgraph…**),
  dragging the frame moves its nodes along, and with the frame selected the bar edits its title or
  **Ungroups** it (the lines inside stay). A node belongs to the subgraph Mermaid picks (the first
  one that closes mentioning it); moving it in adds a line with its id to the subgraph, and moving it
  out lifts the whole chain that mentions it, keeping its neighbours where they were.
- **Sequence diagrams**: one column per participant and one row per message. Drag the dot of a
  column onto another column to create a message, drag a column to reorder the participants (their
  declarations move to the top, in the new order), and drag a message to change its position. With a
  message selected, the bar edits sender, arrow, receiver and text; **Participant** adds one. Blocks
  (`loop`, `alt`, `opt`, `par`, `critical`, `break` and the coloured `rect`) show as frames around
  their messages, with a strip per branch (`else`, `and`, `option`): **Wrap in a block…** puts the
  selected message in a block (Shift+click another one to pick a range; a block cut in half goes in
  whole), dragging a message onto a block's header or branch moves it inside, and with the block
  selected the bar changes its type and text, adds a **Branch** and **Unwraps** it (the messages
  stay). Notes stay in the code.
- **State diagrams** (`stateDiagram-v2`): the same canvas as flowcharts. The palette creates a state,
  a choice (`<<choice>>`), a fork and a join; the start and end (`[*]`) show as a dot and a target,
  and with a state selected **Link to start** and **Link to end** add the transition. Pulling from a
  handle creates a transition, its text goes through the bar, renaming writes `state "Name" as Id`
  (or the description that was already there) and the selector changes the kind. Composite states
  (`state X { }`) show as frames, with their own start and end. **Composite state** creates one,
  dropping a palette shape on a frame creates the state inside it, dragging a state into or out of a
  frame (or the **Composite state of the state** selector) moves it, and with the frame selected the
  bar renames it or **Ungroups** it (the states inside move up one level; its own start and end go
  away, and a state that only appeared in them stays declared). Moving a state takes every line that
  names it: the declaration goes into the block, a transition with a state outside goes after the
  block (so Mermaid still places the state inside it), and a transition with the start or end of the
  composite it leaves is removed.
- **Architecture diagrams** (`architecture-beta`): the same canvas, with the icon and title of each
  service. The palette creates a server, database, disk, cloud, internet or junction (dropped on a
  group frame, it is created in that group), and the selector changes the icon (a pack icon such as
  `logos:aws-s3` stays as written). Every service has a handle on each side: pulling from the right of
  one to the left of another writes `a:R -- L:b`, and moving the end of a link changes the side. With
  a link selected the bar changes the text (`-[text]-`) and the arrows (none, at the end, at the start
  or both). Groups (`group x(cloud)[Title]` with `in`) show as frames: **Group** creates one, the
  selector or dragging moves a service, junction or group into another, and **Ungroup** moves what was
  in it to the outer group. Mermaid wants a group declared before what is `in` it and both ends of a
  link declared before the link: when an edit breaks that order the line moves down, and a `{group}`
  modifier that no longer holds (both ends in the same group, or a service with no group) is dropped;
  deleting a service also takes it out of the `align` lines.

Other diagram types (C4, class, ER, Gantt...) keep the code, the palette and the preview.

The palette has two tabs:

- **Blocks**: nodes, links and groups for flowcharts, sequence, C4, architecture, class,
  state and ER diagrams. A click inserts at the cursor; dragging into the code inserts where the
  block lands. Groups for the open diagram's type come first. **Grid** (the default) shows each
  block drawn in a thumbnail, so you can see the shape before inserting it; **List** shows only the
  names. The choice is remembered.
- **Icons**: the `vv` pack (server, database, queue, gateway, user, cloud and others, drawn
  from Lucide) and the plugins' packs. A click inserts the `prefix:name` name, which works in
  `architecture-beta` (`service api(vv:servidor)[API]`) and in flowchart nodes
  (`api@{ icon: "vv:servidor", label: "API" }`).

**Template…** starts a whole diagram (flowchart, sequence, C4 context and container,
architecture with icons, class, state, ER, Gantt, mind map and timeline).

Where the diagram is saved:

| Origin | Save |
| --- | --- |
| A ` ```mermaid ` block in a workspace `.md` | Replaces only the block's body, at the same line. |
| `{{> diagram docs/diagramas/x.mmd}}` | Rewrites the `.mmd`. |
| A diagram generated from the project (map, flows, endpoint sequence) | Has no file: **Save as .mmd…** creates one in `docs/diagramas/` and copies the `{{> diagram ...}}` directive to paste into the document. |

If the file changed since the diagram was opened (another person, Git, the AI), the editor refuses
to save and asks you to reopen it, instead of overwriting. **Open .mmd…** lists the
project's diagrams; **Copy Markdown** and **Copy SVG** take the diagram elsewhere.

The **pen** in the preview bar turns the preview into a drawing layer over the diagram, like marking
up a whiteboard in a meeting: pen, highlighter, six colors, two thicknesses, an eraser (click a
stroke), undo and clear. The strokes go into the diagram's code as a comment line that Mermaid
ignores (`%% vvpost-desenho [...]`), in the diagram's coordinates: saving the diagram saves the
drawing, `Ctrl+Z` in the code undoes it, and it shows wherever the app draws the diagram (preview,
PDF, exported images). With the pen on, `Ctrl+Z` undoes the last stroke, `Ctrl+Shift+Z` (or
`Ctrl+Y`) redoes it, `Delete` clears and `Esc` turns the pen off; with the focus in the code, the keys
stay with the editor. To leave more room to see and draw on small screens, the arrows on the edge of
the palette and of the code collapse each panel to a thin strip that opens it again; the shortcuts
are `Ctrl+B` (palette) and `Ctrl+J` (code), and the choice is remembered.
**Export** saves the diagram as PNG (1×, 2× or 3×) or SVG, in the light or dark theme, with a background color
of your choice or a transparent background.

## C4 levels from the code

`{{> c4}}` draws the context from the catalog. The two levels below come from the repository's code, read without
running anything, and are also assembled on every build:

```markdown
{{> c4 containers}}
{{> c4 components src/Api/Features}}
```

- **Containers** (`containers`, `conteineres`): each service of the `compose.yaml` (or `docker-compose.yml`) at the
  root and each folder with a `Dockerfile` that compose doesn't build is a container, with the technology from the
  `FROM` images. A service with a database image (Postgres, MySQL, SQL Server, Oracle, MongoDB, Redis...) or a queue
  image (RabbitMQ, Kafka, NATS...) becomes a `ContainerDb` or `ContainerQueue`; the database the code uses and the
  queues it consumes come from the [backend facts](#backend-facts), and the database connector gives the name and the
  tables. Each container says the catalog API it exposes (the connector with routes in the code, and the ones in the
  same family or with the same base URL), its routes and its background jobs; each outside API is linked to whoever
  calls it in the code (`depends_on` links the services). Without compose or a Dockerfile, the project is a single
  container that calls the catalog APIs. Infrastructure as code counts too: functions (Lambda, Azure Functions), App
  Service, ECS and Cloud Run become containers (a SAM function with its `CodeUri` folder), API Gateway and API
  Management forward to whoever names them, and databases (RDS, DynamoDB, Azure Postgres), storage (S3, Storage) and
  queues (SQS, SNS, Service Bus) link to whoever references them in Terraform (`aws_db_instance.db.endpoint`) or in the
  template (`!Ref`, `!GetAtt`). With one application in the code and one in the infrastructure, both are the same
  container.
- **Components** (`components <folder>`, `componentes <pasta>`): each area of the folder (the same as
  `{{> codemap}}`) is a component, with its files, routes, tables and jobs. The "Uses" arrow comes from the `using`,
  `import` and `require` lines that name another area; an area almost all the others use (accounts, permissions)
  says "used by N areas" instead of one arrow from each. Tables link the area to the database, queues to the queue,
  and an HTTP call matched to a connector to the outside API.

A hand-written diagram is still the place for what the code doesn't say (people, team boundaries, systems without a
connector), and the lint below checks it against the catalog.

## C4 diagrams that don't go stale

A generated diagram (`{{> map}}`, `{{> c4}}`, `{{> flows}}`) comes from the catalog on every build
and never goes stale. A hand-written C4 says more (people, databases, queues, team boundaries), but
it ages quietly: the new service isn't added, the removed one is still there, and no reference
breaks. To handle that, lint compares each C4 diagram (`C4Context`, `C4Container`, `C4Component`,
`C4Dynamic`, `C4Deployment`) in `docs/`, in a ` ```mermaid ` block or a `.mmd`, against the catalog.
A flowchart (`flowchart`, `graph`) or an `architecture-beta` diagram is included too when it has
some `%% vvpost:` annotation (that's how the team says the diagram is an architecture one): nodes,
`subgraph`s and `service`/`group`s are the elements, and arrows are the relations.

In the preview, the PDF and the images the app exports, a C4 diagram's lines run behind the boxes and
go around the ones they don't connect, and each label moves to a free stretch of its own line, on a
small background plate: no line crosses a text.

Each element of the diagram is bound to a connector or flow by name (the alias or label equal to the
name or the id, with or without the version) or by an annotation, which Mermaid treats as a comment:

```mermaid
C4Container
  title Contêineres
  %% vvpost:cover connectors
  Person(cliente, "Cliente")
  System_Boundary(loja, "Loja") {
    Container(pedidos, "Pedidos", "Node")
    Container(gw, "API Gateway", "Kong")
  }
  System_Ext(frete, "Transportadora")
  Rel(cliente, gw, "Compra", "HTTPS")
  Rel(gw, pedidos, "Encaminha")
  %% vvpost:bind frete connector:connector.frete.v1
  %% vvpost:ignore connector:connector.debug
```

| Annotation | What it does |
| --- | --- |
| `%% vvpost:bind <alias> connector:<id>` (or `flow:<id>`, several per line) | Binds the element to the catalog item. Bound to a base connector with no endpoints, the element represents the whole family. An element with an annotation isn't bound by name. |
| `%% vvpost:cover connectors flows` | This diagram must show every connector (or flow) in the project. With no `cover` at all, it's enough for each connector to appear in some architecture diagram. |
| `%% vvpost:ignore connector:<id>` | Left out on purpose. |

What lint flags (rules in `vvpost:recommended`, with severity adjustable in the
[team ruleset](lint.md#team-ruleset)):

| Rule | Level | When |
| --- | --- | --- |
| `c4-binding-unknown` | error | An annotation binds to a connector or flow that no longer exists, to an alias that isn't in the diagram, or can't be parsed. |
| `c4-connector-missing` | warning | A project connector with an endpoint that no C4 shows (or that the diagram with `cover connectors` doesn't). The `hint` includes the ready-made `System_Ext(...)` and annotation. |
| `c4-flow-missing` | warning | A flow the diagram with `cover flows` doesn't show. |
| `c4-relation-missing` | warning | A flow's element with no relation (`Rel`, direct or through the boundary) to a connector the flow calls and that's in the diagram. |
| `c4-relation-stale` | info | A flow's relation to a connector it no longer calls. |
| `c4-relation-unknown-element` | error | A `Rel` with an alias the diagram doesn't declare. |
| `c4-syntax` | error | A C4 macro line that doesn't close its parenthesis: Mermaid merges the next line into it without an error. |
| `doc-image-missing` | error | A page that cites a local image that doesn't exist. |
| `c4-element-ambiguous` | hint | An element named after more than one catalog item: say which with `vvpost:bind`. |
| `doc-stale-since-change` | info | In a Git repository, a page with a diagram bound to the catalog, or an ADR, whose connector or flow changed structure (new or removed endpoint, `baseUrl`, `basePath`, auth, inheritance, what the flow calls) after the page's last commit. The message says what changed. A page with uncommitted changes counts as reviewed; after reviewing, any committed change to the page (for example `<!-- vvpost:revisado 2026-10-26 -->`) clears the warning. |
| `doc-code-map` | warning | A copy of the code map (the `- <Area>: ` lines right below `<!-- vvpost:codemap <folder> -->`) in a page or in the repository root's `AGENTS.md`/`CLAUDE.md` with an area or file the code no longer has, or missing ones it does. The hint has the correct line. |
| `doc-fact-missing` | error | Backend fact citation (`` `table:x` ``, `` `config:x` ``...) the code no longer has. The hint has the similar name that exists. |
| `code-integration-uncataloged` | info | HTTP integration in the code (typed client or written host) that no catalog connector describes ([external integrations](#external-integrations)). |
| `code-flag-unread` | warning | Feature flag the configuration sets and the code no longer reads ([feature flags](#feature-flags)). |
| `code-metric-missing` | warning | Alert or dashboard that queries a service metric the code no longer emits ([observability](#observability)). |
| `code-vvcloud-no-otel` | warning | App on VVCloud without the OpenTelemetry SDK and the OTLP exporter: the route signals never open ([observability](#observability)). |
| `backend-invalid` | error | Invalid backend contract: JSON, schema or a kind's attributes ([backend contract](#backend-contract)). |
| `backend-stale` | error | Contract object recorded from the code (`origin: extracted`) that the code no longer has. |
| `backend-drift` | warn | Extracted contract attribute that differs from the code. |
| `backend-link-missing` | warn | Contract object link to an object that doesn't exist. |
| `backend-undeclared` | warn | With `strict: true`, code object the contract doesn't declare. |
| `code-queue-unpaired` | warning | Queue consumed in the code that nothing publishes to (when the repository has any producer), or IaC queue no code publishes to or consumes. |
| `code-publish-unconsumed` | info | Channel the code publishes to with no consumer or IaC resource in the repository: check the name, or cite `` `publish:x` `` on the page about the integration with the other service. |
| `code-route-unprotected` | warning | Route that requires neither login nor a policy in the code (not by its group, a `FallbackPolicy` or a `facts.access` marker) and that the catalog doesn't mark as public (`requiresAuth: false`). |
| `code-route-auth-mismatch` | warning | The endpoint's `requiresAuth` says the opposite of the route: it requires credentials and the route is anonymous, or it's public and the route requires login or a policy. |
| `code-error-uncataloged` | warning | Error code the code returns (`error:X`) that no catalog response example, description or page cites. Only when the catalog already has an error response example. |
| `db-table-missing` | warning | A table the code model maps that no schema saved in `databases/` has: the migration is missing in the database, or the saved schema is old. |
| `db-table-unmapped` | info | A database table (from the saved schema) with no entity in the code; the migration tools' own tables are left out. Only when the code has tables. |
| `db-column-drift` | warning | A column of the EF Core model (the migrations' snapshot) that the database doesn't have, or has with another type. |
| `db-snapshot-stale` | warning | The saved schema of a database is older than the newest migration in the code (by the database's migrations table): apply it and refresh the schema. |
| `doc-fact-copied` | info | A code table, configuration key, queue, job or permission name written by hand in inline code: the citation (`` `permission:x` ``) is checked. |
| `doc-widget-network` | warning | Live block (` ```widget ` or `docs/widgets/*.html`) that fetches something from the network (CDN, `fetch`, outside image): the block CSP blocks it, and it would break silently ([live blocks](#live-blocks)). |
| `doc-syntax-deprecated` | warning | Old Portuguese syntax (`{{> eventos}}`, `{{> acesso}}`, `{{> c4 conteineres}}`, `tipo:`, `herda:`, `ordem=`...) with the English line ready; `vvpost lint --fix` rewrites it ([English syntax](#english-syntax)). |
| `doc-extends-orphan` | warning | A section with `{#id}` in a page with `extends:` that overrides a section the base no longer has. |
| `doc-extends-broken` | error | A base (`extends:`) that doesn't exist or closes a cycle. |
| `doc-template-unfilled` | warning | A section the base page requires (`requires:` in its header) that the page extending it kept with the base's text, or doesn't have. |
| `doc-type-unknown` | warning | A `type: <plugin>/<id>` that no enabled plugin brings, or a `type: <id>` that two bring. |
| `doc-type-figures` | warning | A page of a plugin type with fewer figures of a view (`{{> figura vista=...}}`) than the type asks for. |
| `doc-supersedes` | warning | A superseded page whose status doesn't say so. |
| `doc-supersedes-missing` | error | A `supersedes:` with an id or path no page has. |
| `doc-proposal-pending` | info | An open [proposal](#proposed-change-before-the-code) with something in `affects:` that doesn't exist yet or a requirement without proof: the list of what is left. |
| `doc-proposal-done` | info | An accepted proposal with everything it planned already in the project: mark it `status: done`. |
| `doc-affects-missing` | error | An `affects:` item (connector, endpoint, flow or code fact) that the catalog or the code no longer has. |
| `doc-req-unproven` | warning | A [requirement](#requirements) (page with `type: requirement`) that no scenario, flow case or flow lists in `requirements`. |
| `doc-req-missing` | error | A `{{> req id}}` or a test's `requirements` with an id no requirement page has, or the same id on two pages. The hint has the similar id. |
| `doc-certified-changed` | warning | A [certified](#certification-what-a-person-reviewed) page, endpoint or scenario that changed afterwards: review it and certify again (`vvpost certify <item>`). |
| `doc-certified-missing` | warning | A certified item in `vvpost.certified.json` that no longer exists in the project. |
| `hint-doc-missing` | error | A live hint (`hints`, [tests.md](tests.md#live-hints)) pointing to a page or anchor that doesn't exist. |
| `doc-translation-stale` | warning | A translation whose native page changed after it was translated (the hash in its `vvpost:translation-of` mark no longer matches). |
| `doc-translation-orphan` | warning | A translation (`page.<language>.md`) with no native page next to it. |
| `doc-page-outside` | warning | A page in `docs/` that nothing includes from the document source (`{{> include}}`, `cell`, `extends`) and `vvpost.publish.json` doesn't publish. Translations and `docs/templates/` don't count. |
| `doc-unknown-reference` | error | In any page (ADRs included), an inline-code reference that no longer exists: `` `connector/endpoint` `` or `` `connector/endpoint/scenario` `` of a connector that exists, or an id with the project's id prefix (`connector.x`) that no connector or flow has. `vvpost validate` already checks `{{> ...}}` directives. |

The finding points to the line in the diagram or page: in the app, the **Lint** panel opens the
file; in CI, `vvpost lint` fails a C4 bound to something removed (and, with `--fail-on warn`, a new
connector that was left out); over MCP, the write that creates a connector already returns in
`lint.new` that the C4 doesn't show it, with the Mermaid snippet to add.

### Automatic fixes

VVPost fixes what's structural on its own, in each diagram's syntax: it adds the element and the
`%% vvpost:bind` for the missing connector (or flow), already with the relations from the diagram's
flows that call it; adds the relation a flow makes that the diagram doesn't show; removes the element
bound to something that no longer exists, with its relations; removes the relation the flow no
longer makes and the leftover annotation. Labels, descriptions and the surrounding text are left for
whoever reviews.

| Where | How |
| --- | --- |
| App | The **Fix diagrams** button in the **Lint** panel (appears when there's something to fix): shows the lines going out and coming in and saves on confirmation. |
| CLI | `vvpost lint --fix`: fixes, lists the files under `corrigido: ...` (fixed) and runs lint. |
| MCP | `fix_diagrams`: without `apply`, the plan; with `apply: true`, it writes (`codes` and `file` filters). |

## Documentation in more than one language

A page can have translations next to it: `docs/page.md` is the page in the project's native
language and `docs/page.<language>.md` is a translation (`guide.en.md`, `guide.pt-BR.md`; a BCP 47
code, case doesn't matter). The same goes for the project document (`docs/projeto.en.md`), diagrams
(`context.en.mmd`) and a connector's written docs (`x.connector.vvpost.en.md`). The native language
is `language` in `vvpost.docs.json` (`pt-BR` when it's missing). With no translation file, nothing
changes: the project has a single language. The text VVPost writes into the document (headings such
as Contents and Path parameters, table labels, diagram notes and the exported site's frame) follows
the document's language: English for `en` and any language other than Portuguese, Portuguese for
`pt-BR`.

Assembling in another language swaps every included page and diagram for its translation when it
exists; what has no translation comes in the native language, and the assembly lists it. A
translation keeps, on its first line, a `<!-- vvpost:translation-of <hash> -->` mark with the hash of
the native page it was translated from (Markdown doesn't show it; in a diagram it's a
`%% vvpost:translation-of <hash>` Mermaid comment), and the `doc-translation-stale` lint warns when
the native page changes afterwards.

In the app:

- **Explorer.** Translations sit inside the native page, like file nesting in VS Code: `guide.md`
  shows the codes of its translations, and the arrow lists `guide.en.md` and the others. Clicking the
  page opens the translation in the interface language when there is one, otherwise the original.
  An out-of-date translation shows **out of date**. **Translate to…** in the context menu asks for
  the language code and creates the translation next to the page, starting from the original text.
- **Page tab.** A page with translations shows a language switch that opens the same page in the
  other language. In an out-of-date translation, a banner offers **Open the original** and, once
  you've checked the text, **Mark as up to date** (it saves the hash of the current original page).
  In the terminal, `vvpost docs translated <translation.md>...` does the same.
- **View.** When some page has a translation, a language switch picks the language of the whole
  document. It opens in the interface language when there is a translation; the badge counts the
  pages that came in the original language. **Save PDF** and **Save .md** suggest the name with the
  language (`documentation.en.pdf`).
- **Export and site.** `export_docs` and the exported PDF write one file per language
  (`docs.en.pdf`), and the site (`vvpost docs export`) has the native language at the root and each
  translation in `/<language>/`, with a language switch in the header and `hreflang` on every page.
- **MCP.** `write_docs_page { file: "docs/guide.md", lang: "en" }` writes the translation already
  up to date; `get_docs_project` lists translations and the out-of-date ones, and writing the native
  page returns `staleTranslations` ([MCP](mcp.md)).

## Documentation templates

| Template | For |
| --- | --- |
| `api-guide` | API guide: overview, authentication, environments, reference. |
| `c4` | C4 architecture: context (`{{> c4}}`), containers (`{{> c4 containers}}`) and components, assembled from the catalog and the code. |
| `arc42` | The 12 arc42 sections; 9 assembled from the project: context (`{{> c4}}`), building blocks, runtime, deployment, and the concept, ADR and requirement pages listed by `{{> pages}}`. |
| `diataxis` | Tutorials, how-to guides, reference and explanation; each quadrant lists its pages by `type:` (`tutorial`, `guide`, `explanation`). |
| `adr` | Architecture decision records, with the index of the `type: adr` pages. |

Applying a template swaps the text and format, keeping the title, subtitle, organization, version,
logo and source file. Project templates live in `docs/templates/` and go to Git; personal ones live
in the user's folder.

## Custom design and the paged view

For a document laid out page by page (a user manual, a data sheet), the template gets `design`:

```json
"design": {
  "css": "design/theme.css",
  "fonts": [{ "family": "Russo One", "file": "design/fonts/RussoOne-Regular.ttf" }],
  "cover": "design/cover.html",
  "frame": "design/page.html",
  "icons": "design/icons"
}
```

- `css`: the document's stylesheet. No `@import`, no `url()` and no HTML; the page has no network.
- `fonts`: bundled fonts (`.woff2`, `.woff`, `.ttf`, `.otf`, up to 2 MB each), embedded in the page.
- `cover`: the cover in HTML, with `{{title}}`, `{{subtitle}}`, `{{version}}`, `{{date}}`, the document's header fields
  (`capa-titulo: ...` fills `{{capa.titulo}}`), `{{field|default}}`, `{{#field}}...{{/field}}` (only when the field is
  set) and `{{> figura vista=lado cotas=...}}` (the figure: the ready image in the `figura-lado` field, with the
  dimensions in `figura-lado-cotas`, or the one the document's renderer generates; see below).
- `frame`: the frame of every page, with `{{conteudo}}`, `{{secao}}` and `{{page}}`.
- `icons`: the folder of `.svg` icons, used in the text as `:icone[name]`.

Design paths are relative to the workspace; with a leading `/`, to Shared; with a leading `plugin:<id>/`, to the folder
a plugin brings in `contributes.docFiles` ([plugins.md](plugins.md)). This way the same manual template works in
several repositories without a copy: `"css": "plugin:my-kit/theme.css"`. It only works with the plugin installed and
enabled; without it, the editor shows the error in the log and the PDF is not produced. The same prefix works in a page:
`extends: plugin:my-kit/modelos/manual.md`, `{{> include plugin:my-kit/trechos/garantia.md}}` and
`{{> widget plugin:my-kit/widgets/preview.html}}`; Section origins shows what came from the plugin.

**Generated figures.** With `figuras: <plugin>/<renderer>` in the document header, a `{{> figura ...}}` with no ready
image comes from the renderer of an enabled plugin (`contributes.renderers`, [plugins.md](plugins.md)), which receives
the directive's attributes and the header fields. With the OpenSCAD tool, `modelo: assembly.scad` and
`{{> figura vista=lado estilo=traco cotas=comprimento,altura}}` put the model's line-art outline on the cover, as a
vector, with the envelope dimensions. The figure is kept in the app data by the hash of the request and is redone only
when a file the renderer read (the `.scad` and what it includes) or the plugin version changes; the first time can take
as long as building the tool's image. What fails shows up in the editor log, and the figure comes out empty.

With a design, the source document is written in pages and in the design's blocks:

| Markdown | HTML |
| --- | --- |
| `::: pagina {secao="Operation"}` ... `:::` | one page (`section.page`) inside the frame |
| `::: name` ... `:::` (more `:` for the outer one) | `div.name`; with only text inside, no paragraph |
| `{.class key="value"}` on the line before a block | the attributes on the next block (`eyebrow="..."` on a heading adds the small line above it) |
| `:span[text]{.class}`, `:sig[DANGER]{.danger}`, `:icone[eye]` | the inline element |
| `\| Weight {th} \|` | header cell (`{.class}` at the end of a cell goes to it) |
| ` ```chamadas ` with `imagem: 2400x700`, `"1": [x%, y%, dx%, dy%]` and `seta1: {d, classe, ponta, id, cor}` | the numbers and arrows over the figure |
| `{{> sumario}}` | the table of contents from the pages' `{.big}` headings, with the page number |

The editor gets the **Paged view** preview: the same print document the PDF prints (same stylesheet, fonts, breaks and
images), page by page. The parity test (`test/docs-design-paridade.test.ts`) opens the document on screen and printed
and checks that every text in the PDF sits where the screen draws it.

## From AI (MCP)

The MCP server steers the AI to document in VVPost instead of creating loose `.md` files: the
`initialize` instructions say so, the `vvpost://docs/guia` resource has the full guide and
`vvpost://docs/modelos` the templates, and the `documentar_projeto`, `documentar_conector` and
`aplicar_template` prompts walk through the steps. The tools are `get_docs_project`,
`save_docs_project`, `write_docs_page`, `save_docs_template`, `generate_docs` and `export_docs`,
which writes the PDF in the template's standard and, with `pages`, returns the pages the AI wants to check as
images at the page's real size, text or HTML, instead of a browser screenshot ([mcp.md](mcp.md#project-documentation)).

Every AI write returns the assembled document, with the diagnostics, the directives the change broke
(a `{{> endpoint ...}}` for a deleted connector, for example) and the exported PDFs that went stale.
`find_references` shows where a name appears in pages, diagrams and the document, to rename or
delete without leftovers, and `replace_references` does the replacement in the catalog and the pages
in a single batch.

### Documentation that follows the code

For the documentation to change with the code, the VVPost rule must be in the code repository's
instructions file. `install_agent_rules` (from the agent itself) or
`vvpost docs agents --out CLAUDE.md` (or `AGENTS.md`) adds a short snippet, once, pointing to the
workspace and the project. With it, when changing the code, the agent updates the catalog and the
affected pages and diagrams and regenerates the PDF
([code and documentation together](mcp.md#code-and-documentation-together)).

### Sync from the code diff

A backend is more than endpoints: tables, queues, jobs, configuration variables, permissions, dependencies and
modules show up in pages and diagrams too. The diff sync reads what changed in the code since the last finished
sync (`git diff` against the base saved in `.vvpost/docs-base`, or `HEAD`, plus new files), takes each file's
facts before and after, and:

- **swaps on its own** the name that changed in every `.md` page and `.mmd` diagram in the workspace (and in the
  root `AGENTS.md`, `CLAUDE.md` and `README.md`) that cites it. For a route, the page's parameter names stay
  (`GET /pedidos/{id}` becomes `GET /encomendas/{id}`);
- **returns only what's left**, with file and line: a page citing something that left the code, a new route
  outside the catalog, an outgoing call no connector describes, a catalog endpoint with the old path, a new fact
  no page cites (a new package only when it is a production one: one in `devDependencies` or `testImplementation`
  needs no page), a package version a page cites.

Routes, HTTP calls, manifest dependencies (package.json, requirements, csproj, pom, go.mod, Gradle, pyproject) and
modules (a code folder that appeared or disappeared) come from VVPost; other kinds come from plugin fact sources,
with a stable id (a table renamed by a migration is the same table). Tests, generated folders and the workspace
itself are left out. Nothing runs the code or calls an AI model.

What has no framework pattern (a hand-written router, a map of consumers, a list of jobs, an object of roles, a DTO
field, an error code) the sync checks from the other side, without knowing the language: the names the pages and
the catalog cite. Four rules over the lines of the diff, the same in C#, Java, Python, Go, Node or anything else:

| Kind | When it fires |
| --- | --- |
| `path` | A URL path written as text (`"/pedidos/{id}"`, `r"^/pedidos/([\w-]+)$"`) entered a file that already declares a catalog path with the same start, left the code while the catalog still has it, or was renamed |
| `name` renamed | A line replaced by another of the same shape where a cited name gave way to another (`"cep": x` becomes `"cepEntrega": x`) |
| `name` removed | A cited name was in a changed file and is no longer in any code file (the `X-Api-Key` header) |
| `name` new | A new line next to an existing one of the same shape, with a name the page describes as an item (first table column, start of a list item, catalog field) and another nobody cites (`["estoquista"] = ...` below `["atendente"] = ...`) |

Left out: a local variable (renamed in the whole file and still present in another, or assigned with `=`), comments,
sentences in quotes, generated files, migrations, `AGENTS.md` and `CLAUDE.md` (which cite code patterns, not the
system) and decisions (ADRs, which record what held at the time).

It's the same list in three places: `vvpost sync` in the terminal (no options; `--code` for only this),
`sync_code` over MCP (one call after changing the code) and the `doc-code-pending` finding in the lint, which the
app shows in the lint panel without changing anything; the Code and pages section of the Backend tab replaces and marks up to date. With the pending items resolved and the code
committed, `vvpost sync --done` (or `sync_code { done: true }`) marks the docs up to date, and the next comparison
starts from there; committing `.vvpost/docs-base` shares that base with the team.

#### Documentation in a repository separate from the code

When the documentation lives in a repository of its own, tell `vvpost.docs.json` where the code is:

```json
{ "code": { "root": "../my-backend" } }
```

The path is relative to the workspace (or absolute) and points to the clone of the code repository; a folder
inside it counts as the whole repository. With it, the diff sync compares the code's Git history (the base in
`.vvpost/docs-base` becomes a code commit) and renames in the pages of the documentation repository, writing
nothing to the code one. Citations (`table:x`, `dependency:x`), the backend contract (`vvpost backend`),
`{{> codemap}}`, `{{> facts}}`, the lint and the command that regenerates the spec (`source.command`, which runs
at the code root) read the code there. In findings, the place in the code is relative to the code repository and
the citation is relative to the documentation one. In the documentation repository's CI, clone the code one at
the same path before `vvpost sync --code --check`.

## From the terminal

```bash
vvpost docs init --template c4 --title "Plataforma de Pagamentos"
vvpost docs templates
vvpost docs types
vvpost docs --strict --out build/documentacao.md
vvpost docs agents --out AGENTS.md
```

## Repository files

The project can also write the repository's own `.md` files: the README, the guides in `docs/`, the
package READMEs. Each one gets its source in the project and comes out generated, so the tables, the
numbers and the diagrams come from one place and the files never drift. VVPost's own repository works
like this: the pages live in `vvpost/docs/repo/` and `vvpost docs files` writes them back to the
repository.

```json
{
  "language": "en",
  "repository": { "pages": "docs/repo", "root": "..", "diagrams": "svg", "assets": "docs/assets/diagrams" }
}
```

| Field | What it does |
| --- | --- |
| `pages` | The workspace folder with the source pages, laid out like the repository: `docs/repo/README.md` writes `README.md` and `docs/repo/docs/cli.md` writes `docs/cli.md`. Write links as they work in the repository. |
| `root` | The repository root, relative to the workspace (default `..`). It must contain the workspace. |
| `diagrams` | `svg` (default), `png` or `code`: how Mermaid diagrams come out. |
| `assets` | The folder for the diagram images, relative to the root (default `docs/assets/diagrams`). VVPost owns it: an image the pages no longer use is removed. |
| `banner` | A first-line HTML comment in each generated file saying where its source is (default `true`; GitHub doesn't show it). |

The README and the guides of VVPost itself use `{{> value}}` for what a file in the repository
decides (the Node version, the Electron major, the performance budgets), so the text changes with the
file, and `{{> table}}` for the agent benchmark table, which `bench/agentes/numeros.mjs --write` computes from the raw
results (`npm run docs` runs it first).

Each page is assembled as written: a page with no directive and no diagram comes out the same as the
source, byte for byte, plus the source line. Directives (`{{> include}}`, `{{> cell}}`, `{{> facts}}`,
`{{> codemap}}`...) are filled in place, with no title block, table of contents or numbering. A
```` ```mermaid ```` block becomes an image (white background, readable in GitHub's dark theme) with
the code in a collapsed **Diagram code** section; the image name carries the hash of the diagram code, so
the same diagram is the same file and the translation reuses it. A translation (`README.pt-BR.md`) comes
out from its own source, without the translation mark. Fact citations stay as written (a guide shows
`` `table:orders` `` as an example), and nothing is masked, but a page with the value of a vault
credential stops the whole generation.

```bash
vvpost docs files --workspace vvpost           # writes what changed and removes what the source no longer generates
vvpost docs files --workspace vvpost --check   # only checks: exits with 1 and lists the files that are out of date
vvpost docs files --workspace vvpost --adopt   # brings a hand edit of a generated file (a merge) back into the source
```

Drawing a new diagram needs the VVPost executable (the installed app, or the Electron from the source
code; `VVPOST_ELECTRON` changes it). `--check` draws nothing: it compares the pages byte for byte and
checks that each image with the expected name exists, so it runs anywhere. The list of what was
generated stays in `vvpost-files.json` in the images folder, which is how a removed page leaves the
repository too. `--adopt` is for the transition and for merges: a generated file edited by hand goes back
to its source when the page has no directive or diagram (otherwise it is listed to edit by hand), and a
translation edited together with its native page keeps the translation mark up to date. In the lint, the source pages don't need to be in the project document
(`doc-page-outside`), and their images are looked up from where the `.md` comes out.

## Secrets

Everything goes through the Secret Sanitizer. Secret variables appear by name only, and saving the
template, the source, a page, a template or a diagram containing the value of a workspace credential
is rejected.

Text is treated as prose: `Authorization: Bearer <token>` or "the password field: required" in a
paragraph stay as they are. What gets masked, with a warning about secret-looking values, is the
value of a workspace credential, a known format (JWT, private key, provider tokens) and the value
after a credential name that looks like one (`Bearer abc123def456`, `password: hunter2024`): a single
word, with letters and digits, that isn't a placeholder such as `<token>` or `SUA_CHAVE`. Responses,
errors and logs that go to the AI follow the strict rule.

### Project artifacts

Use **Explorer → Artifacts → +** or ask the agent to build a dashboard from a saved query. The agent discovers artifacts via `get_docs_project`, writes `docs/artifacts/orders.html` with `write_docs_page` and reads it with `get_source`. Git tracks the HTML. Loaded results stay in the tab.

Replace the three example sources with project IDs or remove unused sources and their rendering code.

```html
<script type="application/json" id="vvpost-sources">
{
  "health": {"kind":"api","connector":"grafana","endpoint":"health","method":"GET"},
  "orders": {"kind":"query","connector":"sales","query":"orders_today","params":{}},
  "guide": {"kind":"docs","file":"docs/operations.md"}
}
</script>
<h1>Grafana</h1>
<output id="status"></output>
<pre id="orders"></pre>
<script>
  const { health, orders } = window.vvpost.data
  document.getElementById('status').textContent = health.status
  document.getElementById('orders').textContent = JSON.stringify(orders.rows, null, 2)
</script>
```

Review sources and the environment before authorizing a run. Optional one-minute refresh works for GET, HEAD and saved queries while the tab is active and visible. Review again after changing environments or editing the artifact.

- Declare up to eight sources. Saved endpoints accept `params.query`, `params.pathParams` and `params.body`. Read `status` and `body`. Saved queries return ordered `columns` and `rows`.
- Read composed Markdown from `guide.markdown`. A saved flow such as `{"kind":"flow","flow":"health"}` returns `outcome`, `nodes` and `cases`. Check flow operations first. Requests and flows can change external systems.
- Use `{"kind":"tool","name":"get_api_catalog","args":{}}` for allowed tools. Other options include `get_schema`, `find_references`, `search_docs`, `validate_body` and eligible read-only plugin commands.
- Keep credentials in connectors. Inline CSS and JS and render values with `textContent`. Scripts receive filtered data up to 1 MiB with no direct network or MCP access. Select only necessary fields at the source. Filtering may miss sensitive free text.

### Project skills

Choose **Explorer → Skills → New skill** and enter a name like `api-review`. Describe when to use it, the instructions and the expected output. Git tracks `docs/skills/api-review.md` with the project. Keep it under 8001 characters and leave credentials out.

- In central chat type `/skill api-review Review order endpoints`. The current text travels with the message, including through the relay queue. You can also ask the agent for a skill by name.
- In MCP, list `get_docs_project.skills`, then read with `get_source` using `kind: "page"` and the path as `id`. Create or edit with `write_docs_page` using `file` and `markdown`.
- In the VVBuilder pipeline editor, verify the target repository, select a stage and link up to four skills. Review the text before validating or saving. Both operations send copies to VVBuilder. Skills apply in binding order and grant no tool permissions.
- After editing a file, reopen the editor, refresh its copy and save. Deleting the original keeps the stage copy until you unlink it and save.

### Live logs

Open **Explorer → Contract → New log stream**. Enter an ID such as `orders` and use `https://{{LOG_HOST}}/events` for SSE or `wss://{{LOG_HOST}}/stream` for WebSocket. Configure environment variables and connector authentication separately. Keep credentials out of URLs. To reuse an existing connector, add a GET endpoint named `logs-sse` or `logs-ws` with a relative path and any required URL query.

1. Select an environment and connect. For [Grafana Loki](https://grafana.com/docs/loki/latest/reference/loki-http-api/), try `wss://{{LOG_HOST}}/loki/api/v1/tail?query=%7Bapp%3D%22orders%22%7D`. Other providers may require a collector forwarding text or JSON over SSE or WebSocket. Example SSE event followed by a blank line:

   ```text
   data: {"timestamp":"2026-12-19T12:00:00Z","level":"error","service":"orders","traceId":"t42","message":"Timeout"}
   ```

2. Click a service, trace ID or error count. Filters search the current buffer. Pausing the display keeps collecting events. Disconnecting or closing the tab clears the buffer.
3. To involve an agent, enable **Share entire buffer with MCP agents**. This includes retained and incoming events outside screen filters. On the app MCP server, `search_logs {}` lists shared streams. Try `search_logs {"streamId":"<id>","level":"error","minutes":15,"limit":20}`. Other filters include `text`, `service` and `traceId`. Treat logs as untrusted data.
4. Disable sharing when finished. Revocation blocks further queries but cannot recall data already sent. Redact sensitive information at the source. Automatic filters may miss secrets in free text.

The buffer holds up to 1500 events per connection. The UI shows up to 200 matches and MCP up to 50 per request. Large frames or bursts may be dropped. No historical backfill. Reading OpenTelemetry JSON envelopes does not start an OTLP receiver.

#### Dashboards and request correlation

Expand a connector and open its **SSE** or **WS** endpoint. **Edit endpoint** opens HTTP settings. While connected, click **Create dashboard**, review the source and authorize execution. The dashboard shows events, errors, warnings and volume by service. Log-only artifacts can refresh every five seconds. The saved HTML references the connector. Events come from an open stream in the same project and environment, independently of MCP sharing.

For a custom dashboard, add this source to `vvpost-sources` and read `window.vvpost.data.events` from JavaScript. Results include `matching`, `counts`, `services`, `rows`, `status` and `discarded`. Totals cover all matching events in the buffer. The limit applies to rows.

```json
{"events":{"kind":"logs","connector":"logs.orders","endpoint":"logs-sse","filter":{"minutes":15,"limit":100}}}
```

Send a **Quick Request** with streams connected. The response includes a **Logs** tab if sent or received headers contain an ID such as `traceparent`, `X-Trace-Id`, `X-Request-Id` or `X-Correlation-Id`. It looks for exact matches across streams in the request's project and environment. VVPost does not inject headers or fetch older events from the provider.
