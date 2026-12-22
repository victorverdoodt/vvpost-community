**English** · [Português](lint.pt-BR.md)

# Rule lint

`vvpost validate` checks whether the files are correct: JSON, schemas, inheritance, and whether the
documentation points to things that exist. Lint checks whether they're good: style and consistency
(names, descriptions, path conventions) and the common mistakes that leave docs and tests
half-done (an endpoint with no example or no scenario, a response without a schema, a credential
outside the vault). Rules are written in [Spectral](https://github.com/stoplightio/spectral)
format, with JSONPath, and the team keeps its own in the project.

Lint runs in the usual three places:

| Where | How |
| --- | --- |
| App | The **Lint** panel in the Catalog's Inspector. Clicking a finding opens its connector, endpoint, scenario, environment or flow. Reloads along with the catalog. |
| CLI | `vvpost lint`, with text, JSON, JUnit and SARIF output ([CLI](cli.md#vvpost-lint)), and `vvpost validate --lint`. |
| MCP | The `lint_project` tool and, after each write, the new findings that write introduced ([MCP](mcp.md)). |

## Default ruleset: `vvpost:recommended`

With no ruleset in the project, these rules apply. Each one's default severity is in the column;
the team's ruleset can change it. An error fails `vvpost lint` and `vvpost validate --lint` in CI. The rule for the
documentation findings: a reference that points to nothing (a citation, hint, base page, superseded page, C4 element
or profile entry that doesn't exist, or something in `affects:` that left the code) is an error; what is stale or
unfinished (a translation behind, a requirement without proof, a template section not filled, code without docs, which
`sync --code --check` already fails) is a warning.

| Rule | Level | What it checks |
| --- | --- | --- |
| `connector-description` | warning | Connector has a `description`. |
| `endpoint-description` | warning | Endpoint has a `description`. |
| `path-kebab-case` | warning | Fixed path segments in lowercase with hyphens (`/pedidos-pendentes/{id}`). |
| `path-no-trailing-slash` | warning | Path without a trailing `/`. |
| `path-no-query-string` | warning | Query in `query`, not in the path. |
| `endpoint-example` | warning | HTTP endpoint with at least one [example response](mock.md). |
| `endpoint-scenario` | warning | Endpoint with at least one [test scenario](tests.md). |
| `example-schema` | warning | An example response with a body has a `schema`. |
| `secret-not-marked` | warning | An environment variable with a credential-like name (`...TOKEN`, `...SECRET`, `password`, `apiKey`...) is marked `isSecret`. |
| `endpoint-success-example` | info | Among the example responses, one with a 2xx status. |
| `endpoint-requires-auth` | info | HTTP endpoint with `requiresAuth` (requires a credential or is public), which the [access gate](tests.md#access-gate-requiresauth) in `vvpost run` checks. |
| `scenario-status-assertion` | info | Scenario with a `status` assertion. |
| `flow-description` | info | Flow has a `description`. |
| `connector-auth-consistent` | warning | A connector's endpoints use the same auth. With auth on the connector (or inherited), it flags the endpoint that sends the auth's header itself (replacing the credential just there) or another credential header, and the scenario that replaces that header. With no auth on the connector, it flags when only some endpoints send a credential in a header, when each uses a different header, or when all of them send it by hand: the way forward is connector auth with the credential in a secret variable. |
| `doc-references-endpoint` | info | A `.md` page in `docs/` that references some endpoint: by directive (`{{> endpoint ...}}`, `{{> connector ...}}`, `{{> reference}}`), by the `<connector>/<endpoint>` id, or by `METHOD /path` in the text. An architecture page may cite none; that's why the level is info. |
| `c4-binding-unknown` | error | A C4 diagram with a `%% vvpost:bind` annotation for a connector or flow that no longer exists ([C4 that doesn't go stale](documentation.md#c4-diagrams-that-dont-go-stale)). |
| `c4-syntax` | error | A C4 macro line that doesn't close its parenthesis (`Rel(a, b, "Calls"`). Mermaid doesn't report it: it merges the next line into this one and the drawing loses what that line had. |
| `doc-image-missing` | error | A page that cites a local image (`![...](img/x.png)` or `<img src>`) that doesn't exist: in the PDF and the site it shows as a broken icon. |
| `code-route-undocumented` | warning | An HTTP route the repository's code declares (Express, Fastify, a `['GET', '/x']` route table, ASP.NET `MapGet` and `[HttpGet]` with the controller's `[Route]` prefix, and the `v{version:apiVersion}` segment of API Versioning as each concrete version (`/api/v1/x`), Spring `@GetMapping`, FastAPI and Flask, Go `HandleFunc("GET /x")`) that no catalog endpoint describes. It only shows when some connector is this code's API (at least half of its endpoints have a route in the code); tests are left out. |
| `code-route-missing` | warning | An endpoint of this code's API connector with no route in the code: the route left or changed its path, and the catalog didn't follow. |
| `code-call-undocumented` | info | An outgoing HTTP call in the code (`fetch`, `axios`, `got`, `HttpClient`, `requests`) to a path that no connector describes: a new integration without a connector. |
| `c4-connector-missing` | warning | A project connector with an endpoint that no C4 diagram shows. |
| `c4-flow-missing` | warning | A flow missing from the C4 diagram with `%% vvpost:cover flows`. |
| `c4-relation-missing` | warning | A flow's element without a relation to a connector the flow calls. |
| `c4-relation-unknown-element` | error | A `Rel` with an alias the diagram doesn't declare. |
| `doc-code-map` | warning | A copy of the code map (`<!-- vvpost:codemap <folder> -->`) in a page or in the root `AGENTS.md`/`CLAUDE.md` that doesn't match the folder's areas and files. |
| `hint-doc-missing` | error | A hint (`hints` on an endpoint or flow) whose page or anchor doesn't exist: the hint would have no preview and no target. |
| `doc-translation-stale` | warning | A translation (`page.<language>.md`, `diagram.<language>.mmd`) whose native page changed after it was translated. See [documentation.md](documentation.md#documentation-in-more-than-one-language). |
| `doc-translation-orphan` | warning | A translation whose native page doesn't exist. |
| `doc-page-outside` | warning | A page in `docs/` that nothing includes in the project document and `vvpost.publish.json` doesn't publish: it shows up in neither the PDF nor the site. |
| `doc-certified-changed` | warning | A page, endpoint or scenario a person certified (`vvpost certify`) that changed afterwards. See [documentation.md](documentation.md#certification-what-a-person-reviewed). |
| `doc-certified-missing` | warning | A certified item that no longer exists in the project. |
| `doc-unknown-reference` | error | A page that cites, in inline code, an endpoint, scenario, connector or flow that no longer exists. |
| `profile-stale-reference` | error | An [execution profile](tests.md#execution-profiles) that cites an environment, connector, flow, tag or `skip` that no longer exists, or that sets a secret variable in `vars`. |
| `profile-selects-nothing` | warning | An execution profile whose selection picks no test. |
| `c4-relation-stale` | info | A flow's relation to a connector it no longer calls. |
| `doc-stale-since-change` | info | An architecture page (a diagram bound to the catalog, or an ADR) whose connector or flow changed structure after the page's last commit, according to Git history. |
| `doc-code-pending` | warn | What the [diff sync](documentation.md#sync-from-the-code-diff) would leave pending: a page citing a code fact (route, dependency, variable, table...) that was removed or renamed since the last finished sync, or a new fact no page cites. The lint changes nothing; `vvpost sync` swaps the renamed name. |
| `tokens-invalid` | error | A [brand](brand.md) tokens file that isn't valid DTCG: an alias that doesn't resolve, a cycle, an invalid type or value, a malformed `$extensions.vvpost`. |
| `tokens-contrast` | error | A color pair in `$extensions.vvpost.contrast` below the minimum, in each mode. |
| `brand-code-drift` | error | A CSS variable or `createTheme` key mapped in `$extensions.vvpost.code` with a value different from the token. |
| `brand-hardcoded-color` | warning | A hand-written color in the code that is a token's value; the `hint` says how to use the token. |
| `brand-unknown-color` | warning | A hand-written color that isn't part of the brand; the `hint` names the closest token. |
| `brand-font` | warning | `font-family` or `fontFamily` outside the tokens' fonts. |
| `brand-spacing` | warning | `margin`, `padding` or `gap` in px/rem outside the tokens' spacing scale; the `hint` names the closest value. |
| `c4-element-ambiguous` | hint | A C4 element named after more than one catalog item. |
| `path-params-camel-case` | off | Path parameters in camelCase (`{pedidoId}`). |
| `name-capitalized` | off | Connector, endpoint, scenario, flow and environment names starting with a capital letter. |

The ones that are off come in with `extends: [[vvpost:recommended, all]]` (same as `vvpost:all`) or
by turning them on one by one in the ruleset.

## Team ruleset

Lint looks in the project folder for `.vvpost/ruleset.yaml` (or `.yml`, or `.json`) and, for teams
already on Spectral, `.spectral.yaml`. In a workspace with projects, a project without a ruleset
uses the root's. `vvpost lint --ruleset <file>` uses a different one.

```yaml
extends:
  - vvpost:recommended          # or [vvpost:recommended, all], or [vvpost:recommended, off]
  - ./regras-da-empresa.yaml    # another ruleset in the repository, relative to this file
rules:
  endpoint-description: error   # change the severity: error, warn, info, hint or off (or 0 to 3, or false)
  endpoint-scenario: off
  path-params-camel-case: true  # turn on a rule that's off, at its own severity
  id-do-endpoint-kebab:
    description: Id de endpoint em kebab-case
    message: "id {{value}} fora do kebab-case"
    hint: Renomeie com replace_references para não quebrar a documentação.
    severity: warn
    given: $.connectors[*].endpoints[*]
    then:
      field: id
      function: casing
      functionOptions: { type: kebab }
overrides:
  - files: ["legado/**"]        # globs relative to the project folder
    rules:
      endpoint-description: off
```

A rule has `given` (a JSONPath, or a list), `then` (a function, or a list, with an optional
`field`) and `severity` (`warn` if missing). `message` accepts `{{error}}` (the function's message),
`{{description}}`, `{{path}}`, `{{property}}` and `{{value}}`. `hint` is VVPost's own: it says how
to fix the problem, and the agent receives it along with the finding. `recommended: false` leaves
the rule off until someone extends with `all`. `aliases` works as in Spectral
(`given: "#Endpoint.path"`).

### The document rules read

`given` is a JSONPath over the project, as it is in the files (without inheritance resolved):

| Path | What it is |
| --- | --- |
| `$.connectors[*]` | Connector: `id`, `name`, `description`, `extends`, `config`, `endpoints` |
| `$.connectors[*].endpoints[*]` | Endpoint: `id`, `name`, `method`, `path`, `headers`, `query`, `bodySchema`, `body`, `plugin`, `scenarios`, `examples` |
| `$.connectors[*].endpoints[*].scenarios[*]` | Scenario: `id`, `name`, `overrides`, `assertions`, `dependsOn`, `capture` |
| `$.connectors[*].endpoints[*].examples[*]` | Example response: `name`, `status`, `headers`, `body`, `schema` |
| `$.environments[*]` | Environment: `id`, `name`, `variables` (`{ NAME: { type, value, isSecret } }`) |
| `$.flows[*]` | Regular flow (base and request flows are already connectors and endpoints): `id`, `name`, `description`, `nodes`, `edges` |
| `$.docs[*]` | A `.md` page in `docs/` (excluding `docs/export`): `file`, `title`, `headings`, `text`, `directives`, `references.connectors`, `references.endpoints`, `header` (the header fields, with the key normalized: `tipo` becomes `type`), `type` (the `type:` in lowercase) and `docType` (`<plugin>/<id>`, when the type comes from an enabled plugin) |
| `$.docs[*].sections[*]` | A page section: `title` (without the `{#id}`), `id`, `level`, `line` and `text` (up to the next heading of the same level or above, subsections included) |
| `$.docs[*].citations[*]` | A `{{> ...}}` directive on the page: `directive` (today's name: `value`, `figura`, `endpoint`...), `arg` (what it cites), `line`, `section` |
| `$.docs[*].numbers[*]` | A number with a unit written by hand, outside code blocks, inline code, directives, links and HTML: `value` (`1.234,5 g` becomes `1234.5`), `unit` (`mm`, `bar`, `g`, `J`, `N·m`, `%`, `°C`...), `text` (as written), `line`, `section` |
| `$.diagrams[*]` | An architecture diagram in `docs/` (C4, or a flowchart and `architecture-beta` with `%% vvpost:`) (a ` ```mermaid ` block or `.mmd`): `file`, `line`, `type`, `title`, `elements` (`alias`, `macro`, `kind`, `external`, `label`, `technology`, `description`, `parent`, `line`), `relations` (`from`, `to`, `label`, `technology`, `line`), `bindings`, `covers`, `ignores` |
| `$.auth[*]` | Each connector's auth with inheritance: `connector`, `auth` (the type, or `null`), `from`, `authHeader`, and per endpoint (`id`) the `credentialHeaders` it sends on its own, including those of its scenarios (`scenarios[].credentialHeaders`); the `connector-auth-consistent` rule reads from here with the `authConsistency` function |
| `$.drift[*]` | Divergence between the documentation and the catalog: `code`, `message`, `hint`, `file`, `line` (the `c4-*`, `doc-unknown-reference`, `doc-image-missing`, `code-*`, `doc-code-map`, `doc-stale-since-change`, `doc-code-pending`, `hint-doc-missing` and `doc-translation-*` rules read from here with the `drift` function) |
| `$.tokens[*]` | A [brand](brand.md) token: `name`, `type`, `value` (resolved, as text: `#bd948a`, `8px`), `modes`, `description`, `file`, `line` |
| `$.brand[*]` | A brand finding: `code`, `message`, `hint`, `file`, `line`, `label`, `token` (the `tokens-*` and `brand-*` rules read from here with the `drift` function) |

Shared connectors and those in a project's Shared area are left out: they're read there, not
edited.

A finding on a section, citation or number comes out on its line; on a `header` field, on the field's line. Example: a
technical number only through `{{> value}}` on manual pages, and the header status from a closed list:

```yaml
rules:
  numero-a-mao:
    message: "{{value}} written by hand; cite it with {{> value}}"
    severity: error
    given: "$.docs[?(@.type == 'manual')].numbers[*].text"
    then: { function: falsy }
  page-status:
    given: $.docs[*].header.status
    then: { function: enumeration, functionOptions: { values: [draft, published] } }
```

JSONPath follows Spectral's dialect: `$`, `.name`, `['name']`, `[0]`, `[-1]`, `[0:2]`,
`[get,post]`, `*`, `..` and `[?(...)]` filters with `@`, `@property`, `@path`, `==`, `===`, `!=`,
`!==`, `<`, `<=`, `>`, `>=`, `&&`, `||`, `!`, `.length` and the methods `match`, `test`,
`includes`, `startsWith`, `endsWith`, `toLowerCase`, `toUpperCase` and `trim`. The filter is
interpreted, never executed as JavaScript: a ruleset is data, not code.

### Functions

Spectral's built-ins, with the same options: `truthy`, `falsy`, `defined`, `undefined`, `pattern`
(`match`, `notMatch`, with `/regex/flags` or just the text), `casing` (`flat`, `camel`, `pascal`,
`kebab`, `cobol`, `snake`, `macro`, with `disallowDigits` and `separator`), `enumeration`
(`values`), `length` (`min`, `max`), `schema` (`schema`, `allErrors`), `alphabetical` (`keyedBy`),
`xor` and `or` (`properties`). VVPost's own: `drift` (reports an item from `$.drift[*]` with its
message and hint), `authConsistency` (over `$.auth[*]`), and `oasPathParam` and `oasOpParams` for
the OpenAPI spec. `field: "@key"` applies the function to each key's name. As in Spectral, a field
that doesn't exist arrives as `undefined`: `truthy` and `defined` flag it, the others ignore it.

## Spectral rulesets and OpenAPI

The format is Spectral's, so much of a `.spectral.yaml` runs unchanged. OpenAPI rules run on the
spec `vvpost export --format openapi` would write, and each finding maps back to the endpoint file
(or the connector, for tags and `info`) the operation came from.

- `extends: spectral:oas` brings a subset of Spectral's recommended rules, with the same names:
  `info-contact`, `info-description`, `oas3-api-servers`, `tag-description`,
  `operation-description`, `operation-operationId`, `operation-success-response`,
  `path-keys-no-trailing-slash`, `path-params`, `operation-parameters`,
  `no-script-tags-in-markdown`, `no-eval-in-markdown` and `duplicated-entry-in-enum`
  (`operation-tags` and `openapi-tags` off). `path-params` (error) flags a `{name}` variable with no
  `in: path` parameter with `required: true`, a path parameter that doesn't appear in the path, a
  repeated variable, and two paths that differ only in variable names (`/pedidos/{id}` in one
  endpoint and `/pedidos/{pedidoId}` in another); `operation-parameters` flags a parameter that
  repeats `in` and name in the same operation.
- A rule applies to the OpenAPI spec when it has `formats: [oas3]` (or `oas3.0`, `oas3.1`), when
  `given` starts at `$.paths`, `$.info`, `$.components`, `$.servers` or `$.tags`, or when it has no
  `formats` in a ruleset that extends `spectral:oas`. `formats: [vvpost]` makes it explicit that it's
  a project rule.

What doesn't run becomes a ruleset warning, without taking down the rest: `functions` and
`functionsDir` (JavaScript functions), `extends` by URL (lint doesn't access the network: copy the
ruleset into the repository), other built-in rulesets (`spectral:asyncapi`, `spectral:arazzo`) and
`extends` inside `overrides`.

## In CI

```bash
vvpost lint --sarif lint.sarif --junit lint.xml
```

Exits with 2 when there's an `error`-level finding (`--fail-on warn` also fails on warnings) or
when the ruleset is invalid. SARIF carries paths relative to the folder the CLI runs from, which in
CI is the repository root, and GitHub annotates the lines in the pull request with
`github/codeql-action/upload-sarif`. JUnit has one case per finding at the `--fail-on` level or
above. `vvpost validate --lint` combines both checks in one step: lint errors fail and warnings
are shown. For the CI gate to also stop documentation that fell behind (the drift rules, such as
`doc-code-pending` and `code-error-uncataloged`, are warnings), use `--strict` or `--fail-on warn`:
with `--strict`, lint warnings fail as well; `--fail-on <level>` picks the level (`error`, `warn`,
`info` or `hint`) and only applies with `--lint`.
