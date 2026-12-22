// i18n-ignore-file: a ajuda do CLI em inglês. A em português fica ao lado de cada comando, e o
// test/i18n.test.ts confere que as duas têm os mesmos comandos e opções.
import { BODY_FIELD_TYPES } from '@vvpost/core/connectors/body-schema'
import { SIGNATURE_FILE } from '@vvpost/core/plugins/signature'
import { locale } from '../i18n'

/** O texto de ajuda no idioma do CLI (VVPOST_LOCALE ou LANG). */
export const inLocale = (pt: string, en: string): string => (locale() === 'en' ? en : pt)

export const LINT_HELP_OPTIONS_EN = `Lint options (rules from .vvpost/ruleset.yaml; without it, vvpost:recommended; docs/lint.md):
  --ruleset <file>      Another ruleset (YAML or JSON, in Spectral format)
  --fail-on <level>     Exit with 2 from this level up: error (default), warn, info or hint
  --json <file>         JSON report ("-" writes it to stdout instead of the text output)
  --junit <file>        JUnit XML report: one test case per finding at the --fail-on level or above
  --sarif <file>        SARIF 2.1.0 report for GitHub code scanning ("-" writes it to stdout)
  --quiet               Show only errors and warnings (the reports keep everything)
  --fix                 First fix the architecture diagrams that drifted from the catalog (missing or
                        extra elements, flow relationships) and list what changed
`

export const DOCS_EXPORT_HELP_OPTIONS_EN = `docs export options (vvpost docs export; guide in docs/publish.md):
  --target <id>         Target in vvpost.publish.json with an exporter (html or from a plugin). Without it: the only
                        exportable target; with no vvpost.publish.json, an html site with the starter structure
  --out <folder>        Output folder (default: the target's destination, relative to the workspace; with no file, dist/site)
  --label <version>     Name of this version on the Changes page (e.g. v2.3.0)
  --force               Overwrite pages edited by hand in the folder since the last export
  --no-plugins          Only the html exporter
  --json -              Result as JSON on stdout
                        Diagrams become images when the VVPost executable is around (the installed app or
                        VVPOST_ELECTRON); without it, the site ships mermaid.min.js and the browser draws them
`

export const mainHelpEn = (secretEnvPrefix: string): string => `VVPost CLI: runs the workspace's test scenarios and flows for CI/CD, and imports and exports packages.

Usage: vvpost <command> [options]

Commands:
  run        Run scenarios and flows; exits with 0 (passed), 1 (failed), 2 (configuration) or 130 (interrupted)
  report     Build HTML, Markdown and JUnit from a saved JSON report, without running anything:
             vvpost report <report.json> --html <file> --markdown <file> --junit <file>
             vvpost report compare <before.json> <after.json> shows regressions, fixes and slowdowns
  list       List connectors with scenarios, environments and flows in the workspace; --profiles lists the
             run profiles (.vvpost/profiles.json) with how many tests each one picks
  projects   List the workspace's projects (subfolders with vvpost.project.json) and Shared
             and each one's Git; vvpost projects new <name> --git raiz|novo|owner/name creates one
  git        Each project's Git and the GitHub Git connector: status, init, repos, create, clone, link,
             setup <format> (vvpost git --help)
  migrate    Convert connectors in the old format into flows (a base flow and one flow per endpoint), in a
             single batch; --dry-run shows the files without writing, --connector narrows it, --json - for JSON.
             --obk replaces the project's JSON files (connectors, flows, environments, schemas) with their
             Open Backend (.obk) pair in the same place, checking the round trip before removing the JSON;
             --to-json goes the other way, for a tool that only reads the old format
  doctor     Everything that keeps the workspace from running, per environment, in one go: secrets with no value,
             variables the environment doesn't define, invalid URLs and APIs that refuse a connection (TCP only,
             nothing is sent). With the CI secrets applied; --env narrows it, --no-probe skips connecting, --json -
             for JSON; exits with 2 if anything blocks
  validate   Check the workspace files (JSON, schemas, inheritance) and whether the docs keep up with the definitions
             (directives and sections pointing at things that don't exist, default body outside the bodySchema,
             response examples outside their schema, plugins in vvpost.plugins.json); exits with 2
             if anything is wrong. With --strict, scenario bodies outside the schema and warnings count too;
             with --lint, lint errors fail it as well (and its warnings are shown); --lint --strict also fails on
             lint warnings, and --fail-on <level> (error, warn, info or hint) picks the level
  lint       Check the project's style rules and common mistakes (descriptions, examples, scenarios, response
             schemas, secrets, paths), the team ruleset in .vvpost/ruleset.yaml (Spectral format, JSONPath
             rules) and the OpenAPI rules on the exported spec; text, JSON, JUnit and SARIF; exits with 2 on errors
  export     Export the workspace (or a selection) as a VVPost package, a Postman collection or an OpenAPI spec,
             or, with --format zip, the project or whole workspace folder as a .vvpost.zip, with no secret
             values
  import     Import VVPost packages, Postman collections/environments, OpenAPI/Swagger specs (file or URL),
             Insomnia exports, Bruno collections (folder, .bru or JSON), HAR and WSDL into the workspace:
             vvpost import <file | folder | URL>...; vvpost import --reimport <connector> rereads its spec.
             A VVPost .zip opens as a workspace in an empty folder, or comes in as a project in the workspace
  docs       Generate rich Markdown documentation with Mermaid diagrams (project, connector, endpoint or request);
             vvpost docs export writes the documentation as a static HTML site (or in a plugin's format)
  schema     Show and edit an endpoint's body fields (the typed form): vvpost schema <connector>/<endpoint>
             (vvpost schema --help for the options)
  webhooks   Start the local webhook server until Ctrl+C: shows each event and runs the hooks' triggers
  call       Call a catalog endpoint with the credential from the vault (no arguments: list): vvpost call --help
  search     Relevance search over the documentation pages and the catalog, all local, with the matching line;
             --focus <id> shows what is linked to an object: vvpost search "cancel order", vvpost search --help
  db         Queries against a connector's database (postgres://...), read-only by default, with the password from
             the vault and the driver downloaded the first time: vvpost db query <connector> "select ...", vvpost db --help
  certify    A person certifies they reviewed a page, an endpoint or a scenario; if it changes later, lint reports it
             (doc-certified-changed). No arguments lists the state: vvpost certify docs/x.md, vvpost certify --help
  backend    The backend contract (contrato.obk): init records what the code has, sync updates it and --check
             verifies it in CI: vvpost backend --help
  mock       Start the mock server until Ctrl+C: each endpoint answers with its saved response examples
  guard      Check what is in the Git index (the next commit): no vault values, literal credentials
             in a connector or flow, PEM private keys or local secret files; exits with 1 if it finds any.
             --all checks every tracked file; --install installs it as a pre-commit hook
  sync       The code's OpenAPI spec as the source of the contract: rereads the spec of each linked connector and
             applies what changed (the spec wins on contract fields; scenarios, examples, docs, flows and
             environments stay). --check only checks and exits with 1 on drift, for CI; --link links a connector.
             Without options, it also reads the Git diff: swaps in the pages the name that changed in the code
             and lists what's left; --code does only that, --done marks the docs up to date
  connect    Connect a code repository to VVPost in one step: registers the MCP server with the AI clients
             (Claude Code, Cursor, Copilot, Codex) and writes the VVPost rule to its CLAUDE.md / AGENTS.md,
             so the agent updates the docs along with the code: vvpost connect <repository>
  secrets    Secret variable values in the local vault, without the app: vvpost secrets list, set <environment>
             <VAR> (the value comes from a no-echo prompt or stdin, never from the command line) and rm <environment> <VAR>
  login      VVPost Enterprise: registers the organization by its Control Plane address and checks the sign-in;
             the configuration comes from the Control Plane: vvpost login <url> [--project <project>]
  plugin     For plugin publishers: keygen, sign, pack and verify (vvpost plugin for details)
  release    Checks a downloaded installer: the SHA256SUMS.txt signature and the hash (vvpost release verify <folder>)

run options:
  --workspace <folder>  VVPost workspace (default: $VVPOST_WORKSPACE or the current folder). Inside a project's
                        folder, that project is used, the way Git finds the repository
  --project <id>        Workspace project (default: $VVPOST_PROJECT); applies to every command
  --env <ids>           Environments, comma-separated or by repeating the option; "all" runs them all.
                        Scenarios form a scenario × environment matrix; each flow runs once per environment
  --connector <id>      Only this connector's scenarios (repeatable)
  --scenario <filter>   Only "<endpoint>" or "<endpoint>/<scenario>" (repeatable)
  --flow <id|file>      Only this flow (repeatable). Without --connector or --flow, everything runs
  --tag <tags>          Only the tests (scenarios, flows, cases) with any of these tags, comma-separated
                        or repeating the option. A dependency (dependsOn) of a chosen test runs even without the tag
  --exclude-tag <tags>  Tests with these tags don't run, nor the ones that depend on them (reported as excluded, not failed)
  --skip <test>         Doesn't run this test nor the ones that depend on it (repeatable): "<endpoint>/<scenario>",
                        "<connector>/<endpoint>/<scenario>", "<flow>" or "<flow>#<case>"; * matches any text
  --filter <expression> Like dotnet test --filter: "tag=smoke & !(tag=slow | id~payment)". Fields tag,
                        id, name, kind (scenario|flow), connector, endpoint and flow; = (with *), !=, ~ (contains), !~
  --profile <id>        Profile from .vvpost/profiles.json: saved environments, filters, concurrency, data,
                        variables and reports. Filters given here add to the profile's; other options replace
  --secrets <file>      Secrets in a JSON { "<environment>": { "VAR": "value" } }, on top of the local vault
  --catalog <file>      Shared connectors, read-only (repeatable): the response of the Control Plane's
                        GET /api/v1/catalog, a list of connectors or a single connector.
                        Workspace connectors inherit from them with "extends"
  --var <NAME=value>    Override a variable in every environment that declares it (repeatable)
  --data <file>         CSV with a header row, or JSON (a list of objects): scenarios run once per row,
                        with the columns in {{column}} and {{$data.column}} and the row number in {{$iteration}}
  --concurrency <n>     Flows (each in each environment) running at the same time (default: 4); flows with a
                        webhook node run one at a time. Scenarios already run 4 requests at a time
  --junit <file>        Write the JUnit XML report
  --json <file>         Write the JSON report ("-" writes it to stdout instead of the text output)
  --html <file>         Write the HTML report: a single file, no scripts, with the per-environment summary,
                        failures assertion by assertion and the test × environment matrix
  --markdown <file>     Write the Markdown summary (up to 64 KB) for $GITHUB_STEP_SUMMARY and PR comments
  --report-url <url>    Where the HTML is published (job artifact), for the link in the Markdown
  --baseline <file|last> Compare with a saved JSON report (the previous job's) or with the latest run of the same
                        profile in the history (last): regressions, fixes, slowdowns and flaky tests in the output
                        and in the reports
  --fail-on-regression  With --baseline, exit with 1 only if something got worse (passed and now fails, or a new
                        test that fails); failures already in the baseline don't change the exit code
  --quiet               Show only failures and the summary
  --no-color            Plain output, no colors (also with $NO_COLOR)
  --strict              An invalid file in the workspace is also a configuration error (code 2)
  --no-plugins          Don't load plugins: plugin nodes fail with PLUGIN_UNAVAILABLE
  --history <level>     Save the run to the app's history: metadata, headers or full (default: not saved)
  --history-db <file>   History database (default: $VVPOST_HISTORY_DB or the app's vvpost.db)
  --port <n>            Webhook server port, started only if a flow has a webhook node
                        (default: the one in .vvpost/webhooks.json, $VVPOST_WEBHOOK_PORT or 4480)
  --proxy <url|off>     Proxy for every request (default: HTTPS_PROXY, HTTP_PROXY and NO_PROXY)
  --insecure            Don't verify the servers' TLS certificates
  --require-pq-tls      https only with post-quantum key exchange (X25519MLKEM768, TLS 1.3) and http only
                        to this computer (also with $VVPOST_REQUIRE_PQ_TLS=1)
  --ca <file>           Extra CA in PEM, on top of the system ones (repeatable)
  --cookie-jar <file>   Read and write cookies in this file (without it, cookies last only for this run)

Secrets can also come from ${secretEnvPrefix}<VAR> variables, applied to every environment that declares VAR.
Nothing is written to the workspace, and reports and output go through the Secret Sanitizer.

${LINT_HELP_OPTIONS_EN}
export options:
  --format <format>     vvpost (default: the package, with scenarios, environments, flows and docs), postman (v2.1
                        collection plus one Postman environment per environment, written next to it), openapi (3.1 spec;
                        YAML if --out ends in .yaml or .yml) or zip (the folder as it is: inside a project, or with
                        --project, the project; at the root, the whole workspace with every project). Auth goes
                        out as {{VAR}} variables; secrets go out empty
  --connector <id>      Only this connector, with all its endpoints (repeatable)
  --endpoint <c/e>      Only endpoint <e> of connector <c> (repeatable)
  --env <ids>           Only these environments (secret variables go out as __REQUIRED_SECRET__)
  --flow <id>           Only this flow; the connectors it uses come along (repeatable)
                        With no filter, everything is exported. Parents (extends) always come along
  --no-scenarios        Without the test scenarios
  --no-docs             Without the connectors' Markdown docs
  --name <name>         Package name
  --out <file>          Where to write (default: <folder>.vvpost.bundle.json, .postman_collection.json, .openapi.json or
                        .vvpost.zip; "-" writes only the main file to stdout)

Options for importing a VVPost .zip:
  --workspace <folder>  Empty (or not there yet): the zip opens there as a workspace. With a workspace, the zip
                        of a project (or of a workspace without projects) comes in as a new project
  --as <id>             Id of the new project (default: the zip's); --name changes the name

docs options:
  --connector <id>      Document only this connector (no filter: the whole project)
  --endpoint <id>       Only this connector endpoint ("<connector>/<endpoint>" makes --connector unnecessary)
  --scenario <id>       Only this request (scenario) of the endpoint ("<endpoint>/<scenario>" makes --endpoint unnecessary)
  init                  vvpost docs init: creates the template (vvpost.docs.json) and the project document (docs/projeto.md)
  --title <text>        With init: document title
  --template <id>       With init: documentation template (c4, arc42, diataxis, adr, api-guide or one from the project)
  templates             vvpost docs templates: lists the templates (VVPost's and the project's *.doc-template.vvpost.json)
  types                 vvpost docs types: the document types of the enabled plugins (type: <id> on a page extends the
                        type's base); with --json -, the writing guide
  agents                vvpost docs agents: the CLAUDE.md / AGENTS.md snippet that tells the AI to document in VVPost;
                        with --out <file>, appends it to the file (only once)
  skills                vvpost docs skills --out <repository>: writes VVPost's recipes to .claude/skills
  coverage              vvpost docs coverage: how much of the backend (routes, tables, queues, jobs, config...) the pages cite;
                        vvpost docs coverage --help for the options
  asyncapi              vvpost docs asyncapi: the AsyncAPI 3.0 of the queues, producers, consumers and messages read from
                        the code; vvpost docs asyncapi --help for the options
  files                 vvpost docs files: generates the repository's .md files (README, guides) and the diagram images from
                        the project (repository in vvpost.docs.json); --check verifies it in CI; vvpost docs files --help
  translated            vvpost docs translated <translation.md>...: marks the translation as up to date with the native page
  --strict              Exit with 1 if the project document has a directive with an error
  --generated           For the project, the generated reference even when there is a project document (vvpost.docs.json)
  --out <file>          Where to write (default: <folder>.docs.md; "-" writes to stdout)
                        Secret variables appear by name only; no secret value goes into the document

${DOCS_EXPORT_HELP_OPTIONS_EN}
connect options (vvpost connect [repository], default: the current folder):
  --workspace, --project The workspace and project that document the repository (the server and the rule point to them)
  --client <ids>        claude, cursor, vscode, codex and/or opencode (default: the ones the repository and the machine already use;
                        if none: claude). Claude Code: claude mcp add --scope local; Cursor: .cursor/mcp.json;
                        Copilot: .vscode/mcp.json; Codex: codex mcp add; OpenCode: opencode.json. Outside Claude Code the
                        server runs with --nucleo. The rule goes in CLAUDE.md (Claude Code) and in AGENTS.md (the others)
  --http <url>          Use the app's HTTP server (e.g. http://127.0.0.1:4470) instead of starting one over stdio;
                        with $VVPOST_MCP_TOKEN set, the client sends the token read from the environment
  --dry-run             Only say what it would do
                        Idempotent: running it again duplicates nothing

webhooks options (.vvpost/webhooks.json defines the hooks; without it, everything is accepted):
  --port <n>            Port (default: the file's, $VVPOST_WEBHOOK_PORT or 4480)
  --env <id>            Environment for signatures and triggers (default: the file's or the first one)
  --secrets, --var      As in run: values for the signing keys and the triggered flows
  --json -              One event per line as JSON (NDJSON), without headers or body
                        Accepts local connections only; output goes through the Secret Sanitizer
  --tunnel              Expose the server to the internet through a Dev Tunnel (Microsoft's devtunnel CLI):
                        temporary public URL https://<id>-<port>.<region>.devtunnels.ms
  --tunnel-id <id>      Persistent tunnel (same URL every time); "auto" uses the workspace's, the same as the app

mock options (the path is the connector's basePath + the endpoint's path):
  --port <n>            Port (default: $VVPOST_MOCK_PORT or 4490)
  --connector <id>      Only this connector's endpoints (repeatable; default: all)
  --json -              One request per line as JSON (NDJSON)
                        Pick the example with ?__example=<id>, ?__status=<code>, X-VVPost-Example or
                        Prefer: code=<code>; with no choice, the first 2xx. Accepts local connections only

sync options (vvpost sync [--check]; guide in docs/openapi-sync.md):
  --check               Don't write; exit with 1 if VVPost differs from the spec (2 if the spec can't be read)
  --fail-on <when>      With --check: drift (default: any difference) or breaking (only an endpoint removed that
                        something depends on, or a validation the sync would break)
  --connector <id>      Only this connector's spec (repeatable; default: every linked one)
  --link <file|URL>     Link --connector to this spec and sync: endpoints with an operation's method and path
                        start following it, without duplicates
  --prune               Delete the endpoints that left the spec (without it, they stay and count as drift)
  --keep-edits          An endpoint edited in VVPost keeps the edit (default: the spec wins)
  --dry-run             Show what would change, without writing and without failing
  --json -              JSON report on stdout
  --code                Only the code diff since the last finished sync (routes, calls, dependencies and the
                        facts from plugin sources): swaps in pages and diagrams the name that changed and lists
                        what's left, with file and line; with --check, exits with 1 if anything is left
  --since <ref>         With --code: compare with this commit, tag or branch (default: the last --done, or HEAD)
  --done                Mark the docs up to date: the next comparison starts from the current commit
  --create <connector>  New API, code first: the code's routes the catalog lacks become endpoints of the connector
                        (created with the environment's URL), the API starts (npm start) and each route's response
                        becomes an example and a scenario; the source page gets the section citing endpoints and errors
  --command "<command>" With --link: the command that regenerates the spec from the code, run at the repository
                        root on every plain vvpost sync and sync_code; a field renamed in the spec is renamed
                        in flows, examples and pages on its own

guard options:
  --all                 Every tracked file, as it is on disk (instead of the index)
  --install             Install the pre-commit hook in the repository (doesn't overwrite one that isn't VVPost's)
  --json -              Result as JSON on stdout

import options:
  --conflict <mode>     For ids that already exist: merge (default; adds only what is new), rename or replace
  --dry-run             Only show what would change
  --reimport <connector> Reread the OpenAPI spec the connector came from (source.location) and merge what changed
  --spec-wins           When reimporting, an endpoint edited in the project and changed in the spec takes the spec's version
  --prune               When reimporting, delete the endpoints that left the spec
  --json -              Result as JSON on stdout

Other options:
  --help, -h            Show this help
  --version, -v         Show the version
`

export const SCHEMA_HELP_EN = `Usage: vvpost schema <connector>/<endpoint> [options]

Show and edit the endpoint's body fields (the bodySchema, which builds the app's typed form and the
docs' field table), without writing JSON Schema by hand. With no options, lists the fields.

  --set <path>:<type>     Create or replace a field. Types: ${BODY_FIELD_TYPES.join(', ')}.
                          Path: value, customer.name or items[].sku (a field of the objects in the list)
    --required            The field is required (without it, optional)
    --description <text>  Field description
    --enum <a,b,c>        Accepted values (string, integer or number)
    --format <format>     String format: date, date-time, email, uuid, uri...
    --items <type>        Item type, for an array field (default: string)
  --remove <path>         Remove a field (repeatable)
  --from-body             Generate the schema from the endpoint's default body (types from the values, nothing required)
  --file <schema.json>    Replace the whole schema with this JSON Schema
  --clear                 Remove the endpoint's schema
  --dry-run               Only show what would change
  --json -                Write the resulting JSON Schema to stdout
`

export const SECRETS_HELP_EN = `Usage: vvpost secrets <list | set | gen | rm | approve | engine-token> [options]

  vvpost secrets list                  Each secret variable per environment: configured or missing
  vvpost secrets set <environment> <VAR>  Save the value in the local vault. In a terminal, asks for the value
                                       without showing it; in a pipe, reads stdin (e.g. pass show api | vvpost
                                       secrets set dev API_TOKEN)
  vvpost secrets gen <environment> <VAR>  Generate a random value and save it without showing it, for a key
                                       the project itself defines (not a third party's credential).
                                       vvpost secrets gen --help
  vvpost secrets rm <environment> <VAR>   Delete the value from the local vault
  vvpost secrets approve <environment> <connector>
                                       Approve the connector's current destinations for the vault
                                       secrets it uses (asks for confirmation in the terminal). call, run
                                       and the MCP refuse to send a secret to a destination not approved
  vvpost secrets engine-token          The token a container on this machine uses to read the Secret
                                       Engine ("containers" on). vvpost secrets engine-token --help

Options:
  --workspace <folder>  VVPost workspace (default: $VVPOST_WORKSPACE or the current folder)
  --project <id>        Workspace project (default: $VVPOST_PROJECT). Each project has its own vault,
                        which wins over Shared's for the same environment
  --json -              list as JSON on stdout

The vault lives outside the workspace folder, encrypted, with its key in the system keychain. Only
variables declared with "isSecret": true in an environment accept a value.
`

export const LOGIN_HELP_EN = `Usage: vvpost login <Control Plane url> [--project <project>] [--env <environment>]

Registers the VVPost Enterprise organization on this machine and confirms the Control Plane host. The
rest of the configuration (the IdP, the agent policy, the vaults, the catalog) comes from the Control
Plane after sign-in, with no enterprise.json. Sign-in opens in the browser to confirm.

  --project <project>   Control Plane project whose policy applies
  --env <environment>   Environment whose secrets the broker hands out (default "default")

A workspace can also declare the organization in .vvpost/organization.json; that workspace's MCP
only opens sign-in by itself for a host confirmed here or with the app's Sign in button.
`

export const PLUGIN_HELP_EN = `Usage: vvpost plugin <subcommand>

  keygen --out <file.key>             Create the signing key: Ed25519 and ML-DSA-65 (post-quantum) in the same file
  keygen ml-dsa-65 --out <file>       Only the ML-DSA-65 key, to add to an Ed25519 key you already have
  sign <folder> --key <file.key>      Sign the plugin: writes ${SIGNATURE_FILE} with the hash of each file
  pack <folder> [--key <file.key>] [--out <file.zip>]
                                      Build the .zip package (signing it first, with --key) and show the SHA-256
                                      and the entry for vvpost-registry.json
  verify <folder|package>             Check the signature; exits with 0 if it is valid, 1 if it is missing or doesn't match

Developing a plugin:
  dev [folder] [--once] [--json -] [--capture <folder>] [--responses <file.json>] [--browser <executable>]
                                      On every save, rereads the manifest, starts main in a fresh process like the app
                                      and opens each page in a headless browser with the app's bridge; shows what each
                                      page drew (text, console, errors, window.vvpost calls) and the screenshot.
                                      With --json -, one JSON line per round; with --once, runs once and exits with
                                      0 or 1. --responses answers vvpost.request and ctx.http ("GET /jobs": { status, body })

Plugin catalog:
  new <folder> [--id <id>] [--name <name>] [--author <name>] [--github <login>] [--license <spdx>] [--json -]
                                      Creates a plugin from the template: manifest, a sample node, tests, README and the
                                      CI that builds like the index and loads like the app; ready for submit
  build [folder] [--out <folder>] [--key <file.key>] [--json -]
                                      Build the plugin the way VVPost builds it from source (none, npm or bundle recipe),
                                      sign it with --key and show the artifactSha256 and the version for the index
  check-entry <plugins/id.json> [version...] [--signatures <folder>] [--json -]
                                      Fetch each version's commit, build it and check hash, manifest and
                                      signature against the entry (the index CI runs this)
  submit [folder] --key <file.key> [--github <login>] [--license <spdx>] [--summary <text>]
         [--index <owner/repo>] [--index-dir <folder>] [--dry-run] [--json -]
                                      Build from the commit, sign and open the pull request on the index
                                      (vvpost-plugins) with gh, from a fork: a new entry or the version at the end,
                                      owners and signature. With --index-dir, only write into an index checkout; with
                                      --dry-run, only show

Installing from the catalog (sources in userData/plugins.json, the same as the Extensions and Plugins tab):
  search [text] [--source <name>] [--json -]
                                      Search the enabled sources by name, summary and contributions
  info <id> [--source <name>] [--json -]
                                      Versions, permissions, repository and the source of a plugin
  install <id>[@version] [--source <name>] [--yes] [--json -]
                                      Fetch the pinned commit, build it, check the index hash and the author's
                                      signature and show the preview; installs only with --yes
  install <id>[@version] <id>... [--file <list>] [--login] [--source <name>] [--yes] [--json -]
                                      A list at once (the --file list: one id per line, or JSON): shows the
                                      preview of all and installs only with --yes and all of them ready. --login
                                      turns on, for the next start, this machine's login of the agent CLIs they
                                      bring (e.g. vvpost-vvbuilder vvpost-vvbuilder-claude-code vvpost-vvbuilder-codex)
  install --from-lock [--workspace <folder>] [--yes] [--json -]
                                      Install exactly what vvpost.plugins.lock.json pins: the same source, version,
                                      commit and package SHA-256; what already matches stays
  settings <id> [key=value ...] [--json -]
                                      The plugin settings (contributes.settings) on this machine; key= clears the
                                      value. File and folder are paths on this machine
  lock [--workspace <folder>] [--json -]
                                      Write vvpost.plugins.lock.json with the installed version, source, commit and
                                      hash of each plugin in vvpost.plugins.json, so CI installs the same
  install --detect [folder] [--yes] [--json -]
                                      Find the repository's stack (.csproj, package.json, go.mod, Gemfile...) and
                                      install the missing official extractors; without them VVPost reads no code
  sources [list|add <url> [--name <name>]|remove <name>|enable <name>|disable <name>]
                                      Index sources: the Community one ships with VVPost (disable only); add a
                                      published index.json (https) or the Git repository of a private index

Private index (a Git repository with the vvpost-plugins layout, read as a source with your git credentials):
  index init [folder] [--name <name>] [--json -]
                                      Creates the layout (plugins/, signatures/, readmes/, revoked.json), the README and
                                      the CI that runs index check on every PR
  index check [folder] [--base <ref>] [--all] [--json -]
                                      Checks the entries and revoked.json, refuses a published version whose commit or
                                      hash changed and builds from the commit every version new since --base (all, with --all)
  index mirror <id>[@version]... [--index-dir <folder>] [--from <source>] [--json -]
                                      Community mirror: copies the chosen versions from the source (the Community,
                                      checked against the curator key) with the authors' signatures and the READMEs
  index compat [folder] [--channel release|next] [--json -]
                                      Compatibility matrix: builds each plugin's newest version and loads it in an
                                      isolated process, like the app; the JSON becomes the index's "tested with" badge
`
