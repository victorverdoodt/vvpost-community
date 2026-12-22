**English** · [Português](interface.pt-BR.md)

# Interface: navigation, shortcuts, menus and account

How the app is organized and how to reach everything with the mouse and the keyboard. The visual
components live in `src/renderer/src/design-system` ([development](development.md)).

The interface comes in English and Brazilian Portuguese: it follows the system language, and
**Settings** switches it. Labels are quoted as they appear in English.

## Shell

![Workspace with the explorer, the tab bar and a .md side by side](assets/screenshots/en/workspace.png)

- **Top bar**: the open workspace (**Open workspace**, Open workspace, when there's no folder; with
  a folder, click its name to switch), the Command Palette
  (`Ctrl+K`) and the account menu, on the right. The bar is the window's title bar itself: drag it
  to move the window.
- **Sidebar**: the **Explorer** button and the modules grouped by intent. Until you choose, it
  follows the window: expanded, with the module names, from 1600 px wide (a maximized window on a
  Full HD screen), and icons only in smaller ones. **Collapse** and **Expand**, or the option in
  Settings, are remembered.
- **Explorer** (`Ctrl+Shift+E`): the project tree, a filter and the **New** button. Each item opens
  in a tab. It opens on its own in a wide window; at 150% it stays closed until you open it, and the
  choice is remembered. At the top, the **Workspace** group shows the Shared folder and each project
  with its Git ([git-workspace.md](git-workspace.md#each-projects-git)). Below it, the groups follow
  the work, in this order:

  | Group | What it holds |
  |---|---|
  | Proposta e requisitos (Proposal and requirements) | every `.md` in the project (specs, plans, ADRs, guides), with translations nested, and plugin pages |
  | Arquitetura (Architecture) | the `.mmd` diagrams |
  | Contrato (Contract) | connectors by inheritance, with endpoints and scenarios, and plugin sections |
  | Bancos de dados (Databases) | database connections and their queries |
  | Fluxos e testes (Flows and tests) | flows that are not connectors |
  | Ambientes e segredos (Environments and secrets) | environments, with pending secrets marked |
  | Marca (Brand) | brand tokens (`brand/*.tokens.json`) |
  | Código (Code) | the project's code folder, one folder at a time |

  Each group's header shows, next to the count, how many of its files have uncommitted changes
  in Git (a dot) and how many problems it has (a warning: outdated translations, connectors or
  databases with errors, pending secrets; hover for the reason). A page that extends another
  (`extends:`) carries the **estende** (extends) mark with the base in its tooltip, and brand
  tokens from the Shared folder carry **compartilhado**, like connectors.

  **Código** shows the folder of the project's own Git (`git.pasta`) or, without one, the project
  folder, leaving out `.git` and what `.gitignore` ignores (without Git, `node_modules` and build
  folders). A file opens in an editable tab: `Ctrl+S` saves, and a change made outside the app is
  not overwritten (the tab warns and offers to reload). Binary files and files over 1 MB only show
  their size. The folder's menu creates a file inside it (a slash in the name creates folders).
  Nothing leaves the code folder: `..`, absolute paths, `.git` and links pointing outside are
  refused.
- **Workspace tabs**: a single bar for everything that's open, as in a code editor. Each tab's
  editor depends on the file type (table below). The tool modules (Catalog, History, Git, Secrets,
  Extensions...) also open as tabs. `Ctrl+PageDown` and `Ctrl+PageUp` move between tabs, `Ctrl+W`
  closes one (asking first if there are unsaved changes) and the middle mouse button closes the tab
  under the cursor.
- **Status bar**: the request engine, the workspace folder, the webhook server (turns it on and off
  and shows how many events arrived, [webhooks.md](webhooks.md)), the MCP server (on, off and
  **Copy URL**, Copy URL, [mcp.md](mcp.md#from-the-apps-status-bar)), the Secret Engine (with the
  Mock/Proxy picker when the Enterprise module is present, [secret-engine.md](secret-engine.md)),
  **First steps** and, on the far right, memory in use (yellow above 1 GB, which points to a real
  problem; with modules open, normal use goes past the 150 MB idle target).
- **Start screen**: with no tab and no project open, the middle of the window shows the three ways
  in (**New project**, **Open folder** and **Import**) and a one-off request (`Ctrl+N`). With a
  project, it shows the **New** dialog shortcuts.

The environment chosen in one module applies to all of them.

Short notices (saved, copied, an error) show above the status bar and leave on their own after 4 seconds (8 for an
error), letting clicks through to what is underneath. A notice with something you need later, like the path of a
saved file, stays until you dismiss it, lets you select its text and has a **Copy** button. When a response arrives,
its status badge gets a half-second ring in its own color (none with reduced motion).

The corner bubble works like threads in Claude Code: one list with the conversations of every plugin with a chat, the
hub first and then each VVBuilder run, and each conversation opens on its own (the arrow goes back to the list). The
agent's MCP log stays apart, behind the terminal button in the bubble's header. While an integration is not
ready, its place in the list shows what is missing, one step per line with a button to fix it; an open run shows its steps at the
top of the conversation and how long the current one has been running. While the plugin's own page is open, the bubble
stays collapsed into the corner button so it does not cover the page; opening it from there lasts while the page is in view.

The **Hub** (also opened by the **Hub** item in the status bar) is a workspace chat run by an agent CLI on this machine (Claude Code, Codex, or over ACP
Gemini CLI, OpenCode and GitHub Copilot CLI). With only one installed, the hub uses it; with more than one, the
selectors above the box pick the CLI, the model and the effort (low to max, like in Claude Code), and each conversation
keeps its own. In the ACP CLIs the model is the CLI default, or the chosen one when the CLI lists it; the app MCP goes
over HTTP in the session, and the hub instructions go at the start of the first message of each process, because the
protocol has no system prompt. With a pipeline, the hub denies the edits and terminal commands these CLIs ask for;
without one, it allows them or asks you through the same approval as the others (OpenCode is set to ask before editing
or running a command, so the hub decides). The hub runs VVPost and VVBuilder for you through the
app's own MCP server: it creates projects, writes the contract and the docs, opens VVBuilder runs and conversations,
answers them, retries what failed and approves deliveries whose gates and review pass. With a pipeline, it does not
edit code or run commands: code becomes a VVBuilder run. Without one (the **Pipeline** picker; on the first request,
until you choose, it asks with the **Create pipeline** and **Go without** buttons), it works like a regular Claude Code
in the folder, with editing and a terminal ([mcp.md](mcp.md#the-optional-pipeline)). You can write at any time: in Claude Code the message joins the session that
is working, like typing while it works, and the conversation shows when the hub received it; in Codex and the ACP CLIs it waits for the
turn to end, and the message box says so. **Stop** in Claude Code and in the ACP CLIs (`session/cancel`) interrupts the
reply and keeps the session open; in Codex it ends the turn. Either way, the next message continues the same session. Changing the model, the effort or the
CLI applies from the next message (mid-work, after the turn), and the conversation notes that the change re-reads the
whole context once, because each model has its own cache. When a message only needs an acknowledgment ("ok", "go ahead"), the hub reacts
with an emoji on it instead of writing a reply, like in Claude Code, and keeps working: a reply that is only one to
three emoji becomes a reaction. What a VVBuilder run writes to the hub (a product question,
another project, a setting) reaches the hub on its own every 30 seconds, as a message from that run, and wakes it; the
hub reads it as agent data, never as your order, and answers in the run's channel. Without a working folder, the hub asks for one, like VS Code's Open Folder.

When it accepts a request that goes beyond an answer, the hub writes the done condition in its reply ("Pronto quando:
..."). After each turn, a separate checker (Haiku through this machine's Claude Code, with no tools) reads only the
conversation and judges the condition: **met** and **impossible** show up as a message from the checker, and **not yet**
goes to the hub with the reason, along with the next message, as in Claude Code's `/goal`. The conversation header
shows the condition and the latest verdict.

The hub does not rely on the conversation history to know where things stand: it re-reads the state of the runs
through the VVBuilder tools, and what you prefer in managing the workspace ("small PRs", "Postgres by default") lives in
a management memory, one line per preference (up to 200), loaded in every session. Each saved line shows up in the
conversation, and **Forget from memory** removes one by number or text; approvals and permissions never go into the
memory. The CLI session restarts on its own after a day or past 120 thousand tokens of context, carrying the memory, the
rules and the latest messages, and the conversation says when that happens.

### Panel size and position

As in VS Code, every border between panels can be dragged: the explorer's, the inspector's, the
split between editing and the response in Quick Request, the list next to the Flow Studio canvas,
the lists in Tests, Catalog, Git, History and Webhooks, the Documentation outline, the GraphQL
schema and the split between text and preview in documents. With focus on the border, the arrow
keys adjust it (`Shift` takes bigger steps), and `Home` and `End` go to the minimum and maximum;
double-clicking returns to the default size. Dragging the border of the explorer, the inspector,
the Flow Studio endpoint list or the Quick Request editor to nearly zero collapses the panel.

Panels can also move, like VS Code's views: drag by the grip (⠿) in the header and drop where the
highlight shows. The top or bottom third of the area moves the panel up or down; elsewhere, the
left or right half picks the side. `Esc` cancels the drag.

| Panel | Positions | Where to drag |
| --- | --- | --- |
| Explorer | left, right or below the tabs (like VS Code's panel) | the grip next to "Explorador" |
| Each module's inspector | right, left or below the module's content; each module remembers its own | the grip next to the title |
| Request editing (Quick Request) | above the response, or beside it, on the left or right | the grip next to the Params, Headers... tabs |
| The module's side list (Catalog hierarchy, Tests and Flow Studio endpoints, Git changes, Documentation outline) | left or right of the content; each list remembers its side | the grip next to the list's title |

The Catalog, Tests and Flow Studio inspector can also become a tab in the module's side list, like
two views in the same VS Code container: drag the inspector's grip onto the list (the highlight
covers the whole list) and the **Connectors \| Inspector** (or **Endpoints \| Inspector**) tabs
share the same spot. The inspector's selection and state stay; only its place changes. **Undock the inspector**, in the list's move menu, puts the inspector back on the chosen
side.

From the keyboard, the header menu (`Shift+F10`), the move button on the inspector and the editor,
and the Command Palette (**Mover o explorador para baixo**, "Move the explorer down"; **Mover o
inspector para a esquerda**, "Move the inspector to the left"; **Mover a edição da requisição para
a direita**, "Move request editing to the right"; **Mover a lista lateral para a direita**, "Move
the side list to the right"; **Dock the inspector into the side list (as a tab)**, "Join the inspector
to the side list (as a tab)"...) do the same. In the palette, only the visible module's panel moves.

Sizes, collapsed panels and positions are remembered per workspace (and per project, in a
workspace with projects), outside the repository. A workspace opened for the first time starts
with the last layout used. **Reset panel layout**, in the
palette, puts everything back to the default in the open workspace; an open explorer stays open.

An arrangement worth keeping gets a name: **Save layout as…** stores the
sizes, sides, collapsed panels and tabs of the open workspace under the chosen name (up to 60
characters), and **Use layout <name>** applies it again in any workspace.
**Delete layout <name>** removes it from the palette. Named layouts live in
the app's preferences, outside repositories.

| File or item | Tab editor |
| --- | --- |
| Request (Quick Request) | The HTTP client, with the connector's inheritance. A new request is a tab with no file yet; `Ctrl+S` saves it as a flow |
| Flow (`*.flow.obk`) | The Flow Studio canvas. A flow ending in a request node opens in the **Simple** view (Quick Request, with the preceding nodes running in the background); **Simple \| Canvas** switches the view ([quick-request.md](quick-request.md#request-and-flow-the-same-document)) |
| Connector (`*.connector.obk`) | The connector editor: base URL, auth, headers, mTLS, scripts and endpoints |
| Endpoint | The endpoint's living documentation, with **Try it**, **Body schema**, **New scenario**, **Run scenarios** and the connector |
| Test scenario | The scenario editor, with per-environment assertions |
| Document (`.md`) | A **Live preview \| Raw \| Side by side** picker on the right of the header: the preview renders the `{{> ...}}` directives and diagrams with the project as it is now, and Raw is the editor with directive autocomplete. `Ctrl+S` saves; the project document also opens in the **Editor with PDF** ([documentation.md](documentation.md)) |
| Diagram (`.mmd`) | The live Mermaid editor, with blocks and icons |
| Brand tokens (`brand/*.tokens.json`) | The tokens by group with the color swatch, the mode, contrast and on-demand code checking; the **JSON** view edits the file ([brand.md](brand.md#in-the-app)) |
| Code file (the **Código** group) | Text editor with highlighting for JSON, JavaScript/TypeScript and Python; `Ctrl+S` saves without overwriting a change made outside the app |
| Environment (`*.env.obk`) | Opens in the Secrets module, on the chosen environment |

**New** (`Ctrl+Shift+N`, the `+` on the tab bar or the explorer's button) opens a dialog to
choose what to create: request, flow, connector, endpoint, test scenario, environment, document,
diagram or a project from a template. Whatever needs a name (flow, document) or a connector
(endpoint, scenario) asks right there; the rest opens straight into the editor tab.

![The New dialog](assets/screenshots/en/novo.png)

Each item type has a single icon, the same in the sidebar, the explorer, tabs, the **New** dialog,
the palette and buttons: a lightning bolt for requests, a node graph for flows, a network for
connectors, a route for endpoints, a flask for scenarios, a key for environments and Secrets, an
open book for documents and documentation, and shapes for diagrams. The node graph only appears
where something opens or runs a flow.

| Group | Module | Shortcut |
| --- | --- | --- |
| Work | Quick Request ([guide](quick-request.md)) | `Ctrl+1` |
| Work | Flow Studio ([guide](flows.md)) | `Ctrl+2` |
| Work | Catalog ([guide](catalog.md)) | `Ctrl+3` |
| Work | Test scenarios ([guide](tests.md)) | `Ctrl+5` |
| Work | History ([guide](quick-request.md#history)) | `Ctrl+9` |
| Project | Secrets | `Ctrl+4` |
| Project | Git Workspace ([guide](git-workspace.md)) | `Ctrl+6` |
| Project | Documentation ([guide](catalog.md)) | sidebar and palette |
| Project | Import and export ([guide](import-export.md)) | `Ctrl+8` |
| Integrations | MCP & AI ([guide](mcp.md#the-mcp--ia-module)) | sidebar and palette |
| Integrations | Extensions and Plugins ([guide](plugins.md)) | `Ctrl+7` |
| Integrations | Webhooks ([guide](webhooks.md)) | `Ctrl+0` |
| Integrations | Settings | sidebar and palette |

Each module's digit is fixed, regardless of its order in the sidebar. All ten digits are taken, so
Documentation, MCP & AI and Settings open from the sidebar and the palette. In a short window (150%
zoom) the module list scrolls, and the palette and the collapse button stay visible.

- **Documentation**: pick the connector and, optionally, an endpoint; the same view
  as the "Generate documentation" menu, with diagrams and PDF and `.md` export,
  stays pinned in the module.
- **MCP & AI**: turns the MCP server on and off, copies the URL, shows ready-made configuration for
  Claude Code, Cursor and GitHub Copilot, the server's tools and AI edits awaiting review.
- **Settings**: account and profile (name, sign in and out), local services (Secret
  Engine, MCP, webhooks), the interface language (Português (Brasil) or English, or the same as the
  system), expanded or collapsed sidebar, the module shortcut table and the user-testing status. On macOS, `⌘` replaces `Ctrl` in every shortcut on this page.

## Command Palette and search

`Ctrl+K` opens the palette: open modules, new request, go to URL, switch the workspace folder,
generate the project documentation, show the first steps, turn the Secret Manager mock, the MCP
server and the webhook server on and off, and the active module's actions (the same as in the
context menus). It understands synonyms ("rodar teste", "executar cenário", "testar endpoint") and
shows each command's shortcut; nothing runs just by getting focus.

`Ctrl+Shift+F` searches the project: connectors, endpoints, scenarios and flows.

In **Documentation**, the **Search the documentation** box is `vvpost search` (and the MCP's `search_docs`): page
sections, the catalog and code facts by relevance, all local. A result opens where it is edited (the page at the
section, the endpoint and the connector in the Catalog, the flow in the Flow Studio); a code fact copies the citation.

## Context menus

Right-click (or `Shift+F10`, or the menu key) opens the item's menu in every module: the explorer,
Quick Request tabs and fields, the response, the Catalog tree, the scenario matrix, Flow Studio
nodes, History, secrets, Git and the Extensions and Plugins tab. Text fields have the editing menu (undo, cut,
copy, paste). Some actions that only exist there:

- Copy as cURL, fetch, Python or HTTPie, and paste a cURL as a request.
- Generate a test scenario from the request, and generate the documentation for any level
  ([catalog.md](catalog.md#rich-documentation)).
- Compare with the previous response, run the flow up to a node, and rerun just one cell of the
  matrix.
- In Secrets, reveal a local vault value for 10 seconds or copy it (the clipboard is cleared after
  30 seconds), always with confirmation.
- In the explorer, each row has the item's actions: open in the Catalog, Quick Request, Tests or
  the canvas, run the scenarios, copy the id or path, reveal the file and delete (with
  confirmation). A shared connector is read-only: no delete. Documents and diagrams can also be
  renamed (`F2`; changing the folder moves the file) and deleted (`Delete`).
- Each explorer group's header (Proposta e requisitos, Arquitetura, Contrato, Bancos de dados,
  Fluxos e testes, Ambientes e segredos, Marca, Código) has the group menu: create an item
  of its type (new document, flow, environment, connector, endpoint, scenario...), reveal the
  folder, collapse or expand the section, and reload. In Connectors, also expand or collapse all,
  convert to flows and show unused Shared items.
- In Git, discard a file's change (with confirmation) and, in the branch list, checkout and "nova
  branch a partir desta" (new branch from this one).

## Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+Enter` | Run: send, run the scenarios or the flow, replay |
| `Esc` | Cancel the run in progress (outside dialogs and menus) |
| `Ctrl+Shift+Enter` | Open in Quick Request (new tab) |
| `Ctrl+N` | New request |
| `Ctrl+Shift+N` | New: choose what to create |
| `Ctrl+Shift+E` | Show or hide the explorer |
| `Ctrl+S` | Save the tab: the document, the flow or the request (as a flow) |
| `Ctrl+PageDown`, `Ctrl+PageUp` | Next tab, previous tab |
| `Ctrl+L` | Go to the Quick Request URL |
| `Ctrl+T`, `Ctrl+W`, `Ctrl+Shift+T` | New tab, close tab, reopen closed tab |
| `Ctrl+B` | Collapse or open the inspector |
| `Ctrl+K` | Command Palette |
| `Ctrl+Shift+F` | Search the project |
| `F2` | Rename |
| `Ctrl+D` | Duplicate |
| `Ctrl+C`, `Ctrl+Shift+C` | Copy (value, URL, path, reference); copy as cURL |
| `Del` | Delete, remove or discard |
| `Shift+Alt+R` | Reveal in the file explorer |

In a text field, `Ctrl+C`, `Ctrl+V`, `Del` and the like always belong to the field. The shortcuts
for the JSON value menu are in [quick-request.md](quick-request.md#the-response).

## First steps

The **First steps** button on the status bar lists the tasks to get started
(create, open or import a project, fill in pending secrets, the first request, scenarios, a flow and
Git) and checks off the ones that are done. It doesn't open on its own, can be hidden, and comes back
from the palette ("Show first steps", Show first steps). Each step that closes shows a notice right
away ("First request sent: 3 of 6 first steps."). At 6/6 the panel opens once with **Done** and the
button becomes **Next steps**, a second list with the same mechanics: document the project (a `.md`
page besides the README), turn on MCP and connect an agent (counts once the agent runs something
through VVPost), install a plugin and make your first request to VVBuilder (counts once its first
run reaches History). To explore the app with a
ready-made project, use the [demo project](../examples/demo-workspace-en/README.md).

### New project from a template

**New project…** in First steps, or "New project from template…" in the palette, shows the templates and the files each one creates before
asking for the folder:

| Template | What it creates |
| --- | --- |
| Empty project | `environments/dev.env.obk` (Development, with `BASE_URL`), `.gitignore` and `README.md` |
| REST API with token | `connectors/api.connector.obk` (inherited base URL and Bearer auth `{{API_TOKEN}}`, List, Get and Create item endpoints, with scenarios), the Development and Staging environments, `.gitignore` and `README.md` |

The folder must be empty (a freshly created `.git` may be there): a new project never overwrites
hand-written files, and a folder with files is rejected without writing anything. Files go through
the schema before reaching the disk, secrets come in as `__REQUIRED_SECRET__` (pending in Secrets,
with no value) and `.gitignore` already keeps the local vault out of Git. With **Initialize repository** checked, the folder becomes a repository, with no
commit; inside an existing repository, the project joins it. The project opens as a workspace and
Quick Request already shows the connector. MCP, plugins and the secrets proxy stay off.

## Account and profile

VVPost doesn't require an account. The account menu (the avatar on the right of the top bar) shows
the **local profile**, with the display name and the workstation's preferences, stored in
`<userData>/profile.json`, and the status "Local user · Not signed in".

With the Enterprise module installed, the same menu offers sign-in with the corporate account (SSO
in the system browser; tokens stay in the main process only) and, once signed in, shows the
organization, the roles per project and organization switching. An Enterprise context bar appears
under the top bar with the organization, the roles on the open project, the origin of secrets and
the execution target. Without the module, none of this appears and the app works in full.
