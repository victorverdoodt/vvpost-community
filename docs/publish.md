**English** · [Português](publish.pt-BR.md)

# Send to… (publishing and exporting the documentation)

The Documentation's **Enviar para…** (Send to…) button takes the project documentation out of
VVPost: as a **static HTML site** in a folder (for a partner portal, GitHub Pages or Backstage), in
the format of a **plugin exporter** (such as MkDocs for Backstage TechDocs), or to a remote
destination, such as Confluence Cloud or a **plugin publisher**'s, with the person's own account.
The page structure (what becomes a folder, what becomes a page and where the content comes from)
lives in the repository, in `vvpost.publish.json`, and goes to Git with everything else.

The core provides the file format, the page assembly, the `html` exporter and the extension points.
The Confluence Cloud publisher comes with VVPost Enterprise, which also holds the corporate login and
the destinations the organization allows. Exporters for other formats come from plugins
(`contributes.exporters`), and so do publishers for other remote destinations
(`contributes.publishers`, [below](#plugin-publishers)).

In CI, `vvpost docs export` generates the site (or a plugin exporter's output) without opening the
app: see [In CI](#in-ci-vvpost-docs-export).

## The `vvpost.publish.json` file

```json
{
  "$schema": "https://vvpost.dev/schemas/v1/publish.json",
  "targets": [
    {
      "id": "confluence",
      "provider": "confluence-cloud",
      "destination": "catalog:pagamentos",
      "diagrams": "png",
      "structure": [
        {
          "page": "Documentação do projeto",
          "source": "document",
          "children": [
            { "folder": "Guias", "children": [{ "pages": "docs/**/*.md" }] },
            { "page": "Arquitetura", "source": "docs/arquitetura.md#contexto" },
            { "folder": "Referência da API", "children": [{ "each": "connector", "split": "endpoints" }] }
          ]
        }
      ]
    }
  ]
}
```

| Field | What it does |
| --- | --- |
| `id` | The destination's name in the file (lowercase, digits, `.`, `_`, `-`). |
| `provider` | Who serves the destination: `html` (the static site, from the core), the id of a plugin exporter or publisher (`mkdocs`, from the official plugin) or `confluence-cloud` (Enterprise). |
| `destination` | For an exporter, the output folder, relative to the workspace and inside it (`dist/site`). For a publisher, where the structure starts: in Enterprise, a destination from the organization's catalog (`catalog:<id>`), which pins the space and the root page. |
| `diagrams` | How Mermaid diagrams go out: `png`, `svg` or `code` (the code, no image). Default: `svg` for `html` and `png` for the others. |
| `site` | Exporter options: `title` (the site title; defaults to the one in `vvpost.docs.json`), `changelog` (the Changes page; default `true`), `backstage` (Backstage TechDocs) and `baseUrl` (the public address, for `sitemap.xml` and canonical links). |
| `structure` | The tree of folders and pages, up to 8 levels and 200 nodes. |
| `published` | Written by the app after each publish: each page's id, version and hash at the destination, by key. Commit it, so the next publish finds the same pages. |

### Structure nodes

| Node | Becomes |
| --- | --- |
| `{ "folder": "Guias", "children": [...] }` | A folder. |
| `{ "page": "Title", "source": "...", "children": [...] }` | A page. `source` is `document` (the project document), a workspace `.md` (with `#section` for just one excerpt), `connector:<id>` or `endpoint:<connector>/<endpoint>`. Without `source`, the page only groups its children. |
| `{ "pages": "docs/**/*.md", "title": "{{heading}}" }` | One page per file in the glob, in alphabetical order. The title is the file's first heading (`{{heading}}`) or its name (`{{file}}`). The project's source document and files another node already uses are left out. |
| `{ "each": "connector", "split": "endpoints" }` | One page per connector, in name order (`title` accepts `{{name}}` and `{{id}}`; `connectors` limits the list). With `split: "endpoints"`, each endpoint becomes a child page; with `sections` (default), the endpoint stays in a section of the connector's page. |

Each node has a key (`key`) that links the page in the repository to the one at the destination.
The default key comes from the origin (`document`, `file:docs/guia.md`, `connector:billing`,
`folder:guias`...). Give an explicit `key` when you change the title or origin of a page that was
already published, so it doesn't become a new page.

## In the app

1. **Documentação → Enviar para…** (Documentation → Send to…). Without a `vvpost.publish.json`, the
   app creates one with the starter structure above.
2. Pick the destination and sign in with your account. The publisher uses your permissions: you can
   only publish where you can already write.
3. **Ver o que vai mudar** (See what will change) builds the pages, draws the diagrams and compares
   with the destination, without changing anything there. Each page shows up as new, changed,
   unchanged, edited at the destination (someone changed the page after the last publish) or
   outside the structure.
4. Check what to publish. Regular changes come checked; a page edited at the destination and
   archiving only go if you check them. A page that already exists only changes after confirmation.
5. At the end, the app writes the ids to the file's `published`. If the file changed in the
   meantime (a `git pull`, for example), it warns instead of overwriting.

Content goes through the Secret Sanitizer before leaving: no secret value from the vault reaches the
destination. Links between published `.md` files become links between the pages, and workspace
images become attachments.

## Static HTML site (`html`)

The `html` exporter writes the documentation as a site that needs no server and nothing external:
it opens straight from disk and works on any static hosting.

```json
{
  "id": "portal",
  "provider": "html",
  "destination": "dist/portal",
  "site": { "baseUrl": "https://parceiros.acme.dev/pagamentos" },
  "structure": [{ "page": "Pagamentos", "source": "document", "children": [{ "folder": "Referência da API", "children": [{ "each": "connector", "split": "endpoints" }] }] }]
}
```

- One `.html` page per page in the structure (the first one is `index.html`), with stable names from
  the node key (`guias-inicio.html`, `connector-billing.html`), side navigation with the folders, an
  on-page table of contents, previous and next, and search within the site itself (the `/` key).
- Diagrams become images in `assets/` (SVG, or PNG with `"diagrams": "png"`), with the Mermaid code
  below; workspace images also go to `assets/`.
- The accent color, logo, version and organization come from the project template
  (`vvpost.docs.json`).
- Raw HTML in `.md` files is shown as text, and `javascript:` links are removed: the site never
  interprets what came from the files. No secret value gets in (the same Secret Sanitizer as the
  rest of the documentation).
- With `site.baseUrl`, the site gets a `sitemap.xml` and `<link rel="canonical">`.

### Changes page

The folder keeps the export state in `vvpost-site.json`: the hash of every page and endpoint and
what changed in each export. The next export compares against it and adds to the **Mudanças**
(Changes) page (`mudancas.html`) the new, changed and removed endpoints and pages, with the version
name when there is one (`vvpost docs export --label v2.3.0`). An export with no change creates no
entry. In CI, keep the folder between runs (the last deploy's artifact, the `gh-pages` branch) so
the history continues; `"site": { "changelog": false }` removes the page.

### Exporting from the app

The same **Enviar para…**: without a `vvpost.publish.json`, choose **Site HTML** and the folder
(default `dist/site`). There's no account. **Ver o que vai mudar** compares against the previous
export in the folder: a new page, one that changes (with the diff), unchanged, edited by hand in the
folder after the last export, or outside the structure. As with a remote destination, a page that
already exists only changes with confirmation, and whatever left the structure is only deleted if
you check it. At the end, **Abrir a pasta** (Open the folder). `vvpost.publish.json` doesn't change:
the state lives in the folder's `vvpost-site.json`.

The folder must be empty on the first export (hidden files, like `.git`, don't count): VVPost won't
overwrite a folder it didn't create. After that, it only deletes what it wrote itself.

### In CI (`vvpost docs export`)

```sh
npx vvpost docs export --workspace . --target portal --label "$GITHUB_REF_NAME"
```

| Option | What it does |
| --- | --- |
| `--target <id>` | The destination in `vvpost.publish.json` (with an exporter). Without it, the only exportable one; without the file, an `html` site with the starter structure in `dist/site`. |
| `--out <folder>` | A different output folder (relative to the current folder). |
| `--label <version>` | This version's name on the Changes page. |
| `--force` | Overwrites pages edited by hand in the folder. Without it, the command exits with 1 and lists the pages. |
| `--no-plugins` | Only the `html` exporter. |
| `--json -` | The result as JSON on stdout. |

Diagrams become images when the VVPost executable is nearby (the installed app, or `VVPOST_ELECTRON`
pointing to it). Without it (the npm package, a CI runner, the VVBuilder worker), the `html` site
ships its own `assets/mermaid.min.js` and the browser draws the diagrams, with no CDN and only on
pages that have a diagram; the code stays under "Código do diagrama" (Diagram code). Plugin exporters
receive only the Mermaid code. Remote publishers (Confluence Cloud) stay app-only, with confirmation
for each page.

### From the agent (MCP)

`export_docs` with `format: "site"` does the same as `vvpost docs export` with the `html` exporter:
the `html` destination in `vvpost.publish.json` (`target` picks among several) or, without the file,
the site with the starter structure in `dist/site`. `out` changes the folder, always inside the
project, and `label` names the version on the Changes page. A page edited by hand in the folder makes
the call fail with `CONFLICT`; `force: true` overwrites. MCP doesn't load plugins, so a plugin
exporter's destination goes through the CLI, and remote publishers stay app-only.

## MkDocs and Backstage TechDocs

The official **MkDocs e Backstage TechDocs** plugin (`vvpost-plugin-mkdocs`, enabled in the
Extensions Hub) provides the `mkdocs` exporter: an `mkdocs.yml` with the structure's navigation and
one Markdown page per page in `docs/`, with diagrams and images in `docs/assets/`, alerts as
admonitions, and the Changes page. It's the format Backstage TechDocs builds.

```json
{ "id": "techdocs", "provider": "mkdocs", "destination": "techdocs", "site": { "backstage": true }, "structure": [...] }
```

With `site.backstage`, `mkdocs.yml` already uses the `techdocs-core` plugin. Point the component's
`catalog-info.yaml` at the folder (`backstage.io/techdocs-ref: dir:./techdocs`) and TechDocs builds
and publishes it like any MkDocs project. In CI: `vvpost docs export --target techdocs`, then
`techdocs-cli generate` and `publish`.

To publish the ready-made `html` site, without the MkDocs build, `"site": { "backstage": true }` on
the `html` destination also writes the `techdocs_metadata.json` that
`techdocs-cli publish --directory` asks for. On that path TechDocs shows the site's pages as they
are, without its theme; `mkdocs` is the recommended path for Backstage.

## Plugin exporters

A plugin adds formats with `contributes.exporters` in the manifest and `exporters[id].export(ctx)`
in the code ([plugins.md](plugins.md#documentation-exporters)). The exporter runs in the plugin's
process, with the same permissions as nodes: it receives in `ctx.bundle` the pages already built and
free of secrets (the same tree publishers get), the history in `ctx.changelog`, and returns the
files. VVPost does the writing, only inside the output folder; paths with `..`, absolute paths or
`vvpost-site.json` are rejected.

## Plugin publishers

A plugin can also publish to a remote destination (a wiki, a documentation portal, Notion) with
`contributes.publishers` in the manifest and `publishers[id]` in the code, with `plan(ctx)`,
`publish(ctx)` and an optional `session(ctx)` ([plugins.md](plugins.md#documentation-publishers)).
The plugin builds the plan and publishes; VVPost takes care of what belongs to the person:

- **The credential.** In **Enviar para…**, the person pastes the token the manifest asks for (the
  `auth.label`, with the `auth.help` link). It goes straight to the local vault, encrypted and
  outside any project, and works for that publisher in any workspace. **Sair** (Sign out) deletes
  it. A token the plugin's `session` rejects isn't kept.
- **The network.** The plugin only talks to the destination through `ctx.http`, and only with the
  manifest's `hosts`, over HTTPS (HTTP only on loopback). VVPost adds the auth to each request,
  replaces any `Authorization` or `Cookie` the plugin set, doesn't follow redirects (the auth doesn't
  go to another host) and strips the token from what comes back. The plugin never sees the
  credential. Requests use the HTTP settings' proxy and CAs and don't go into history.
- **The confirmation.** The plan and the result are checked field by field, only with the bundle's
  keys. A page the plugin claims to have changed without the person's confirmation becomes a failure
  in the result and isn't written to `vvpost.publish.json`. The stored hash is the bundle's.

The organization turns plugin publishers off together with plugins (the `plugins` feature among
the [disabled features](security-model.md#disabled-features)). An Enterprise module publisher with
the same id wins over the plugin's.

## Extension point for publishers

A publisher implements `DocsPublisher` (`@vvpost/core/docs/publish`) and reaches the app through the
Control Plane extension's `publishers` (the same extension point as the Enterprise module) or from a
plugin, built by `pluginPublisher` from `contributes.publishers`:

```ts
interface DocsPublisher {
  id: string
  title: string
  session(target): Promise<PublisherSession>
  signIn?(target, ctx): Promise<PublisherSession>
  signOut?(target): Promise<void>
  plan(bundle, ctx): Promise<PublishPlan>
  publish(bundle, plan, approval, ctx): Promise<PublishResult>
}
```

- The publisher receives a neutral `PublishBundle`: the node tree with each page's title, hash and
  blocks (headings with anchors, paragraphs, lists, tables, code, alerts, diagrams, links between
  pages and images), plus the attachments. It doesn't read the workspace or interpret Markdown.
- `plan` only reads the destination. `publish` receives the person's approval (`update`,
  `conflicts`, `archive`) and can't change anything outside it.
- The session returned to the UI is copied field by field (`status`, `account`, `destination`,
  `message` and, for a publisher that signs in with a pasted credential,
  `credential: { label, help }`): no token leaves the main process. With `credential`, the dialog
  shows the field, and `signIn` receives the value in `ctx.credential`.
- Each publish becomes a `docsPublish` event in the Control Plane activity, with the counts.
