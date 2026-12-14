**English** · [Português](development.pt-BR.md)

# Development

How the code is organized, and how to run, test and measure it. To open a PR, also see the
[contributing guide](../CONTRIBUTING.md).

## Stack

Electron {{> value package.json#devDependencies.electron major}}, Vite {{> value package.json#devDependencies.vite major}} (via electron-vite), React {{> value package.json#devDependencies.react major}}, TypeScript {{> value package.json#devDependencies.typescript major}} and Tailwind {{> value package.json#devDependencies.tailwindcss major}}.

```
src/
  main/         main process (window, IPC, memory measurement, benchmark mode)
    cli/          `vvpost` CLI for CI/CD (out/main/cli.js)
    mcp/          MCP server (out/main/mcp.js) and its toggle in the app
    webhooks/     local webhook server (Fastify): inbox, hooks, signatures and triggers
    history/      rich run history in SQLite (Kysely + node:sqlite, WAL)
    importers/    Postman, VVPost bundle and OpenAPI/Swagger importers, with the review (planImport)
    bundle/       VVPost bundle export (.vvpost.bundle.json)
    project/      batch write layer for the project (MCP, importer, menus) and the review of AI changes
    docs/         rich documentation PDF
    workspace/    Git Workspace (system git), local secrets vault and leak guard
    secret-engine/ Secret Manager mock (port 4460) and the Enterprise module contract
    enterprise/   Enterprise module extension points: Control Plane, remote execution and identity
    identity.ts   local profile and registerIdentityProvider
    ux-study.ts   local instrumentation for user testing (--ux-study)
  preload/      contextBridge bridge: the only API the renderer sees (window.vvpost)
  renderer/     React UI; each panel is a chunk loaded on demand
    app/          shell (top bar, sidebar, status bar, Command Palette, project search)
    design-system/ shared tokens and components
    modules/      one module per panel (quick-request, connectors, tests, flow-studio, history...)
  shared/       typed IPC contract, used by all three sides
packages/
  core/         plain Node engine (@vvpost/core), used by the app, the CLI and MCP:
    connectors/   workspace, connector inheritance, {{VAR}} variables and headless auth
    http/         HTTP dispatcher (undici, keep-alive socket pool)
    scenarios/    scenario matrix and assertion engine
    flows/        Flow Studio Context Engine ($nodes, topological execution), Python node and plugin nodes
    plugins/      Plugin SDK: plugin manager and one sandboxed process per plugin
    sandbox/      network rules for plugins and the Python node, Linux network namespace
    policy/       dispatch limits for anyone sending without a human (AI, plugins)
    docs/         rich documentation model and Markdown (app, `vvpost docs` and `generate_docs`)
    recorder.ts   request recorder for history
    session.ts    the engine outside Electron (CLI and runners); sanitizer.ts, the Secret Sanitizer
  schemas/      v1 JSON Schemas (connector, environment, secrets engine, flow, plugin, bundle), generated types and validators
  plugin-sdk/   plugin API types (@vvpost/plugin-sdk)
plugins/        official plugins: vvpost-plugin-javascript, -graphql, -grpc and -kafka
examples/
  demo-workspace/ demo project in Portuguese (with scripts/demo-server.mjs)
  demo-workspace-en/ the same demo project in English
bench/
  agentes/      agent benchmark with and without VVPost (docs/benchmark-agentes.md), with the raw data
scripts/
  bench-startup.mjs   measures cold start, idle RAM and dispatch overhead against perf-budgets.json
  bench-modules.mjs   opening and returning to each module, and the first run (runs at the end of bench-startup)
  bench-memory-tour.mjs memory after going through every module of the demo project
  e2e-*.mjs           one E2E per area on the real app (production build in out/): Quick Request, Postman
                      importer, OpenAPI import, bundle, Git, headless auth, scenarios, editors, Secret Engine,
                      Secrets module, Catalog, rich documentation, Flow Studio, MCP, plugins, CLI, remote
                      execution, accessibility, local and corporate identity, user testing,
                      first steps, response modes, context menus and webhooks
  demo-server.mjs     the demo project's fake API (port 4010)
  docs-screenshots.mjs the captures in docs/assets/screenshots, taken from the demo project
  docs-gifs.mjs       the GIFs in docs/assets/gifs (agent over MCP, preview, PDF and canvas), with ffmpeg
  site-video.mjs      the site's tour video in site/img (open, read, send, test, agent over MCP), with ffmpeg
  ui-mcp.mjs          UI MCP: an agent drives the real app and the plugins with no screen (see below)
  ux-audit.mjs        visual audit at 100%, 125% and 150%
  ux-study-report.mjs summary of the user-testing sessions (--ux-study)
  make-icons.mjs      generates the app icons from resources/icon.svg
test/                 unit tests (Vitest)
```

The renderer runs with `sandbox`, `contextIsolation` and without `nodeIntegration`. Every new IPC
channel is declared in `src/shared/ipc.ts` and explicitly exposed in the preload.

## Commands

```bash
npm ci
npm run dev         # app with hot reload
npm run typecheck
npm test            # unit tests (Vitest)
npm run check:changed  # only what changed: format, guards, tsc for the affected projects and the related tests
npm run build       # generates out/
npm run test:e2e    # every scripts/e2e-*.mjs in sequence (needs the build and git)
node scripts/e2e-flows.mjs           # a single E2E
npm run vvpost -- run --workspace <folder>  # CLI (needs the build)
npm run mcp -- --workspace <folder>   # MCP server over stdio (needs the build)
npm run mcp:ui      # UI MCP over stdio: drives the real app with no screen (needs the build)
npm run bench       # runs the build 5 times and compares against the budgets; then measures the modules
```

On Linux without a display (CI, containers), run the benchmark and the E2E tests with
`xvfb-run -a`.

### Only what changed: `npm run check:changed`

Mid-task, `npm run check:changed` checks in seconds what the full suite would take minutes for. It reads the files
changed since the merge-base with `origin/main` (or `--base <ref>`), plus the working tree and new files, and runs, in
this order: format (`git diff --check`: trailing whitespace, conflict markers, a blank line at the end; the repository
has no formatter), `docs:check` when the documentation changed (needs the build), `tsc` only for the projects that
contain changed files (`node`, `web`, `core`, in parallel) and `vitest related` with the changed files, which runs the
tests that import them, plus the guards that read code from disk when their area changed (translation, the engine
boundary, tokens). A changed dependency, `tsconfig` or Vitest config runs everything. `--dry-run` shows the plan without
running it and `--json` returns the result on one line. It does not replace what CI runs before the PR: the build, the
E2E tests and the benchmark.

An E2E test waits for the state on screen, never for a fixed time: on the Windows runner the
workspace and the catalog arrive seconds after the window. To show or hide the explorer, use
`setExplorer(win, open)` from `scripts/e2e-helpers.mjs`, which reads the state from the sidebar
button. Checking the tree and pressing `Ctrl+Shift+E` closes an explorer that was open, waiting for
the catalog.

The benchmark uses a temporary data folder per run (`--user-data-dir`), so it runs with VVPost open
and without the user's workspace. Dispatch overhead is measured after RAM: 200 requests to a
loopback server through the Send button's path (IPC, connector inheritance, API key auth,
`{{VAR}}`, recorder, Secret Sanitizer and history) against the same requests sent with Undici
directly in the main process; the budget applies to the difference between the medians. If the app
exits without reporting, the message says whether it was the single-instance lock or whether it
closed before the first paint.

## Driving the interface from an agent: the UI MCP

`scripts/ui-mcp.mjs` is an MCP server (stdio) for an AI agent to test the interface by itself: it opens the real app
(the production build in `out/`), reads the screen, clicks, types and takes screenshots. It is a development tool and
does not ship in the installer. The repository's `.mcp.json` registers it as `vvpost-ui` for Claude Code; in another
client, the command is `node scripts/ui-mcp.mjs`, run from the repository after `npm ci && npm run build`.

- **No screen and no system mouse.** Every action goes through Chromium's debugging protocol (Playwright): clicks,
  keys and scrolling are synthetic events inside the session's window. On Linux without `DISPLAY` the server starts
  its own Xvfb, so it runs in a container or in a cloud session. On Windows and macOS the windows do open on the
  desktop, but the pointer and the keyboard stay with whoever is using the machine.
- **In parallel.** Each session is a whole VVPost with its own data folder, vault (key in a file, never the keychain)
  and project, so several run at the same time without seeing each other: `VVPOST_UI_MCP_MAX` is the limit (8 by
  default). Calls to one session run in order; different sessions run together.
- **Plugins.** `ui_open` installs the plugin folders you give it (for example from `vvpost-plugins/official`) into the
  session, and the snapshot goes into the iframes of plugin pages.

| Tool | What it does |
| --- | --- |
| `ui_open`, `ui_sessions`, `ui_close` | Opens a session (`workspace`: `"demo"`, a path or none; `plugins`, `locale`, `width`, `height`, `env`, `userDataDir`; `demoApi` starts the demo project's fake API for the session), lists them and closes one |
| `ui_snapshot` | The screen as an accessibility tree, with a `ref` per element: the cheap way to read state |
| `ui_click`, `ui_fill`, `ui_press`, `ui_hover`, `ui_drag`, `ui_scroll`, `ui_select`, `ui_files` | Act on an element, pointed at by `ref`, by `role` and `name`, by `text`, `label`, `placeholder` or `selector` (`frame` for a plugin iframe) |
| `ui_screenshot` | A PNG of the window or of one element, in the answer and on disk (`VVPOST_UI_MCP_OUT`) |
| `ui_wait`, `ui_read`, `ui_eval` | Waits for a text or a state, reads a value from an element, and runs JavaScript in the page or in the main process |
| `ui_dialog` | Answers the system's native dialogs (open folder, save as, message box) ahead of time |
| `ui_audit` | Checks the open screen against the design system and returns only the deviations: colour, radius and font outside the tokens, the button and tab styles in use, clipped text, squeezed filters and search boxes (the chosen option or the placeholder does not fit), two empty states side by side (the module's and the inspector's), controls outside the window, controls with no accessible name, targets under 24 px, contrast under 4.5:1, labels in the wrong language and, with `focus`, stops with no focus ring |
| `ui_sweep` | Clicks the controls of a region one by one and says what each click changed; a control that changes nothing is a dead-button candidate, and the destructive ones are skipped. With `audit`, it runs the standards audit after every click that changes the screen and returns only the deviation that click brought in (menu, dialog, tab, error state) |
| `ui_logs` | Console errors and warnings, page exceptions, crashes and the external links the app asked to open (no browser opens) |

The refs are valid until the next `ui_snapshot`. A native dialog with no answer arranged through `ui_dialog` comes back
cancelled and is noted in `ui_logs`, so no system window is left open. `node scripts/e2e-ui-mcp.mjs` is the test: three
sessions at the same time, one of them with a plugin page. `node scripts/e2e-ui-audit.mjs` runs `ui_audit` on every
module, at the default window and at the minimum one, and fails on any deviation from the standard: a new screen
enters the check by itself.

## Interface language

The interface speaks Brazilian Portuguese and English. The Portuguese text in the code is the key:
`t('Configurações')` from `src/renderer/src/i18n` returns it as is in Portuguese and looks it up in
the English catalog (`src/renderer/src/i18n/en/<area>.ts`) otherwise. The English catalog is a
separate chunk, loaded before the first render only when the language is English.

- Variables: `t('Abrir {name}', { name })`. Plural: `t('{n} arquivo', { n, plural: '{n} arquivos' })`,
  with `{ one, other }` in the catalog. Same Portuguese, different English: `t('Abrir', { ctx: 'arquivo' })`
  looks up `arquivo|Abrir`. With elements in the middle: `tr('Liga com {flag}', { flag: <code>…</code> })`.
- `test/i18n.test.ts` fails when a `t()` has no English, when the catalog has leftovers, when the
  variables differ, and when a translated file has interface text outside `t()` again
  (`node scripts/i18n-scan.mjs --files` lists what is left). Text that isn't for people (generated HTML,
  code, units) gets `// i18n-ignore` on the line.
- The language is resolved by the main process: Settings → Language, then `VVPOST_LOCALE`, then the
  system language (Portuguese for `pt*`, English for anything else). It reaches the renderer as a
  window argument; changing it reopens the window. The CLI follows `VVPOST_LOCALE`, then `LC_ALL`,
  `LC_MESSAGES` and `LANG`, then the system language. The core (`@vvpost/core`) has its own English
  catalog in `packages/core/src/i18n-en.ts`.
- `npm run test:e2e` and `npm test` pin `VVPOST_LOCALE=pt-BR`, because the tests look for the
  Portuguese text; `scripts/e2e-locale.mjs` covers English and switching languages.
- `docs:screenshots` and `docs:gifs` take the English captures with `VVPOST_LOCALE=en` (into
  `docs/assets/screenshots/en` and `docs/assets/gifs/en`, used by the English docs) and the
  Portuguese ones without it.
- `npm run docs` writes the repository's `.md` files (README, `docs/`, package READMEs) and the
  diagram images from the VVPost project in `vvpost/` (sources in `vvpost/docs/repo/`), and brings the backend
  contract of VVPost itself (`vvpost/contrato.obk`) up to date with the code, with the Node.js extractor built
  from `packages/extractors`. `npm run docs:check` fails when one of them is out of date or an object of the
  contract is gone from the code ([Repository files](documentation.md#repository-files)).
- `npm run site:benchmark` draws the agent benchmark chart (`site/img/benchmark-*.svg` and
  `site/pt-BR/img/benchmark-*.svg`, light and dark, used by the README and the site) from the tables in
  `docs/benchmark-agentes(.pt-BR).md`. Changed a number in the table? Run it again:
  `test/benchmark-chart.test.ts` fails on an outdated SVG.

## Feedback: toast, balloon or panel

Where a message goes depends on what the person does with it next. The components live in
`src/renderer/src/design-system/feedback`.

- **Toast** (`useToast()`): a short confirmation, alert or error ("Saved"). It lasts 4 s (8 s on an error), lets
  clicks through and stacks at most 4, so it never blocks the screen and is never the only place for something the
  person needs later.
- **What the person copies or opens later doesn't go in a toast that disappears.** A saved or exported file outside
  the workspace, a command or an id goes with `copy` (a Copy button; the toast stays until dismissed and the text can
  be selected), or `keep` when there is nothing to copy. `test/toast-rule.test.ts` fails on a toast with `{path}`,
  `{command}` or `{cmd}` without `copy`.
- **Plugin chat balloon**: a plugin response with `copy`, `chat` or `draft` opens the balloon, with the copy block,
  the conversation or the request to edit, instead of a toast ([Plugins](plugins.md)).
- **In the panel** (`ErrorNotice`, the panel's own message line): an error or result that belongs to what is on screen
  and stays there while the person works on it.

## Performance budgets

The budgets live in `perf-budgets.json`, and CI runs the benchmark on Linux and Windows on every
push. A budget with `enforce: true` fails the build when it's exceeded.

| Metric | Budget | Measured (Linux, xvfb) | In CI |
| --- | --- | --- | --- |
| Cold start (spawn to first paint) | < {{> value perf-budgets.json#coldStartMs.max}} ms | ~410 ms | fails |
| Idle RAM (sum of all processes) | < {{> value perf-budgets.json#idleMemoryMB.max}} MB | ~84 MB (private memory; ~130 MB on the Windows runner) | fails |
| Dispatch overhead (Quick Request on top of direct Undici) | < {{> value perf-budgets.json#dispatchOverheadMs.max}} ms | ~2.4 ms | fails |

RAM is the app's private memory: private bytes on Windows (the same number as Task Manager) and,
on Linux, `Pss_Anon` + `Pss_Shmem` from `/proc/<pid>/smaps_rollup`. What the full PSS adds is left
out: pages of the Electron binary itself and of the libraries (~130 MB in an idle app), which the
kernel can drop and read back from disk. The app's footer shows the same number, and the Linux
benchmark also reports the full PSS (~223 MB).

The app uses software compositing, with the GPU process inside the main process, which takes
~77 MB off idle RAM. To use hardware acceleration, start VVPost with `VVPOST_GPU=1`. The network service also runs inside the main process (`NetworkServiceInProcess2`),
without the utility process, which takes ~20 MB off; `VVPOST_NETWORK_PROCESS=1` brings the separate
process back. An empty Electron {{> value package.json#devDependencies.electron major}} page with the same configuration takes ~158 MB of PSS on
Linux, ~120 MB of it pages of the Electron binary.

Without acceleration, the app also turns off DirectComposition and SwiftShader, and the main process
runs one full V8 collection 1.5 s after the window loads (`src/main/boot-gc.ts`): the young space that
grew during boot goes back to the system instead of staying reserved. On the Windows runner the two
took idle RAM from ~148 to ~130 MB and, on Linux, from ~95 to ~84 MB; the main V8 heap at rest shows
in the benchmark as `mainHeapMB` (~14 MB). `VVPOST_BOOT_GC=0` turns the collection off.
