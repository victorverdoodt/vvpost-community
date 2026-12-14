**English** · [Português](git-workspace.pt-BR.md)

# Git Workspace

The **Git Workspace** panel opens a folder (or clones a repository) and treats the folder as the
workspace: flows, connectors, environments and schemas in [Open Backend](#files-in-open-backend-obk) (`.obk`), versioned with Git. Operations use the system's
`git` executable, so your existing configuration, credentials and SSH keys apply; with no saved
credential, push fails with Git's message instead of hanging on a password prompt.

- Status with the changes, commit of only the checked files, switching and creating branches
  (picking a remote branch creates a local one tracking it), fetch, pull (fast-forward only) and
  push (with no upstream, it publishes to `origin`).
- Side-by-side diff between `HEAD` and what's going into the commit. JSON is compared already
  formatted, so only content changes show up. Each open file (diff or conflict) gets its own tab,
  as in Flow Studio: arrow keys switch tabs, Delete or the middle button closes one, and right-click
  closes the others or all of them. A committed or discarded file leaves the tabs on its own.
- Automatic redaction on commit: if an environment (`environments/*.env.obk`) has an
  `isSecret: true` variable with a plain-text value, the value goes to the
  [local vault](security-model.md#local-vault) and the file is rewritten with `__REQUIRED_SECRET__`
  before the commit. The panel flags those files ("redige N", "redacts N") and the diff already
  shows the redacted version. The secrets file goes into `.gitignore` (which is committed along
  with it when it changes) and can never be committed; if it's already versioned, the panel warns
  you.
- Commits outside the app: "Also check for secrets in commits made outside the app" (Check secrets in
  commits outside the app too), in the Git menu, installs a pre-commit hook (the same as
  `vvpost guard --install`, [CLI](cli.md)). A commit from the terminal or the IDE goes through the
  same check as a commit from the app and is rejected if it carries a vault value, a literal
  credential or a private key.
- Onboarding wizard: right after a clone, the secrets the environments expect but that have no
  value on this machine yet are requested, one step per environment, with the schema's description
  and placeholder. When you open a workspace with pending secrets, a banner in the panel offers the
  same wizard. Values go straight to the local file and never return to the renderer.

The Git module and the panel load only when the tab is opened. The last opened folder is kept in
`<userData>/workspace.json`.

## Files in Open Backend (.obk)

Every project file has two formats with the same content, in the same place and with the same name:

| File | Open Backend | JSON (no longer opened: `vvpost migrate --obk`) |
|---|---|---|
| Flow (and base flow) | `flows/<id>.flow.obk` | `flows/<id>.flow.vvpost.json` |
| Connector | `connectors/<id>.connector.obk` | `connectors/<id>.connector.vvpost.json` |
| Environment | `environments/<name>.env.obk` | `environments/<name>.env.json` |
| Shared schema | `schemas/<Name>.schema.obk` | `schemas/<Name>.schema.json` |

An `.obk` is text with one line per object, which a diff shows line by line and which AI reads with fewer tokens:

```
openbackend 1 dev

environment env.dev "Development"
  variables
    BASE_URL type=string value=http://localhost:3000
    API_TOKEN type=string value=__REQUIRED_SECRET__ isSecret=true
```

Projects are in `.obk`. VVPost no longer opens connectors, flows, environments or schemas in JSON: they stay out
of the catalog, and the app (a banner in the explorer, **Convert to .obk**), `vvpost validate` and the MCP list them.
`vvpost migrate --obk` ([CLI](cli.md)) replaces each JSON file with the `.obk` in the same place, checking that it
reads back to the same value before removing the JSON; whatever doesn't stays in JSON, with the reason. Whatever the
app, the MCP and the CLI create in the project starts in `.obk`. JSON is only for the outside: `vvpost migrate
--to-json` writes the JSON pair for a tool that only reads the old format, and export (OpenAPI, Postman) still works.
The documentation of a connector or base flow stays in the `.vvpost.md` next to it. An `.obk` with an error points at
the line, and the rest of the project keeps loading.

## Projects

A workspace (the open folder, usually a Git repository) can contain several projects. Each project
is a direct subfolder of the workspace with a `vvpost.project.json`:

```json
{ "$schema": "https://vvpost.dev/schemas/v1/project.json", "id": "estoque", "name": "Estoque", "description": "Consultas de produtos e de fornecedores" }
```

```
workspace/
  flows/auth.flow.obk        ← Shared: the auth the projects use
  environments/dev.env.obk          ← Shared: environments for every project
  estoque/
    vvpost.project.json
    flows/cnpj.flow.obk      ← "extends": "auth"
    flows/veiculos.flow.obk  ← "extends": "auth"
    environments/dev.env.obk        ← adds to the Shared dev
  cobranca/
    vvpost.project.json
    flows/cnpj.validar.flow.obk  ← "extends": "estoque:cnpj"
```

- **Shared.** Whatever sits outside any project applies to all of them. Inside a project, the
  Shared connectors and base flows are read-only and can't be overridden: a project file with the
  same id is left out, with a warning. To edit them, open the workspace root.
- **Shared pages.** A project page inherits a Shared page with `herda: /docs/x.md` in its header, and whatever the
  project lacks in `docs/` comes from Shared (pages, unlike connectors, the project can override). See
  [inheritance across projects](documentation.md#inheritance-across-projects).
- **Ids per project.** Each project has its own ids, and the same id can exist in two projects.
  `"extends": "<project>:<id>"` inherits a base from another project, which comes in read-only
  with its chain. A node's connector (`request.connector` or `plugin.connector`) accepts the same
  `<project>:<id>`. In Flow Studio, the node's connector picker lists the other projects' bases in
  one group per project, and the flow runs with the chosen base even before it's saved. A
  reference to a project that doesn't exist, to a base that doesn't exist, or that forms a cycle
  across projects becomes a warning on the file that made it.
- **Environments and secrets.** Shared environments apply in projects. A project environment with
  the same id adds variables or changes their values, and the project wins. Local secrets at the
  root apply in projects, and the project's own (in the [local vault](security-model.md#local-vault),
  one per folder) add to the root's. A project's Secrets module also shows the inherited
  environments, variables and secrets, marked "Compartilhado": they're edited at the root,
  and the value of an inherited secret filled in from the project goes to the root's vault, where
  it's declared.
- **Workspace without projects.** A workspace with no `vvpost.project.json` at all is a single
  project.

In the CLI, a folder inside a project selects that project, the way Git finds the repository.
There, `--project <id>` or `$VVPOST_PROJECT` picks another project, and `vvpost projects` lists
them ([cli.md](cli.md)). Over MCP, `list_projects` lists the projects, `list_projects { open: "<id>" }`
moves the agent's session to another project (`"/"`: the Shared area) with the app following, and every
tool accepts `project` for a single call ([mcp.md](mcp.md)).

In the app, opening a project's folder opens the whole workspace with that project selected: Git
and the repository state stay at the root, while the explorer, tabs, Quick Request and Flow Studio
show the project. In a workspace with projects, the top bar gets a project picker next to the
folder. It switches between projects, opens **Shared (root)** (root) to edit what
everyone inherits, and creates a new project with **New project…** (the subfolder and the `vvpost.project.json`, opened right away). The palette (`Ctrl+K`) has the same commands:
"Switch workspace project…" and "New project in workspace…". The selected project is remembered for next time. When you switch
projects, an open Documentation module shows the new project, and the previous project's file tabs
(documents, diagrams, connectors) close, except those with unsaved changes. In the explorer,
whatever comes from Shared or from another project is marked as shared and opens read-only. Only
the bases some connector in the project inherits from are shown; the rest sit behind "Mostrar N do
Compartilhado sem uso aqui" (Show N unused from Shared) at the end of Connectors (the filter
searches all of them). The picker shows the project's full name, and the workspace folder gives up
space before it does.

### Reference project

A front end or app that consumes an API from another repository looks up that API's catalog over
MCP with a reference project: a `vvpost.project.json` with `reference`, in a folder with nothing
else.

```json
{
  "id": "loja",
  "name": "API da Loja",
  "reference": { "workspace": "../../../loja-backend/vvpost", "openapi": "../../api/loja.json" }
}
```

Paths are relative to the project folder, and the first source that exists wins:

- **`workspace`:** the VVPost folder of the API's repository, when it's cloned alongside. The whole
  catalog comes in, with flows, scenarios, environments and schemas.
- **`openapi`:** the API's spec (JSON or YAML), usually the copy the repository already keeps to
  generate the client. It becomes the catalog through the [OpenAPI import](import-export.md), with
  the routes and schemas, in a temporary folder keyed by content: the same spec isn't converted
  again. This is what applies on a machine with a single repository, like the VVBuilder job.

Over MCP, `project: "<id>"` reads from there (`get_api_catalog`, `get_source`, `validate_body`),
and every write is rejected with `BLOCKED`: the change belongs in the API's repository.
`list_projects` and `vvpost projects` show the reference. With no source at all, the call answers
`UNKNOWN_PROJECT`, saying what it looked for.

### Each project's Git

Each project says where its code's Git is, in the `git` field of `vvpost.project.json`, and VVBuilder
works in that Git:

```json
{ "id": "loja", "name": "Loja", "git": { "pasta": "codigo", "conector": "github", "repo": "acme/loja" } }
```

- **No `git`:** the project uses the workspace root Git, the same as Shared (as it always did).
- **`pasta`:** a Git of its own, in that folder relative to the project's (`.` is the folder itself).
  The root Git ignores that folder (a line in the root `.gitignore`). The folder never leaves the project's.
- **`conector` and `repo`:** the repository came from the Git connector (cloned or created by VVPost), in `pasta`.

The top of the Explorer shows the **Workspace** tree: Shared and each project, with the Git next to the
name ("Git: the root's", "Git: loja (its own)", "Git: acme/loja (connector)"). A node that isn't ready
shows the next step as a button: **Start Git** (with an initial commit of what is in the folder),
**Pick from the connector**, **Create on GitHub**, **Own Git** (a project on the root Git gets its own)
and **Link to GitHub**. Clicking a project opens it.

### Git connector

The Git connector lists, creates and clones GitHub repositories, like Claude Code's repository list. The
credential is the GitHub account signed in to VVPost (below) and, without it, the machine's (`GH_TOKEN`,
`gh auth login` or the one Git already stores for github.com), read on each use: it never goes into the
workspace nor to VVBuilder. Create makes a private repository (unchecking "Private" makes it public), links
it to the project as `origin` and leaves the push to the person, in the Git panel. GitLab and Azure DevOps
come later through the same interface; `VVPOST_GITHUB_API` points at a GitHub Enterprise Server.

### GitHub account in VVPost

As in Visual Studio, you can sign in to GitHub inside VVPost, without `gh` or Git Credential Manager:

- **In the app**: the top of the Explorer's Workspace tree (and the Git connector dialog) shows the account
  in use. **Entrar com GitHub** (Sign in with GitHub) shows a code, opens `github.com/login/device` and waits
  for the authorization (the OAuth device flow, with repository access and organization read). **Usar um
  token** (Use a token) accepts a GitHub personal token. The sign-out button deletes the token.
- **In the CLI**: `vvpost git login` shows the code and the address and waits; `vvpost git login --token`
  reads a personal token without echo (or from stdin). `vvpost git whoami` shows the account in use and
  `vvpost git logout` signs out.
- **Through MCP**: `project_git { op: "account" }` shows the account in use. The agent uses the account to
  list, create (private by default) and clone, but never signs in, never signs out and never sees the token.

The token stays in the local vault of the user folder (encrypted, with the key in the system vault), works
for any workspace and never goes into a project, a log or VVBuilder. With the account, the app's Git (clone,
fetch, pull and push) authenticates to github.com through a header passed only to the Git process: nothing is
written to `.git/config` and the token never shows up on the command line. Without an account, the machine's
credential applies.

The sign-in through GitHub gives a token that expires after 8 hours, plus a single-use refresh token. VVPost
renews it on its own (the app and the CLI alike) a few minutes before it expires, with no secret, and keeps
the new pair in the vault. If GitHub refuses the renewal (refresh token revoked or six months unused), the
account is removed and you sign in again. Without network, the account stays and the next call tries again.

### Workspace formats

The **New project** wizard asks how to organize the workspace, and each format is just the root Git plus
each project's `git` field:

| Format | Root Git | Each project's Git | For whom |
| --- | --- | --- | --- |
| `unico`: a single repository | docs, VVPost and code | the root's | monorepo: each project folder with its docs |
| `central`: central docs | docs and VVPost of all | its own, in `codigo` | a docs repository apart from the code |
| `hibrido`: a base the projects extend | the base (Shared) | its own, in `.` | organization docs inherited (`extends`, `herda:`) |
| `separados`: several repositories | none | its own, in `.` | each repository with its VVPost, opened together |

The wizard can also start from an **existing VVPost repository** (owner/name): **Extend** clones it as
Shared and creates the projects in the format, inheriting from it; **Edit** only clones it, to change its
documentation. A front end or app that only reads another repository's catalog uses the
[reference project](#reference-project).

### The same setup from the screen, the CLI and the MCP

| Step | Explorer | CLI | MCP |
| --- | --- | --- | --- |
| See the state | Workspace tree | `vvpost git status`, `vvpost projects` | `project_git { op: "status" }`, `list_projects` (`git` field) |
| Start Git | Start Git / Own Git | `vvpost git init [--project id] [--pasta p]` | `project_git { op: "init", project, pasta }` |
| Commit everything that changed | Git panel | `vvpost git commit -m <message> [--project id]` | `project_git { op: "commit", message, project }` |
| Merge a branch into the current one (the VVBuilder delivery in `vvbuilder/principal`) | Git panel, Merge | `vvpost git merge <branch> [--project id]` | `project_git { op: "merge", branch, project }` |
| Connector repository | Pick from the connector / Create on GitHub | `vvpost git repos`, `vvpost git create`, `vvpost git clone owner/name --project id` | `project_git { op: "list" \| "create" \| "clone" }` |
| Link a Git already in the folder | Link to GitHub | `vvpost git link [owner/name] --project id --pasta p` | `project_git { op: "link" }` |
| New project | Create a new project… | `vvpost projects new <name> --git raiz\|novo\|owner/name` | `create_project { name, git }` |
| GitHub account | Sign in with GitHub (top of the Workspace tree) | `vvpost git login [--token]`, `vvpost git whoami`, `vvpost git logout` | `project_git { op: "account" }` (read only) |
| Set up a format | New project wizard | `vvpost git setup <format> --projects a,b [--base owner/name]` | `project_git { op: "setup", format, projects, base }` |

`setup` builds the whole workspace in one call. Plugin pages with `repo` in the manifest get the same
through `vvpost.repo`: `projects()`, `init({ project, pasta })` and `{ project }` in the `info`, `send`
and `receive` options; the plugin's answer can ask for `sync` and `receive` with `project`, and
`ctx.params.projects` carries each project's Git. `projects()` also says which project is open (`open`) and each Git's
main branch (`state.defaultBranch`), and `newProject({ name, git: "raiz" | "novo", pasta })` creates a project without
switching the open one. Cloning a connector repository stays in the Explorer: a page doesn't bring one of the person's
account repositories to the machine. This is how [VVBuilder](https://github.com/victorverdoodt/vvpost-plugins/tree/main/official/vvpost-vvbuilder)
picks the project that receives a job and brings the delivery back to its Git.
