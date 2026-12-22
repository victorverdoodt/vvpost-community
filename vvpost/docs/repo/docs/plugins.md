**English** · [Português](plugins.pt-BR.md)

# Plugin SDK and the Extensions and Plugins tab

Plugins add two kinds of contributions to Flow Studio, two more to the documentation, and screens of their own to the app:

- **Node types**: a flow step that receives its configuration and the output of the previous nodes
  (`$nodes`) and returns a value, which becomes `$nodes.<name>.data`.
- **Protocol adapters**: a call over a protocol that isn't plain HTTP (GraphQL, gRPC,
  Kafka). The output has `data`, `status` and `headers` like a request node's, and the adapter
  inherits the baseUrl, headers, auth and mTLS of the node's connector. An adapter is also a protocol in
  [Quick Request and test scenarios](#protocols-in-quick-request-and-scenarios).
- **Documentation exporters**: one more format in **Send to…** and in `vvpost docs
  export` ([below](#documentation-exporters)).
- **Documentation publishers**: one more remote destination in **Send to…** (a wiki, a
  portal), using the person's own account ([below](#documentation-publishers)).
- **Pages**: a plugin screen in **Plugin pages**, isolated in an iframe with no network, that talks
  to the API of a workspace connector through VVPost ([below](#plugin-pages)).
- **Commands**: `vvpost <namespace> <command>` in the CLI and the same actions as MCP tools
  ([below](#commands-in-the-cli-and-tools-in-mcp)).

Each plugin runs in its **own process**, with the permissions it declares. VVPost ships five
official plugins, and others are installed through the **Extensions and Plugins** tab: from a registry, from a
`.zip`/`.tgz` package or from a folder, with an Ed25519 signature checked before installing.

| Official plugin | Contributes | What for |
| --- | --- | --- |
| [`vvpost-plugin-javascript`](../plugins/vvpost-plugin-javascript) | `javascript.script` and `javascript.request-script` nodes | Transform and combine responses with JavaScript (`return` or `output`), with `await http.send(...)` |
| [`vvpost-plugin-graphql`](../plugins/vvpost-plugin-graphql) | `graphql` adapter | A query or mutation with variables (GraphQL over HTTP), using the connector's headless auth |
| [`vvpost-plugin-grpc`](../plugins/vvpost-plugin-grpc) | `grpc` adapter | Unary and streaming calls over HTTP/2, with types from a pasted `.proto` or from server reflection |
| [`vvpost-plugin-kafka`](../plugins/vvpost-plugin-kafka) | `kafka` adapter | Produce, consume and list topics, with SASL (PLAIN, SCRAM, OAUTHBEARER), TLS and Kafka's compression codecs |
| [`vvpost-plugin-mkdocs`](../plugins/vvpost-plugin-mkdocs) | `mkdocs` exporter | The documentation as an MkDocs project, the Backstage TechDocs format |

## Trust model

Read this before installing or writing a plugin.

**A plugin runs in a runtime sandbox, with whatever its manifest declares.** The plugin process
starts with the [Node permission model](https://nodejs.org/api/permissions.html) turned on and
VVPost's network guard installed before the plugin's code:

| The plugin can | The plugin can't |
| --- | --- |
| Read files in its own folder (the `main`, `node_modules`) | Read other files (the workspace, the local vault, the user folder) |
| Send requests through `ctx.http.send`, via the host, with the connector's auth | Write files, spawn subprocesses, Worker Threads, native addons, WASI or `process.binding` |
| Connect to the hosts in `permissions.network` (TCP, TLS, HTTP/2, `fetch`, WebSocket) | Connect to or resolve other hosts via DNS, use UDP or local sockets, or open a server (only with `"*"`) |

The network guard checks the host on `net.Socket` and again on the native handle: an IP only passes if it's
in the rules or came from a DNS lookup of an allowed host. The patched entry points
are frozen. A plugin with no declared network, on Linux with unprivileged user namespaces
(the norm on Fedora, Debian and Arch; Ubuntu 24.04 restricts them through AppArmor), also runs
inside an **empty network namespace**: there, not even a raw socket gets out, because the barrier is the kernel's. The
Extensions and Plugins tab tells you when this layer is active; `VVPOST_NETNS=0` turns it off.

In other situations the barrier is the runtime's: it closes Node's documented paths, but it isn't
an operating system boundary, and code written to get around it is a risk only
trust in the author can address. That's why:

1. **Only you install plugins.** The official ones ship with the app. Others come in through the Extensions and Plugins tab
   (from a registry, a file or a folder), which shows the id, version, author, files, what
   the plugin contributes, the network it asks for and who signed it before copying anything.
   Install only plugins from people you trust, and be wary of a plugin that asks for `"*"` without a reason.
   The [signature](#signature) says the plugin hasn't changed since the author's key
   signed it; it doesn't say the author is trustworthy.
2. **Nothing runs from a workspace.** VVPost never loads a plugin from inside an open or cloned
   repository. A flow can reference a plugin node, but if the plugin isn't
   installed and enabled the node fails with `PLUGIN_UNAVAILABLE`, without running anything.
3. **The connector's token stays in the main process.** When the plugin sends a request through
   `ctx.http.send`, the connector's auth (bearer, OAuth2, login...) and mTLS are applied in the
   host. The plugin only gets the response.
4. **Environment `{{VAR}}`s are resolved in the host.** The configuration reaches the plugin with
   a literal `{{API_TOKEN}}`; the value is only filled in at send time, in the main process.
   Text coming from an earlier node (through the config or read from `ctx.nodes`) that contains `{{...}}`
   stays literal when sent: text from a response never becomes an environment secret (the same
   rule as the request node). A plugin that writes `{{API_TOKEN}}` into a request to a
   server that echoes what it receives can still get the value: see item 1.
5. **The process starts with an empty environment.** `process.env` in the plugin has none of the
   app's or the system's variables (not even `NODE_OPTIONS`).
6. **Per-process limits.** Heap up to 256 MB, a time limit per call (default 30 s, `timeoutMs` on the
   node). A timeout or cancellation aborts `ctx.signal`; if the code doesn't stop within 1 s (an infinite
   loop, for example), the process is killed. Running out of memory or throwing an exception outside
   a call only takes down that process: the node fails with `PLUGIN_CRASHED` and the next use starts
   a new one. The app and the other plugins carry on.
7. **Network limits through the host.** Within one node execution, `ctx.http.send` accepts up to 100
   requests, 6 at a time, with a timeout of up to 120 s; beyond that it rejects with
   `POLICY_DENIED` ([dispatch limits](security-model.md#dispatch-limits)). The plugin's own network, when declared, is outside these
   limits, but tied to the declared hosts.
8. **Flow data goes to the plugin.** The plugin receives the output of the nodes before
   its own (`ctx.nodes`), like the Python node.

### Declared network

A plugin that speaks its own protocol (gRPC, Kafka, a cloud SDK) declares in its manifest the
hosts it connects to:

```json
"permissions": { "network": ["connector", "config:brokers", "*.confluent.cloud:9092"] }
```

| Rule | Allows |
| --- | --- |
| `api.example.com`, `10.0.0.5`, `[::1]` | The host (any port) |
| `api.example.com:443` | The host on that port only |
| `*.example.com` | Subdomains (not `example.com` itself) |
| `connector` | The host of the node connector's `baseUrl`, with environment variables resolved |
| `config:<field>` | The hosts written in that field of the node's configuration (e.g. `b1:9092, b2:9092`, or URLs) |
| `*` | Any host, UDP, local sockets and servers: the user's network |

Without `permissions`, the plugin has no network of its own. A connection outside the rules fails with
`POLICY_DENIED` and the message names the host. Changing the permissions (by reinstalling the plugin) restarts its
process.

A protocol that doesn't go through `ctx.http.send` (gRPC, Kafka) needs the connector's
credentials in the plugin itself. For that, the manifest declares `"connectorCredentials": true`, and the
adapter receives `ctx.connection`: the resolved baseUrl, the headers with auth already applied (an
OAuth2 token, for example), the credentials (`auth.username`/`password` from basic auth,
`auth.token` from the others) and the connector's mTLS. It's an exception to item 3 above, so it comes with
a lock: a plugin with `connectorCredentials` can only declare `connector` and `config:<field>`
in `network`, so the credentials only go to the connector's host or to the hosts the
user wrote on the node. The Extensions and Plugins tab shows "receives the credentials of the node's connector" among the
permissions.

The `javascript.script` node runs the user's script in a `node:vm` context without `require`,
`process` or `fetch`. That prevents accidental misuse, but `node:vm` isn't a security
boundary either: in practice, the script has the same access as the plugin. Run scripts
you trust, as you would in a terminal.

## Extensions and Plugins

The tab has three parts: **Explore** (the plugin catalog), **Installed** and **Sources**.

### Explore: the plugin catalog

Explore searches the enabled sources by name, summary and what the plugin contributes, with filters by
source and category. Each card shows the **source tag** (Community, or the name of the index you
added), the author, the license, the permissions on one line (no network, network only to the
connector, some hosts or any network) and whether the author signs. The same id in two sources shows
up twice, each with its own tag.

Plugins marked **official** come first. They are maintained by the VVPost team in the `official/` folder of
[vvpost-plugins](https://github.com/victorverdoodt/vvpost-plugins) and each version is signed by the
same curator key that signs the Community index. The mark only shows for the Community at its default
address: a mirror or a source you added never marks a plugin as official.

**Install** fetches from the author's repository the commit the index pins, builds the plugin with the
recipe (see [Building from source](#building-from-source-plugin-catalog)), checks that the package has
the index hash and adds the author signature the index keeps; the steps show instead of a spinner.
Then comes the usual preview (permissions, network, signature), and nothing is copied before you
confirm. With the author key pinned in the entry (`publicKey`), the package has to be signed by it.
Building needs `git` and, for plugins with dependencies, `npm`.

The tab opens with the copy of each index saved on disk (`plugins.indexes` in the user data folder), with no
network, and then reads the sources again: a published `index.json` is revalidated by its `ETag`, so an unchanged
index isn't downloaded again. Without network, Explore keeps the saved list and says from when it is. The saved copy
goes through the same signature check (the Community still needs the curator key), and **Install** always reads the
index of now, so a new revocation is never missed. In the Command Palette, **Search plugins…** opens Explore with the
focus on the search and **Install plugin…** asks for the id (`id` or `id@version`) and opens the preview; an id that
is in two sources isn't picked for you.

Catalog rules:

- **Updates only from the same source.** A plugin installed from one source (or registry) is not
  updated by another with the same id: a public index doesn't replace a private plugin. To switch
  sources, remove the plugin first.
- **Compatible version.** It installs the newest stable, non-`yanked` version whose `apiVersion` this
  VVPost loads and whose `engines.vvpost` accepts the app version. Without one, the card says why.
  Another version comes from the card's picker.
- **Revocation.** A version in the source's `revoked.json` doesn't install, and whoever has it sees
  the warning in Installed.

The plugin name (or **README and details**) opens the plugin details: the repository README **at the
commit the index pins** for the version, rendered like the documentation (relative links point to the
repository at that commit), with the permissions, what it contributes, the repository and the commit. The
README comes from what the index publishes (`readmes/<id>/<version>.md`) or, without it, from the file
on GitHub at that commit; since the commit doesn't change, it is kept on disk and opens without network
from then on. Outside GitHub and without the index copy, the details show the repository link.

### Sources

**Community** (the index of the `vvpost-plugins` repository, published at
`https://victorverdoodt.github.io/vvpost-plugins/index.json` with the curators' signature, which the app
requires through the key pinned in its code) ships with the app and can only be turned off. You add others:

- an `index.json` published over HTTPS (same format, schema
  [`plugin-index.json`](../packages/schemas/schemas/plugin-index.json)), with `index.sig.json` next to
  it when signed;
- the **Git repository of an index** (`https://…` or `git@…`), with the `vvpost-plugins` layout
  (`plugins/<id>.json`, `revoked.json`, `signatures/<id>/<version>.sig.json`). The app clones it with
  your `git` credentials, so a private index and private plugins work like any private repository of
  yours.

Sources live in `<userData>/plugins.json`, shared with the CLI. `VVPOST_PLUGIN_INDEX_URL` replaces the
Community URL (a mirror, for example).

#### An organization's private index

`vvpost plugin index init <folder> --name "Acme plugins"` creates the layout of a private index (`plugins/`,
`signatures/`, `readmes/`, `revoked.json`), a README and a CI (`.github/workflows/validar.yml`) that calls the reusable
`indice-privado.yml` workflow of `vvpost-plugins`. Push it to a private Git repository and add it as a source.

- **The organization's own plugins:** in the plugin's repository, `vvpost plugin submit --index-dir <index checkout>
  --key <file.key>` writes the entry, owners and signature; open the pull request in the index. Plugins in private
  repositories are fetched with the CI's `PLUGINS_TOKEN` secret (read access to those repositories).
- **Every pull request:** `vvpost plugin index check . --base origin/main` checks entries and `revoked.json`, refuses a
  published version whose commit or hash changed and builds from the commit every new version, with the hash and the
  author's signature from the entry. `--all` builds every version that isn't yanked.
- **Community mirror:** `vvpost plugin index mirror <id>[@version]... --index-dir .` copies the chosen version from the
  Community (checked against the curator key; `--from <source>` reads another source) into the private index, with the
  author's signature and the README. A revoked version doesn't come in, and a version already mirrored with another
  commit or hash is refused. The organization approves in its index's pull request and, with Enterprise, turns off the
  Community in the policy: people install only what the mirror lists.
- **Nightly compatibility matrix:** `vvpost plugin index compat . --channel release|next --json -` builds each plugin's
  newest stable version from its commit, checks the hash and loads it in an isolated process, like the app, checking
  that it exports every node, adapter, exporter, publisher and extractor of its manifest. The Community runs it every
  night against the current VVPost release and against the next one (the `main`) and publishes the result in
  `compat.json`, next to `index.json` (a Git index keeps it at the root). Extensions and Plugins and `vvpost plugin info`
  show **tested with VVPost X** and warn when the next version breaks the plugin; what `main` breaks and the release
  loads becomes an issue in `vvpost-plugins` naming the author, before the release.

With VVPost Enterprise, the organization's policy (`plugins` in the Control Plane) can impose index sources
(they show with a lock and can't be removed or turned off), turn off the Community, keep only the
organization's sources, forbid installing from a folder, `.zip` or registry, and allow or forbid plugins by id,
author key (`key:<key>`) or source (`source:<name>`), with a ceiling on network and connector credentials. A
forbidden plugin shows the reason on its card and doesn't install; one already installed stops loading, with the
reason in Installed. Each install, update and removal goes to the Control Plane's central audit trail (id,
version, source, commit and hash).

### Installed

Installed lists the official and installed plugins, with the state of each one's process (stopped,
starting, active), what each contributes, the network it declares, the signature, where it came from and the
process's last failure. A catalog plugin shows its source, the commit, the new version when the
source has one (**Update**) and any revocation. From there you can:

- **enable and disable** a plugin (official ones too). Disabling stops the process, and its
  nodes start failing with `PLUGIN_UNAVAILABLE`;
- **install from a file** (`.zip`, `.tgz`, `.tar.gz` or `.tar`): the package is extracted into a temporary
  folder (`<userData>/plugins.staging`), and the preview is the same as for a folder. A package with everything
  inside a single folder (like `npm pack`'s `package/`) uses that folder as the root. The package is
  refused entirely if it has links, absolute paths or paths with `..`, duplicate names, a password-protected
  or zip64 `.zip`, or more than 5000 files or 100 MB;
- **install from a registry** (the **Registries** section, under Sources): you add the index URL, the panel lists
  its plugins with the installed version, and **Install** or **Update to X** downloads the package,
  checks the SHA-256 and shows the preview;
- **install from a folder**: the app reads `vvpost-plugin.json`, shows the preview and, if you
  confirm, copies the folder (without `.git`) to `<userData>/plugins/<id>`;
- **remove** an installed plugin (official ones can only be disabled), and **stop trusting**
  a key (the **Trusted keys** section).

Installing the same id again replaces the previous version. Only what the preview showed can be
installed: if the folder or the package changes between the preview and the click (another id, another version, another
signature), the installation is refused. In the installed folder, `.vvpost-install.json` records the source and
the verified signature.

### Signature

A signed plugin has `vvpost-plugin.sig.json` at its root: the SHA-256 of every file in the folder,
the id and the version, and an Ed25519 signature over all of it, with the public key alongside. In the
preview, the app recomputes the hashes and checks the signature:

The key from `vvpost plugin keygen` also has an ML-DSA-65 key (FIPS 204, post-quantum), and then the file
carries a second signature, `pq`, over the same hashes and both public keys. Both must match. An older
VVPost ignores `pq` and checks only the Ed25519 one, so a plugin signed with both still installs there. A
trusted key saved with its ML-DSA-65 key, a key pinned with `publicKeyPq` by the index, and an installed
version that carried `pq` all require it: removing `pq` from the file doesn't make the plugin pass for the
same author. An older key file (Ed25519 only) keeps working; `vvpost plugin keygen ml-dsa-65 --out <file>`
creates the ML-DSA-65 key to append to it. The Community index already carries the curators' ML-DSA-65 signature, and
the app requires it.

| Signature | In the preview | Installs? |
| --- | --- | --- |
| Valid, trusted key or pinned by the registry | "signed by Acme (fingerprint)" | Yes |
| Valid, unknown key | Shows the fingerprint and offers **Trust this key** | Yes |
| Unsigned | Warns that nothing guarantees who wrote it or that the plugin hasn't changed | Yes (from a folder, a file, and a registry without a pinned key) |
| Invalid (a file changed, added or missing, another id/version, a signature that doesn't match) | The reason | No |

Two rules protect updates:

- **The key that signed the installed version must sign the new one.** An update that's
  unsigned, or signed by another key, is refused; if the key change is expected, remove the plugin
  and install it again.
- **A registry can pin the key** for a plugin or a version (`publicKey` in the index):
  then the package must be signed by it, and the preview shows "assinado por registro
  <name>" (signed by registry <name>).

Check the fingerprint with the author through another channel before trusting a key. Trusted
keys are stored in `<userData>/plugins.json`.

### Registry

A registry is a static JSON file served over HTTPS (HTTP only on `localhost`), for example on
GitHub Pages or in a bucket. Package URLs can be relative to the index.

```json
{
  "version": 1,
  "name": "Acme Plugins",
  "plugins": [
    {
      "id": "acme-greeter",
      "name": "Acme Greeter",
      "description": "Saudações",
      "author": "Acme",
      "publicKey": "<chave pública Ed25519 em base64, do vvpost plugin keygen>",
      "versions": [
        { "version": "1.2.0", "url": "acme-greeter-1.2.0.zip", "sha256": "<sha256 do pacote>" }
      ]
    }
  ]
}
```

The panel installs the newest version that isn't a pre-release. The package must have the id and
version the index announces and its SHA-256; with `publicKey` (on the plugin or the version), it must also carry
that key's signature. No official registry is configured: the registries are the ones you
add.

Two enabled plugins can't contribute the same node type or the same protocol: the
second one shows a conflict error until you disable one of them. An official plugin id can't
be installed over.

The plugin manager is a main-process chunk loaded the first time the Extensions and
Plugins tab or a flow with a plugin node is used. No process starts at boot: installed plugins add nothing
to the app's startup time or to idle RAM.

## Plugin nodes in a flow

In Flow Studio, the **+ Plugin…** picker lists the contributions of enabled plugins. The inspector
builds the form from the manifest's fields. In the flow file the node looks like this
(schema [`flow.json`](../packages/schemas/schemas/flow.json), `FlowPluginNode`):

```json
{
  "id": "user", "name": "User", "type": "plugin",
  "plugin": {
    "adapter": "graphql",
    "connector": "connector.api",
    "config": {
      "url": "/graphql",
      "query": "query ($id: Int!) { user(id: $id) { id name } }",
      "variables": { "id": "{{ $nodes.Session.data.userId }}" }
    }
  }
}
```

- `plugin.node` (a node type, e.g. `javascript.script`) **or** `plugin.adapter` (a protocol).
- `connector` and `ignoreHttpErrors` only apply with `adapter`.
- `timeoutMs`: default 30000.
- `config`: the manifest's fields. Missing fields use their `default`; an empty `required` field is a
  `CONFIG_ERROR`. Text with `{{ $nodes... }}` receives the values of earlier nodes (text
  that is only the reference becomes the value with its own type), except in fields with
  `"templates": false`. Environment `{{VAR}}`s stay literal until the host sends them.

| Node error | When |
| --- | --- |
| `PLUGIN_UNAVAILABLE` | No enabled plugin contributes the type or protocol; the plugin has a conflict or its main didn't load |
| `PLUGIN_ERROR` | The plugin's code threw an error (the message includes the error's `code`, if any), or returned something that isn't JSON |
| `PLUGIN_CRASHED` | The process died (an exception outside the call, memory) or was killed because a call hung |
| `TIMEOUT`, `ABORTED` | It went past `timeoutMs`, or the flow was cancelled |
| `CONFIG_ERROR` | An empty required field, the wrong type, a connector that doesn't exist |
| `HTTP_STATUS` | The adapter returned a 4xx/5xx `status` and the node doesn't set `ignoreHttpErrors` |

The plugin's `console.log` and `ctx.log` show up in the node's logs, in the inspector.

### Plugins declared in the workspace

`vvpost.plugins.json`, at the workspace root (next to the Shared area, applying to every
project), says which plugins the flows and endpoints use and which version of each one works. That way, whoever
clones the repository or runs CI knows what to install, and a different version doesn't run without a warning:

```json
{
  "$schema": "https://vvpost.dev/schemas/v1/workspace-plugins.json",
  "plugins": {
    "vvpost-plugin-javascript": "^1.1.0",
    "vvpost-plugin-kafka": "1.0.0"
  }
}
```

The version can be exact (`1.0.0`), compatible (`^1.1.0`: the same major, from that one up; before 1.0,
the same minor), same minor (`~1.1.0`), minimum (`>=1.1.0`) or any (`*`).

`vvpost validate` and `vvpost run` stop with code 2 before any request, with one line per
problem, when:

- a declared plugin isn't installed, is disabled, has an error or has a version outside the requested range
  (the line gives the requested version, the installed one and its folder);
- a node or protocol in use comes from a plugin that isn't in the file (the line says what to declare);
- a node or protocol in use doesn't come from any enabled plugin. This applies even without the file.

On a filtered run (`--flow`, `--connector`), `run` checks only the declared plugins: a
flow from another part of the workspace doesn't block the run. Without the file, any installed and
enabled plugin works, with no version check. With `--no-plugins`, nothing is checked, and plugin nodes fail with
`PLUGIN_UNAVAILABLE`.

A plugin can also name the catalog source it must come from, with the object form
`"acme-greeter": { "version": "^1.2.0", "source": "Acme" }`: a plugin with the same id from another source (or a
folder) is a problem. That way a public index doesn't stand in for a private plugin with the same name.

#### The lock: `vvpost.plugins.lock.json`

`vvpost plugin lock` writes, next to `vvpost.plugins.json`, the version, the source, the commit and the SHA-256 of
the canonical package of each declared plugin as it is installed now. Commit it: it is what the team tested.

```json
{
  "$schema": "https://vvpost.dev/schemas/v1/workspace-plugins-lock.json",
  "lockVersion": 1,
  "plugins": {
    "acme-greeter": { "version": "1.2.0", "origin": "catalog", "source": "Acme", "sourceUrl": "https://github.com/acme/vvpost-plugins", "repository": "https://github.com/acme/greeter", "commit": "3f1c9a0…", "artifactSha256": "9b2e…" },
    "vvpost-plugin-javascript": { "version": "1.1.0", "origin": "official" }
  }
}
```

`vvpost plugin install --from-lock --yes` (in CI, before `run`) installs exactly that: each catalog plugin from the
same source, at the locked version, and refuses it when the source now pins another commit or the build gives
another hash. What already matches stays. An official plugin comes with VVPost, so the lock only records its version.

With the lock, `validate` and `run` also stop when the installed plugin has another version, came from another source,
was built from another commit or has another hash (the line says to run `install --from-lock`), and when the source
revoked the installed version. The revocation comes from the copy of the source index saved on disk, so `validate`
doesn't go to the network for it.

### vvpost-plugin-javascript

```js
// nodes tem a saída dos nós anteriores
const items = nodes.Cart.data.items
console.log('itens', items.length)
const res = await http.send({ method: 'GET', url: '{{BASE_URL}}/rates' })
return { total: items.reduce((s, i) => s + i.price, 0) * res.json().brl }
```

In the script: `nodes`, `output` (an alternative to `return`), `console`, `http` (the SDK's `ctx.http`)
and `signal`. The Visual Data Picker writes the reference as `nodes.Name.data.field`. Syntax errors
and exceptions point to the script line.

The `javascript.request-script` node is a request's pre or post script
([quick-request.md](quick-request.md#pre-and-post-scripts)): it receives the request (`request`), the
response (`response`, in post), the environment's variables and those from earlier scripts, and exposes the
`vv` API (`vv.request`, `vv.response`, `vv.variables`, `vv.test`, `vv.expect`). It returns
`{ request, variables, tests }`; the next request node reads the modified request with
`fromScript`. It's the node Quick Request builds under the hood and that **View as flow** shows.

### vvpost-plugin-graphql

Fields: `url` (default `/graphql`, relative to the connector's baseUrl), `query`, `variables`
(a JSON object), `operationName`, `headers` (an object) and `ignoreErrors`. The output is
`{ data: <body { data, errors }>, status, headers }`, so the result ends up in
`$nodes.User.data.data.user`. A response with `errors` fails the node with the messages
(`[GRAPHQL_ERRORS] GraphQL: ...`), unless `ignoreErrors` is checked.

### vvpost-plugin-grpc

The node's connector provides the server: `grpc://host:port` (plain-text HTTP/2) or `grpcs://` (TLS,
with the connector's mTLS). The connector's headers and auth become the call's metadata.

Fields: `service` (`package.Service`, or just `Service` if the name is unique), `method`, `message`
(the request as JSON, using the proto3 mapping: int64 as text, bytes as base64, enums by
name; in client streaming, a list sends several messages), `proto` (optional), `metadata`
(an object) and `emitDefaults`. Without a `.proto`, the types come from server reflection
(`grpc.reflection.v1`, falling back to `v1alpha`) and are cached for 60 s. With a `.proto`, paste
the file; imports other than `google/protobuf` are pasted one after another, each starting
with `syntax`. Well-known types (`Timestamp`, `Duration`, `Struct`, `Any`, wrappers,
`FieldMask`) follow proto3's JSON mapping.

The output is `{ data, status, headers }`: `data` is the response (a list in server streaming),
and `headers` has the headers and trailers, with `grpc-status` and `grpc-message`. A status other
than OK becomes the equivalent HTTP status (`NOT_FOUND` → 404, `UNAUTHENTICATED` → 401, `UNAVAILABLE` →
503...) with `data: { code, message }`, and fails the node with `HTTP_STATUS` unless it sets
`ignoreHttpErrors`. The plugin only connects to the connector's host.

### vvpost-plugin-mkdocs

The documentation's `mkdocs` exporter: an `mkdocs.yml` with the navigation from `vvpost.publish.json` and one
Markdown file per page, in the format Backstage TechDocs builds. It doesn't run in flows; it shows up
in **Send to…** and in `vvpost docs export`. Guide in [publish.md](publish.md#mkdocs-and-backstage-techdocs).

### vvpost-plugin-kafka

The node's connector provides the bootstrap broker: `kafka://host:9092` or `kafkas://host:9093` (TLS,
with the connector's mTLS). Basic auth on the connector becomes SASL PLAIN or SCRAM-SHA-256/512, and
bearer or OAuth2 becomes OAUTHBEARER (the **SASL mechanism** field chooses; on automatic, basic uses
PLAIN if the broker accepts it). It works with Kafka 1.0 or newer, with no dependencies.

| Operation | Fields | `data` |
| --- | --- | --- |
| Produce | `topic`, `key`, `value` (text goes as is, other JSON is serialized), `headers`, `partition`, `acks`, `compression` (`gzip`, `zstd`) | `{ topic, partition, offset, timestamp }` |
| Consume | `topic`, `from` (the latest, the beginning, now, a time, an offset), `count` (up to 1000), `partition`, `timestamp`, `offset`, `maxWaitMs`, `format` | A list of `{ topic, partition, offset, timestamp, key, value, headers }` |
| Topics | `topic` (empty lists them all) | `{ clusterId, controller, brokers, topics: [{ name, partitions }] }` |

The key picks the partition the same way the Java producer does (murmur2). Consuming doesn't join a consumer
group or commit offsets: it's a read, like a `kafka-console-consumer` without a group. Batches
compressed with gzip, snappy, lz4 or zstd can be read. The value comes out as JSON when it is JSON, otherwise
as text (`format` forces JSON, text or base64). Offsets are text, since they're int64.

The plugin connects to the connector's host and to those in the **Brokers** field. If the cluster advertises brokers
under other names (a multi-node cluster, or a managed service), write them there
(`b1.kafka:9092, b2.kafka:9092` or `*.kafka.example.com:9092`); a broker advertised outside those
fails with `POLICY_DENIED`. Verified against Kafka 3.9 (KRaft) with SASL PLAIN and SCRAM and all
four compression codecs; the repository's tests use a fake broker
([`test/helpers/fake-kafka.ts`](../test/helpers/fake-kafka.ts)) and run against a real broker
with `VVPOST_KAFKA_BROKER=host:port`.

## Protocols in Quick Request and scenarios

The adapters of enabled plugins also run outside Flow Studio, along the same path as a plugin
node: the same sandboxed process, the same network rules, the connector's inheritance and, with
`permissions.connectorCredentials`, the resolved connection in `ctx.connection`.

**Quick Request.** The **Protocol** picker, before the method, offers HTTP and the adapters of enabled
plugins (GraphQL, gRPC, Kafka...). The list is read when the picker is about to be used (or
a plugin tab appears), so opening the app doesn't load the plugin manager. In a plugin protocol, the method, URL,
params, headers and body give way to the fields the adapter declares in its manifest, and sending uses the
context's connector and environment. The `{ data, status, headers }` output becomes the response: `data`
as text goes as is and anything else becomes JSON (with `content-type: application/json` if the adapter
didn't send another), no `status` means 200, and the response says "pelo adapter <protocol>" (through the <protocol> adapter; the plugin's
logs go in the title). Cancelling is the same button. Picking an endpoint with `plugin` in the context
switches the tab to its protocol, with the config from the file; **Generate test scenario** saves
whatever changed in the fields as `overrides.config`. Plugin calls from Quick Request don't go into
the history.

**Endpoint with a plugin.** A connector endpoint can be called through an adapter:

```json
{
  "id": "publicar",
  "name": "Publicar pedido",
  "method": "POST",
  "path": "/pedidos",
  "plugin": {
    "adapter": "kafka",
    "config": { "operation": "produce", "topic": "pedidos", "value": { "id": 1 } },
    "timeoutMs": 10000
  },
  "scenarios": [
    {
      "id": "grande",
      "name": "Pedido grande",
      "overrides": { "config": { "value": { "id": 2, "total": 9999 } } },
      "capture": { "offset": "body.offset" },
      "assertions": [{ "target": "status", "operator": "equals", "expected": 200 }]
    }
  ]
}
```

`method` and `path` serve as a label (in the matrix, in Quick Request); `headers`, `query` and `body`
don't apply. In scenarios, `overrides.config` merges with `plugin.config` field by field, and
`null` removes a field (back to the manifest's default). Assertions and `capture` read the
response as they do for HTTP: `status`, `headers.<name>` and `body.<path>` over the adapter's
`data`. Config text with `{{$capture.<name>}}` receives what a `dependsOn` scenario
captured; that value, like a `$nodes` one, doesn't turn into an environment `{{VAR}}` if the plugin sends it
through the host. Environment `{{VAR}}`s stay literal in the config, as on the node.

The app, `vvpost run` and the webhook server run these scenarios with the enabled plugins
(the CLI without them with `--no-plugins`). Over MCP, as with plugin nodes in the AI's flows, they don't: the
scenario comes back with `PLUGIN_UNAVAILABLE`, because the AI's guard doesn't reach the plugin process.

## Writing a plugin

A plugin is a folder with the manifest and a JavaScript file:

```
acme-greeter/
  vvpost-plugin.json
  index.js
```

### Manifest (`vvpost-plugin.json`)

Validated by the [`plugin.json`](../packages/schemas/schemas/plugin.json) schema (`PluginManifest`).

```json
{
  "$schema": "https://vvpost.dev/schemas/v1/plugin.json",
  "id": "acme-greeter",
  "name": "Acme Greeter",
  "version": "1.0.0",
  "author": "Acme",
  "main": "index.js",
  "apiVersion": 1,
  "contributes": {
    "nodes": [
      {
        "type": "acme.greet",
        "title": "Greet",
        "fields": [{ "key": "name", "label": "Nome", "type": "text", "required": true }]
      }
    ],
    "adapters": [
      {
        "protocol": "acme",
        "title": "Acme RPC",
        "fields": [{ "key": "method", "label": "Method", "type": "text", "required": true }]
      }
    ]
  }
}
```

| Field | Rule |
| --- | --- |
| `id` | lowercase and hyphens; it's the name of the installed folder |
| `version` | semver (`1.2.0`, `1.2.0-beta.1`) |
| `main` | `.js`/`.cjs` (CommonJS) or `.mjs` (ES module), inside the plugin folder |
| `apiVersion` | `1` in this version of VVPost |
| `engines.vvpost` | VVPost version range (`>=0.6.0`, `^0.5.0`...): outside it the app refuses to install |
| `build` | How VVPost builds the plugin from source, for the [plugin catalog](#building-from-source-plugin-catalog): `none`, `npm` or `bundle` |
| `entry` | Source file of the `bundle` recipe (TypeScript or JavaScript, such as `src/index.ts`); the result goes to `main` |
| `permissions.network` | Hosts the plugin connects to on its own ([Declared network](#declared-network)); without the field, none |
| `permissions.connectorCredentials` | `true` hands `ctx.connection` to adapters; only with `network` restricted to `connector` and `config:<field>` |
| `contributes.nodes[].type` | `<namespace>.<name>` (e.g. `acme.greet`) |
| `contributes.adapters[].protocol` | e.g. `grpc`; `http` and `https` are reserved |
| `contributes.diagrams` | icons and blocks for the diagram editor ([below](#diagram-editor-icons-and-blocks)) |
| `contributes.exporters[].id` | a documentation exporter, the `provider` of a `vvpost.publish.json` target ([below](#documentation-exporters)); `html` and `confluence-cloud` are reserved |
| `contributes.publishers[]` | a remote documentation publisher, with `hosts` and `auth` ([below](#documentation-publishers)); its `id` can't repeat an exporter's |
| `contributes.pages[]` | a plugin page, with `id`, `title`, the HTML in `file` (inside the folder, up to 2 MB) and the `connector` it talks to ([below](#plugin-pages)); up to 10 per plugin |
| `fields[].type` | `text`, `textarea`, `code`, `json`, `number`, `boolean`, `select` (with `options`) |
| `fields[].templates` | `false` delivers the text without resolving `{{ $nodes... }}` |
| `fields[].language` | only for `code`; `javascript` with `templates: false` makes the Data Picker write `nodes.X` |

### Diagram editor icons and blocks

`contributes.diagrams` extends the palette of the documentation's [diagram editor](documentation.md#diagrams)
with icon libraries and blocks. It's data only: nothing from the plugin runs for this
(`main` is still required in the manifest, and can export `{}`).

```json
{
  "id": "acme-nuvem",
  "name": "Acme Nuvem",
  "version": "1.0.0",
  "main": "index.js",
  "apiVersion": 1,
  "contributes": {
    "diagrams": {
      "iconPacks": [{ "prefix": "acme", "title": "Acme Nuvem", "file": "icons/acme.json" }],
      "blocks": [
        {
          "title": "Função",
          "category": "Acme",
          "code": "  fn@{ icon: \"acme:funcao\", label: \"Função\", pos: \"b\" }",
          "icon": "acme:funcao"
        }
      ]
    }
  }
}
```

| Field | Rule |
| --- | --- |
| `iconPacks[].prefix` | lowercase and hyphens; unique among enabled plugins (two plugins with the same prefix conflict); `vv` belongs to VVPost |
| `iconPacks[].file` | JSON in the [Iconify](https://iconify.design/docs/types/iconify-json.html) format (`icons`, `width`, `height`), inside the plugin folder; up to 4 MB and 10,000 icons |
| `blocks[].category` | the palette group (e.g. `AWS`, `Kafka`) |
| `blocks[].code` | a Mermaid snippet inserted at the cursor or wherever the block is dropped |
| `blocks[].icon` | the icon shown in the palette, `prefix:name` |

Icons work in `architecture-beta` (`service fn(acme:funcao)[Função]`) and in flowchart nodes
(`fn@{ icon: "acme:funcao" }`). Each icon's SVG goes through DOMPurify before entering the
diagram: `<script>` and `on*` attributes are removed.

### Code

The `main` file exports the implementations, under the same keys as the manifest:

```js
// @ts-check
/** @type {import('@vvpost/plugin-sdk').PluginModule} */
module.exports = {
  nodes: {
    'acme.greet': {
      run(ctx) {
        ctx.log('saudando', ctx.config.name)
        return `Olá, ${ctx.config.name}!`
      }
    }
  },
  adapters: {
    acme: {
      async send(ctx) {
        const res = await ctx.http.send({ method: 'POST', url: '/rpc', body: { method: ctx.config.method } })
        return { data: res.json(), status: res.status, headers: res.headers }
      }
    }
  }
}
```

In an `.mjs`, use `export default { nodes, adapters }`. The plugin doesn't need any VVPost
package at runtime; [`@vvpost/plugin-sdk`](../packages/plugin-sdk) has the types
(`PluginModule`, `NodeContext`, `AdapterContext`, `HttpResponse`...), `definePlugin` and
`PluginError`, which you can bundle in or use only for the types via JSDoc.
npm dependencies go in the plugin folder: `node_modules` is copied on install (up to 5000
files and 100 MB per plugin).

### The `ctx`

| Field | What it is |
| --- | --- |
| `config` | The manifest's fields with defaults applied and `{{ $nodes... }}` resolved |
| `nodes` | The output of earlier nodes, as in `$nodes` (a copy) |
| `node` | `{ id, name }` of the running node |
| `timeoutMs` | The time allowed for this call |
| `signal` | An `AbortSignal` aborted on cancellation or timeout: stop working when it fires |
| `log(...)` | Node logs (also `console.*`) |
| `http.send(req)` | A request through VVPost's dispatcher: `{ method, url, headers, body, timeoutMs }`. A `body` object becomes JSON. Resolves with `{ status, statusText, headers, body, truncated, durationMs, json() }`; network errors reject with a `code` (`TIMEOUT`, `CONNECTION_REFUSED`, `AUTH_FAILED`, `POLICY_DENIED`...) |
| `connector` | Adapters only: the id of the node's connector. A relative url uses its baseUrl |
| `connection` | Only in adapters of plugins with `permissions.connectorCredentials`: `{ url, headers, query, auth?, tls? }` of the node's connector, with environment variables resolved (`tls` has `ca`, `cert`, `key` in PEM and `pfx` in base64) |

`run` (node) returns any JSON-serializable value, which becomes `$nodes.<name>.data`.
`send` (adapter) returns `{ data, status?, headers? }`. Throwing an error fails the node with
`PLUGIN_ERROR`; a `code` on the error shows up in the message.

### Plugin pages

A page is the screen a plugin brings to the app, like VVBuilder's: it becomes a module of its own in the sidebar
(under Integrations, with the manifest's `title` and `icon`), with the app's environment selector. **Plugin pages**
lists them all in one tab and stays in the command palette.

```json
"contributes": {
  "pages": [{ "id": "home", "title": "VVBuilder", "file": "ui/home.html", "connector": "vvbuilder" }]
}
```

The HTML in `file` runs in a `sandbox="allow-scripts"` iframe: an opaque origin, with no access to the app, the preload
or Node, and a CSP that cuts the network (a direct `fetch` fails). Scripts, styles, images (as `data:`) and fonts go in
the file itself. The page talks to VVPost only through `window.vvpost`:

| Call | What it does |
| --- | --- |
| `vvpost.request({ method, url, headers, body, timeoutMs })` | Sends the request through the page's connector (`connector`), in the chosen environment: VVPost adds the connector's baseUrl, headers and auth, and the page gets `{ status, statusText, headers, body, truncated, durationMs, json() }`, never the credential. Relative URLs only (`/jobs`); an absolute one is refused with `POLICY_DENIED`. What the page writes is sent as is: a `{{VAR}}` in the URL, a header or the body is not replaced by the environment's value |
| `vvpost.call(method, params)` | Runs `pages[id].call(ctx)` in the plugin process, with `ctx.method`, `ctx.params` and `ctx.http` bound to the same connector. The returned value resolves the promise; an error rejects it with `message` and `code` |
| `vvpost.context()` and `vvpost.onContext(fn)` | `{ pluginId, pageId, connector, repo, findings, containers, secrets, relay, environmentId, colorScheme, theme, route }`; `onContext` fires when the person switches environment, without reloading the page |
| `vvpost.onRoute(fn)` | The Explorer item the person clicked with the page already open (`route`, see below); the one that opened the page comes in `context().route` |

The requests of an open page (direct ones and those from `ctx.http`) add up to at most 120 a minute, 6 at a time and
120 s each; going over rejects with `POLICY_DENIED`. They don't go to History. Closing the page cancels what was in
flight. Without `connector` in the manifest, the page makes no requests at all; with a connector the workspace doesn't
have, the screen says so and calls fail with `CONNECTOR_MISSING`. The Extensions and Plugins tab shows in the
permissions which connector each page talks to.

`icon` is one of `app-window` (the default), `activity`, `bot`, `boxes`, `gauge`, `git-branch`, `hammer`,
`layout-dashboard`, `rocket` and `workflow`.

#### The app's look

The page should look like the rest of VVPost, not like a separate app. The bridge puts VVPost's design tokens on the
page's document as CSS variables, before the page's script runs and again on each `onContext`: `--vvpost-surface`,
`--vvpost-panel`, `--vvpost-elevated`, `--vvpost-fg`, `--vvpost-muted`, `--vvpost-faint`, `--vvpost-border`,
`--vvpost-border-subtle`, `--vvpost-accent`, `--vvpost-accent-hover`, `--vvpost-success`, `--vvpost-warning`,
`--vvpost-danger`, `--vvpost-info`, `--vvpost-font-sans`, `--vvpost-font-mono`, `--vvpost-radius-control` and
`--vvpost-radius-card`. It also sets `color-scheme` and the `dark` class on `<html>` from the app's scheme (not the
system's). The same values come in `context().theme`, without the prefix. Use them with a fallback, for an older VVPost:

```css
:root { --bg: var(--vvpost-surface, #fff); --fg: var(--vvpost-fg, #1d1f24); --accent: var(--vvpost-accent, #2f6fde); }
body { font: 13px/1.45 var(--vvpost-font-sans, system-ui, sans-serif); background: var(--bg); color: var(--fg); }
```

#### A section in the Explorer (`explorer`)

A page with `main` can declare `"explorer": { "title": "VVBuilder", "refreshSeconds": 20 }` to put a section of its own
in the Explorer, next to Connectors and Flows, as VVBuilder does with its pipeline. VVPost calls `pages[id].call(ctx)` in
the plugin process with `ctx.method === "explorer"` (and `ctx.http` bound to the page's connector, in the chosen
environment) when the Explorer opens, when the window comes back into focus, when a plugin or the workspace changes and
every `refreshSeconds` (default 30, between 10 and 600) while the window is visible. The call returns the items:

```js
// index.js
if (ctx.method === 'explorer') {
  const waiting = (await ctx.http.send({ method: 'GET', url: '/api/jobs?status=waiting' })).json()
  return {
    items: [
      { id: 'waiting', label: 'Waiting for you', badge: String(waiting.length), tone: 'warning', route: 'jobs',
        items: waiting.map((j) => ({ id: 'job-' + j.id, label: '#' + j.id + ' ' + j.title, route: 'jobs/' + j.id })) }
    ]
  }
}
```

Each item has `id` and `label` and, optionally, `detail` (the tooltip), `badge`, `tone` (`success`, `warning`,
`danger`, `muted` or `running`, the dot's color; `running` is work in progress, in a color of its own), `route` and `items` (one more level). VVPost keeps two levels and at most 200
items, cuts long texts and drops items without `id` or `label`. Clicking an item opens the page as a module and hands
`route` to it (`context().route` on the first open, `vvpost.onRoute(fn)` after). The section also has the page's
connector, which opens in the Catalog. When the workspace doesn't have the connector, or the call fails, the section
shows the error. These calls count toward the limits of a page of their own, like any open page.

An item can also carry `action: { label, method, params? }`: clicking an item without `route` (or its context menu)
runs `pages[id].call(ctx)` with `ctx.method === method` and `ctx.params === params`, and the response's `message` shows
up as a notice. `method` follows `^[a-z][A-Za-z0-9_.-]{0,63}$`.

With `repo` in the manifest, the response to `explorer`, to an action, to `menu` or to the chat can ask VVPost to do the
Git work itself, so the person never has to press "send": `sync: { url, ref?, since? }` runs `vvpost.repo.send(url, …)`
(the section then shows "Commits sent up to …", or a warning when sending fails, without hiding the items) and `receive: { url, branch }` runs `vvpost.repo.receive(url, …)`,
with the same rules as the page's calls. `ctx.params.repo` carries `vvpost.repo.info()` for these calls. `receive` and
`review` can carry `path` (the absolute folder of the repository a job was created in) and `remote` (its remote URL):
with `path`, VVPost uses that folder's Git and never the open workspace or `project`; the folder must exist, be a Git
repository and, with `remote`, have that remote among its own (`.git` at the end and https vs. ssh of the same
host/owner/name are the same). Otherwise the call fails with the reason and nothing is brought in.

#### In the app's own parts (`chat`, `docs`, `menu`, `status`)

A page with `main` can put what it does in the parts VVPost already has instead of drawing them inside its own screen.
VVPost draws everything with its own components, from what the plugin process returns, and checks each response
(lengths, counts, known fields only) before it reaches the screen.

| Manifest | Where it shows | What VVPost calls |
| --- | --- | --- |
| `"chat": { "title"?, "refreshSeconds"? }` | A section of the corner bubble's conversation list (the agent's MCP log stays apart); the closed bubble counts the conversations that wait for the person (`waiting`) and the system notifies new ones; clicking the bubble, the conversation, the system notification or a status bar item with `tone: "warning"` opens the first waiting conversation already scrolled to the message that asks for the action (the last `open` one, else the last one not from the person), highlighted along with the buttons | `chat.threads` → `{ threads: [{ id, title, detail?, badge?, tone?, waiting? }], setup?: [{ id, label, done, detail?, action?: { label, doc? \| route? \| import? \| workspace? \| relay? } }], create?: { placeholder?, detail?, actions?: [{ id, label, primary? }], attachments?, options? } }` (up to 100 threads, 8 setup steps and 3 create buttons); `chat.thread` (`params.id`) → `{ title, detail?, route?, messages: [{ id, from, me?, to?, kind?, text, at?, attachments?, open?, replyTo?, quote?, reactions?: [{ emoji, from }] }], actions?: [{ id, label, primary?, text?, confirm? }], compose?: { placeholder?, to?: [{ value, label }], attachments? }, steps?: [{ label, state, since? }], live?: { text, at?, files? }, options?: [{ id, label, value, choices: [{ value, label, when? }] }] }` (the last 500 messages, 20 KB each, up to 8 actions, up to 12 steps); `chat.send` (`params { id, text, to?, replyTo?, attachments?, options? }`); `chat.action` (`params { id, action, text?, options? }`); `chat.create` (`params { text, action?, target?, attachments?, options? }`). `chat.threads` and `chat.create` also get `params.relay: { pronto }`: `false` when VVPost's MCP is not up for an outside agent (no app server, no tunnel and no `vvpost-mcp` in use), so a plugin whose only agent is the relay can say what is missing instead of opening work nobody picks up. `attachments` (`true` or `{ accept?, max?, maxBytes? }`; 5 files of 10 MB by default, at most 10 of 25 MB) gives the box a paperclip, and pasting an image attaches it too; the files reach the plugin in `params.attachments` as `[{ name, type, size, data }]`, with `data` in base64 and only the file name. An `open` message gets a Reply button; an action with `text: "required"` needs the comment box filled; an action with `confirm` (the phrase, or `true` for the label with "?") needs a second click within 4 s. With `create`, the bubble with no conversation shows the "Ask … for something" box and, with conversations, a "New request" button; without `create`, the bubble offers no way to ask. While a `setup` step is not `done`, the bubble shows the list instead of the conversations, each step with its state and a button (`doc` opens a page of the plugin in Documents, `route` opens the plugin page there, `import` opens the contract import, `workspace` asks for the working folder like VS Code's Open Folder, `relay` turns on the MCP tunnel like **Activate tunnel** on the MCP screen); with `connector` in the manifest, VVPost adds the connector step itself and answers it without calling the plugin when the workspace lacks it. `steps` (`state`: `done`, `current`, `failed` or `todo`; `since` in ISO 8601) shows where the run is at the top of the conversation and how long the current step has been running. `live` (text up to 200 characters, `at` in ISO 8601, up to 30 paths in `files`) is the conversation's now: a line pinned above the messages with what the agent is doing right now, how long ago, and the files it has touched; it goes away when the plugin stops sending it. `options` (up to 4 selectors, like the model picker in Claude Code) sits above the conversation box and, in `create`, above the new-request box: a choice with `when` shows only when the other selector has that value (the model that depends on the CLI); the pick goes in `params.options` of `chat.send` and `chat.create`, and changing a selector in a conversation sends `chat.action` with `action: "options"` right away. Message text shows the markdown agents write (paragraphs, headings, lists, `code`, bold, italic and code blocks), built without HTML. `reactions` (up to 12, each one to three emoji and nothing else, with who reacted) show as chips under the message: whoever only acknowledges reacts instead of writing a reply, like in Claude Code. When a response brings a branch (`receive`), the bubble's notice offers **Merge into the current branch** (fast-forward when possible, a merge commit when the current branch moved on; in a Git with no commit yet, the current branch starts at the received one and the folder files go into a commit on top; on a conflict the merge stays in progress and the notice points to the Git panel to resolve it; with folder changes the merge would overwrite, nothing changes and the notice asks for a commit first) and **Switch to** that branch, in the root Git, so the delivery shows in the Explorer; both are always done by the person using the app. Each plugin with `chat` gets its own section in the list, and each conversation opens on its own |
| `"docs": { "title"? }` | Read-only pages in Documents, grouped by `group`, opened in a tab | `docs` → `{ pages: [{ id, title, group?, markdown }] }` (up to 100 pages of 200 KB, rendered like the workspace's Markdown, without HTML) |
| `"menu": { "label", "targets"? }` | An item in the Explorer context menu of connectors, endpoints, scenarios, flows and Markdown pages (`targets` limits the kinds) | `menu` with `params.target` `{ kind, name, connectorId?, endpointId?, scenarioId?, flowId?, file? }` and `params.draft: true` → `{ draft }` (the suggested request: the bubble opens with it in the new-request box for the person to edit, and sending goes to `chat.create` with the same `target`) or `{ message? }` (the plugin already made the request) |
| `"status": { "refreshSeconds"? }` | An item in the status bar; clicking opens the chat (with `chat`) or the page | `status` → `{ text, tone?, title? }` (text up to 48 characters) |

```js
// index.js
if (ctx.method === 'status') return { text: 'VVBuilder: 2 waiting for you', tone: 'warning' }
if (ctx.method === 'chat.send') {
  await ctx.http.send({ method: 'POST', url: `/api/jobs/${ctx.params.id}/canal`, body: { texto: ctx.params.text } })
  return {}
}
```

A response to an item action, `chat.action`, `chat.send`, `chat.create` or `menu` can carry, besides `message` (up to
300 characters):

- `tone` (`success`, the default, `warning`, `danger` or `muted`): the chat notice uses that tone. An error the plugin
  throws always shows as an error, with the error icon and color, apart from the success notice.
- `copy: { label?, text }` (or just the text, up to 2,000 characters): what the person needs to use later, like the
  terminal line. It goes in a block with a Copy button that stays until dismissed; for an Explorer action, the bubble
  opens with it instead of a toast that goes away.
- `chat`: the conversation the bubble opens next (the request became `"job:12"`).

The chat shows the person's message right away (it goes back to the box if the plugin refuses it) and says "New
messages below" when a message arrives with the list scrolled up.

In the permissions, the Extensions and Plugins tab lists each of these, and the official VVBuilder plugin uses all four, plus `history`.

#### Project file editor (`editor`)

A page can become the editor for project code files with certain extensions, such as an OpenSCAD editor for `.scad`
files:

```json
"pages": [{
  "id": "editor", "title": "OpenSCAD", "file": "ui/editor.html",
  "editor": { "extensions": [".scad"], "newFile": { "label": "OpenSCAD model", "template": "// parameters\nwidth = 40;\n" } }
}]
```

- **Opening.** Clicking the file in the Explorer opens the page as that file's tab, with the file in
  `context().file`. When more than one page declares the extension, the longest match wins (`.tar.gz` before `.gz`).
  The tab bar has **Open as text**, which switches to the text editor, and a button to go back to the plugin.
- **Reading and saving.** The page reads and writes only that file, through the same path as the text editor:
  `vvpost.file.read()` returns `{ file, text, version, ... }` and `vvpost.file.write(text, version?)` saves and returns
  the new version. The version keeps the page from overwriting a save made elsewhere. In a page that did not open as an
  editor, both fail with `NO_FILE`.
- **Creating.** With `newFile`, the Explorer's **New file** creates a file with that extension already holding the
  `template`.
- **Preview.** To show a result (a mesh, a figure), the page calls its own plugin (`vvpost.call`), which runs the
  program with `ctx.tools.run` ([External tools](#external-tools-in-docker-contributestools)).
- **Permission.** The install preview says "the page opens and saves the project's .scad files".

#### In History and in each endpoint's history (`history`)

A page with `main` can bring to History the runs that happened outside VVPost, such as the scenarios VVBuilder runs in
each job's gates, and tell each endpoint's history in the Catalog.

```json
"history": { "label": "VVBuilder", "refreshSeconds": 60 }
```

| Call | When | What comes back |
| --- | --- | --- |
| `history.runs` (`params.known`: the ids History already has, up to 200) | With History or an endpoint's history in view, at most every `refreshSeconds` (default 60, from 15 to 3600); Reload history reads right away | `{ runs: [{ id, at?, title?, ref: { label, detail?, chat?, route? }, report }] }`, up to 20 per call. `report` is the `vvpost run --json` JSON (version 1), up to 5 MB |
| `history.endpoint` (`params.target { connectorId, endpointId, name, method, path }`, `params.refs`: the ids of this plugin's runs that went through the endpoint) | When the History tab of an endpoint opens in the Catalog | `{ items: [{ id, title, detail?, state?, tone?, at?, chat?, route? }] }`, up to 50: the plugin's runs that touched the endpoint, with each one's state |

Each `history.runs` run goes in as a CLI run at the metadata level (status, timings and assertions of each scenario,
through the Secret Sanitizer and the personal data mask), with the `label` badge and a filter of the same name next to
Agent. The inspector says "Run by VVBuilder, job #12" and leads to the conversation in the balloon chat (`ref.chat`,
with `chat` in the manifest) or to the page at the route (`ref.route`). The same `id` never goes in twice, and outside
requests don't replay from here. An endpoint's History tab gathers the History runs that went through it (from any
origin, with the result of its own tests only) and, for each plugin with `history`, what `history.endpoint` returned.

```js
// index.js
if (ctx.method === 'history.runs') {
  const jobs = (await ctx.http.send({ method: 'GET', url: '/api/jobs?gates=1' })).json()
  return { runs: jobs.filter((j) => !ctx.params.known.includes(String(j.id))).map((j) => ({ id: j.id, ref: { label: 'job #' + j.id, chat: 'job:' + j.id }, report: j.contract })) }
}
```

#### The workspace's Git (`repo`)

A page with `connector` can declare `"repo": { "branches": "vvbuilder/" }` to take the open workspace's repository to
the connector's service and bring the work back as a branch, with VVPost's Git and credentials (the page needs no GitHub
token). The content goes and comes back through VVPost: the page only gets the summary.

| Call | What it does |
| --- | --- |
| `vvpost.repo.info()` | `{ name, branch, head, defaultBranch, remote, changes }`: the name comes from `origin` (or the folder), `remote` has no user, password or query, and `changes` counts what isn't committed |
| `vvpost.repo.send(url, { ref, since })` | Sends the committed history of the local branch `ref` (default: the main one) as a Git bundle, in 4 MB parts: `POST url` with `{ ref, head, since, part, parts, data }` (`data` in base64). With `since` (a commit the service already has) an ancestor of the head, only what came after goes; equal to the head, nothing goes. Uncommitted work doesn't go. Returns `{ ref, head, since, parts, bytes }` |
| `vvpost.repo.receive(url, { branch })` | Fetches `GET url?part=n` until the bundle is complete (each response is `{ parts, data }`), which must hold a single branch, and creates or updates `branch` with it. Only with the `branches` prefix and never the current branch; the working tree and the index don't change (the app's notice offers switching to it, with a click from the person using VVPost). The commits the bundle depends on must exist in the repository. Returns `{ branch, head, bytes }` |
| `vvpost.repo.projects()` | The Git of the Shared root and of each workspace project (`{ root, open, shared, projects }`, each with `id`, `name`, `mode` and `state`: `{ repo, branch, head, defaultBranch, remote, name, changes }`); `open` is the project open in the app. `info`, `send` and `receive` take `{ project }` in the options to use the project's Git, and a native call's answer can ask for `sync`, `receive` and `review` with `project` |
| `vvpost.repo.init({ project, pasta })` | Starts the project's Git (or the root's, without `project`), with an initial commit of what is already in the folder |
| `vvpost.repo.newProject({ name, git, pasta })` | Creates a project in the workspace without switching the open one: `git: "raiz"` uses the root's Git and `"novo"` starts its own Git in `pasta` (default `.`). Returns `{ project, folder, git }` |

Pushing the branch that came back is up to the person using VVPost (Git panel). The bundle is capped at 512 MB, and the
parts count toward the page's limits. In the permissions, the Extensions and Plugins tab shows that the page reads Git
and with which prefix it creates branches; `repo` without `connector` is refused at install.

##### Reviewing a branch in the Git panel (`review`)

With `repo`, the response to an item action, to `chat.action`, `chat.send` or `menu` can ask VVPost to open a review in
the native Git panel, so the person reads the diff there before deciding, instead of a text summary:

```js
return {
  review: {
    url: `/api/jobs/${id}/vvpost/previa`, // GET url?part=n → { parts, data }, the same bundle as receive
    title: `#${id} Fix the login`,
    detail: 'awaits approval · score 92',
    base: 'main',                          // local branch to compare against (default: the main one)
    key: String(id),                       // comes back in review.action; a new review with the same key replaces the old one
    actions: [
      { id: 'aprovar', label: 'Approve', primary: true, text: 'optional' },
      { id: 'pedir-mudanca', label: 'Request change', text: 'required' }
    ]
  }
}
```

VVPost fetches the bundle (one ref) into a hidden ref, `refs/vvpost/review/<id>`, never a branch: the working tree, the
index and the branches don't change. The Git panel opens on the review, with the proposal's commits and each file's
side by side diff against the merge-base with `base` (an environment file shows secrets redacted, as in the changes
list). The panel lists open reviews while the person works on something else.

An action calls `pages[id].call(ctx)` with `ctx.method === "review.action"` and
`ctx.params = { action, text?, notes?, key?, head, base }`, in the environment where the review opened. An action with
`text: "required"` needs the comment. The response is processed like the others (`message`, `receive` to bring the
branch, even a new `review`), and the answered review closes; "Close the review" closes it without calling the plugin.
Either way the hidden ref goes away. Up to 6 actions, `title` up to 160 characters, `detail` up to 300.

With `notes: true` in the `review`, the diff accepts notes pinned to a line: clicking a line number (on either side)
opens the note, and the notes go with every action, in `ctx.params.notes = [{ path, line, side, text, excerpt? }]`
(`side` is `head` for the proposal's line and `base` for the one before; `excerpt` is the line as the person read it, to
find it again if the file changes). Up to 50 notes, only on files in the review, with text up to 2,000 characters. In a
review with notes, an action with `text: "required"` accepts the comment or at least one note. VVBuilder uses it for
"Request change": each note goes to the Fixer pinned to the file and the line.

#### Containers on the machine (`containers`)

A page can start its own service in the Docker of whoever uses VVPost, as VVBuilder does with the orchestrator and the
worker. The manifest declares the Compose file (a file in the plugin folder), the project name, the images (with the
tag), the `.env` secrets, the port and, when needed, the variable for the Docker socket group:

```json
"containers": {
  "project": "vvbuilder-local",
  "compose": "setup/compose.yml",
  "images": ["pgvector/pgvector:pg16-trixie", "ghcr.io/victorverdoodt/vvbuilder-worker:v0.11.0"],
  "secrets": ["POSTGRES_PASSWORD", "WORKER_TOKEN"],
  "port": { "variable": "VVBUILDER_PORT", "default": 8090 },
  "socketGroup": { "variable": "DOCKER_GID", "image": "ghcr.io/victorverdoodt/vvbuilder-worker:v0.11.0" }
}
```

VVPost finds the runtime through the Docker API: `DOCKER_HOST`, the active `docker` context, Docker Desktop and Docker
Engine, Rancher Desktop in dockerd (moby) mode, Colima and OrbStack. Without a runtime it says what is missing: nothing
installed, installed and stopped, or Rancher Desktop in containerd mode (which has no Docker API). Before starting, it
checks the file: only the manifest images, no `build`, no `privileged`, no host network, PID or IPC, no `env_file`,
`extends`, `include`, `configs` or `secrets`, and the only machine path mounted is `/var/run/docker.sock`. The files
live in the VVPost data folder (`containers/<project>/`): the `compose.yml` copied from the plugin on every start and
the `.env`, readable only by the user, with the secrets generated once (32 bytes in hex) and never changed. When the
port is taken by another program, it tries the next 20. A VVPost with its own data folder (`--user-data-dir`, as in tests or
a second install) gets its own stacks: the Compose project name gains a suffix from that folder (`vvbuilder-local-1a2b3c`),
so its Start never touches the default install's stack. A compose file that names its own volumes or containers uses
`${COMPOSE_PROJECT_NAME}` for that.

| Call | What it does |
| --- | --- |
| `vvpost.containers.detect()` | `{ runtime, cli, installed, problem }`: the runtime that answered (name, endpoint, version, CPUs, memory), the `docker` and the compose version, the installed apps (Docker Desktop, Rancher Desktop with its engine) and the problem (`no-runtime`, `stopped`, `containerd`, `no-cli`, `no-compose`) with the hint |
| `vvpost.containers.status()` | `{ runtime, status, spec, connector }`: `spec` has the project, the images and the preferred port, `connector` says whether the page connector already exists, and `status` has `configured`, `port`, `url`, the services (`name`, `state`, `health`, `image`, and `outdated` when the image is no longer one of the manifest's, as after updating the plugin without bringing the stack up again) and the running or last operation (`kind`, `running`, `step`, `error`, the last 200 docker lines, without the `.env` values) |
| `vvpost.containers.up()` | Starts in the background (check, pull the images, read the socket group, `up -d`); follow it with `status()`. When the stack is up and the open workspace still lacks the page connector (`connector`), the app creates it with `http://127.0.0.1:<port>`, as `connect()` does, so the person does not need a second click (0.5.47-beta) |
| `vvpost.containers.stop()` / `down()` | Stops the containers, or removes them with the network. Volumes stay |
| `vvpost.containers.reset()` | Deletes everything of the project, volumes and `.env` included, to start over. `up()` without the secrets in the `.env` (no file, or only the CLI login chosen before the first `up()`) and with volumes from an earlier install, such as another VVPost on the same Docker, fails with `code: "stale-volumes"` (new passwords would not open the old database) |
| `vvpost.containers.connect(url?)` | Creates the page connector (`connector`) in the open workspace, with the baseUrl `http://127.0.0.1:<port>` or the `url` of a server already running elsewhere (http or https). An existing connector does not change |

In the permissions, the Extensions and Plugins tab shows the project and the images before installing.

##### Kits on top of an image (`containers.kits`)

Optional tooling that not everyone wants in the image (an emulator, a video renderer) comes in as **kits**, plugins for
the image: `"kits": { "base": "<one of the images>" }` in `containers`. A kit is a `kits/<id>/` folder with a `kit.json`
(`id` equal to the folder name, `nome`, `versao`, `descricao`, `ferramentas`) and a `Dockerfile` that starts `FROM base`
and reads `ARG KIT` (VVPost passes `KIT=sim`); the build context is the folder that contains `kits/`. A kit that needs
tooling built separately declares it in `"build": { "contextos": { "<name>": { "dockerfile": "toolchain.Dockerfile",
"target": "kit" } } }` (inside the kit folder), which becomes `--build-context <name>=` of the image built first and is
only rebuilt when that Dockerfile changes.

The person picks the folder, in a VVPost dialog; the page only picks ids, and the choice asks for a confirmation that
names the folder and the image. On the next start, after pulling the images, VVPost builds one layer per kit on this
machine, in id order, each on top of the previous one, tagged `vvpost-kits/<project>:<hash>` (the hash of the base and
of each kit's files: the same choice with the same files builds nothing), and in the copy of the Compose file it swaps the
base for the built image in the `image` of the services that use it and in those services' variables with the same
value. The status counts the built image as one of the manifest's. A failed build is the start's error, and clearing the
choice goes back to the image as shipped.

| Call | What it does |
| --- | --- |
| `vvpost.containers.kits.list()` | `{ base, source, available: [{ id, name, version, description, tools, chosen }], chosen, image, built, problems }`: the chosen folder, its kits, the choice, the image of the last build and its kits, and what is wrong in the folder (broken manifest, id different from the folder, missing Dockerfile) |
| `vvpost.containers.kits.source({ clear? })` | Opens the VVPost folder dialog (`clear: true` forgets the folder and the choice) |
| `vvpost.containers.kits.choose(ids)` | Asks for the confirmation and saves the chosen kits, only those in the folder; an empty list goes back to the image as shipped. Applies on the next `up()` |

From the terminal, `vvpost <namespace> containers kits` lists, `--source <folder>` (or `--clear`) saves the folder and
`--use a,b` (or `--none`) the choice. In the permissions, the Extensions and Plugins tab says the page can build kits on
top of the base.

**Kits brought by another plugin** (`contributes.kits`): a plugin can bring kits for another plugin's image, without the
person picking a folder. `"kits": { "plugin": "<id of the page's plugin>", "folder": "kits" }` in `contributes` points
at the plugin's own folder that is `kits/` (or contains `kits/`), with kits in the same format. With the plugin
installed and enabled, its kits show up in `kits.list()` with `plugin: { id, name }` and already chosen (installing the
plugin was the confirmation), and the next `up()` builds each one with the plugin folder as the build context; the
person can remove one, and it does not come back on its own. A plugin with only `contributes.kits` is valid (`main` can
export `{}`). This is how the VVBuilder agent CLIs reach the worker: one per plugin.

**Documentation files** (`contributes.docFiles`): `"docFiles": { "folder": "manual/design" }` points at a plugin
folder with the files of a document design (style sheet, fonts, cover, frame, icons). With the plugin installed and
enabled, the `design` in any workspace's `vvpost.docs.json` cites these files as
`plugin:<plugin id>/<path inside the folder>`, without copying ([documentation.md](documentation.md)). Whatever leaves
the folder (through `..` or a link) stays out. A plugin with only `contributes.docFiles` is valid.

The same folder serves the rest of the document template, always read-only and as `plugin:<id>/<path>`: the base page
of `extends:` (relative paths inside it, like `./trechos/garantia.md`, stay in the plugin), the excerpt of
`{{> include}}`, the live block of `{{> widget}}` (from a `widgets/` folder), the ruleset in the `extends` of
`.vvpost/ruleset.yaml` (which only extends rulesets from the same plugin or built-in ones) and the document templates in
`templates/*.doc-template.vvpost.json`, listed under "From plugins" in the editor's template menu. This way a domain kit
brings its manual, blocks and rules to any workspace without copying.

**Document types** (`contributes.docTypes`, with `docFiles`): each type has `id`, `title`, `base` (the base page, a
`.md` in the `docFiles` folder), `guide` (the writing guide, optional) and `figures.min` (how many figures of each view
the page needs, optional), `rules` (the type's lint rules, a `.yaml` or `.json` in the same folder, optional) and
`output` (the output format, a `.json` in the same folder, optional):

```json
"docTypes": [{ "id": "manual-usuario", "title": "User manual", "base": "tipos/manual.md",
  "guide": "tipos/manual.guia.md", "rules": "tipos/manual.rules.yaml", "output": "tipos/manual.saida.json",
  "figures": { "min": { "explodida": 1 } } }]
```

The type's output is a `.json` in the `vvpost.docs.json` format with only the format fields: `subtitle`, `cover`,
`toc`, `numberHeadings`, `page`, `header`, `footer`, `theme` and `design` (the design paths relative to the `docFiles`
folder, like the manifest's; the rest, such as title, version and logo, belongs to the project and is left out with a
warning). When the project's document is a page of the type, the view, the paged page, the PDF and `export_docs` come
out in that format without copying anything into `vvpost.docs.json`; what `vvpost.docs.json` writes wins, field by
field (`page` also field by field inside it).

The type's rules are a ruleset in the `.vvpost/ruleset.yaml` format ([lint.md](lint.md)) where `$` is the page of the
type: `given: $.numbers[*].text` only looks at the numbers written by hand on pages with this type's `type:`, and
`$.sections[*]`, `$.citations[*]` and `$.header` work too. Each rule's name becomes `<plugin id>/<type id>/<rule>`, and
that's the name the team's ruleset uses to change its severity or turn it off (`kit/manual-usuario/numero-a-mao: off`).
The file only brings `rules` and `aliases`: `extends` and `overrides` are left out, with a warning. The rules are only
read when some page in the workspace uses the type.

A page with `type: manual-usuario` in its header extends the type's base as if it had
`extends: plugin:<plugin id>/tipos/manual.md`, without writing the path; the sections the base requires (`requires:` in
its header) and the type's figures go into the lint. An `extends:` written on the page wins. When two enabled plugins
bring the same id, the page writes `type: <plugin id>/manual-usuario`. The id can't be a VVPost type (`requirement`,
`adr`, `proposal`, `guide`...). `vvpost docs types` lists the types ([documentation.md](documentation.md)).

**Figure renderers** (`contributes.renderers`): `"renderers": [{ "id": "vista", "title": "Model view" }]` and
`renderers.vista.render(ctx)` in `main`. A designed document with `figuras: <plugin id>/vista` in its header calls the
renderer for every `{{> figura ...}}` with no ready image, with `ctx.params.attrs` (the directive's attributes) and
`ctx.params.fields` (the header fields), and the renderer returns `{ svg }` or `{ png }` (base64) and `inputs`, the
workspace files it read. No network (`ctx.http` is refused); the external program runs through `ctx.tools.run`, with the
workspace folder read-only. VVPost keeps the figure by the hash of the request and the plugin version and only calls
again when one of the `inputs` changes ([documentation.md](documentation.md)). 10 min limit per figure (`timeoutMs`). The
OpenSCAD tool brings `vista`: the model's line-art outline in one view (`lado`, `frente`, `topo`, `iso`...), with the
envelope dimensions.

**Agent CLI login** (`clis` in `kit.json`): a kit that installs an agent CLI says which ones, by the machine login id
(`"clis": { "claude-code": {...} }`, the same id as `containers.login.options`). With that, the whole setup runs from the
terminal, without the Install tab: `vvpost plugin install vvpost-vvbuilder vvpost-vvbuilder-claude-code
vvpost-vvbuilder-codex --login --yes` installs the list and turns on, for the next start, the login these CLIs already
have on this machine (their folder in the home), added to the ones already on; a CLI not signed in here stays out, with
a note to sign in to it once or create the account in Accounts and rules. Then `vvpost vvbuilder containers up` builds
the kits and starts. `vvpost <namespace> containers login` lists the CLIs the page offers (found in the home, on),
`--use a,b` (or `--none`) saves the choice and `--agents` turns on the one of the installed plugins' agent CLIs. Through
MCP, `install_plugins` does the same with the person's confirmation in an app dialog.

#### Local vault secrets, encrypted (`secrets`)

A page can declare `"secrets": { "seal": true }` to hand a local vault secret to a server without seeing the value, like
the VVBuilder's Accounts and rules tab does with the AI key of an account or a client. The server gives the public keys
of whoever will open it (the VVBuilder workers), VVPost encrypts the value for each one and the page only forwards the
envelopes.

| Call | What it does |
| --- | --- |
| `vvpost.secrets.list()` | `{ environmentId, environment, secrets: [{ name, configured }] }`: the secrets of the chosen environment (the variables marked as secret) and whether the local vault has a value, never the value |
| `vvpost.secrets.seal({ name, as, recipients })` | Asks the person to confirm in VVPost, showing the secret, the environment, the `as` name and the fingerprint of each recipient's key (the first 8 bytes of the SHA-256), and returns `{ environmentId, environment, name, as, sealed: { [id]: envelope } }`. Each envelope carries `{ [as]: value }` (`as` defaults to `name`; a variable with an optional scope, like `ANTHROPIC_API_KEY@cliente:acme`) encrypted for one recipient `{ id, publicKey, publicKeyPq? }` (1 to 50, raw keys in base64): X25519 with an ephemeral key + HKDF-SHA256 + AES-256-GCM (`v: 1`) and, with the recipient's ML-KEM-768, both together (`v: 2`, post-quantum), the same envelope the VVBuilder machines use. Cancelling rejects with `CANCELLED`; a second request while the first is on screen, with `SECRETS_BUSY` |
| `vvpost.relay.status()` | Only on the VVBuilder page (`vvpost-vvbuilder`): `{ status, tunnel, pairing: { code, expiresInS } \| null, unlockedForS, bell: { on, eventsOkAt } }`, the MCP relay mode, the chat's pending access request and the doorbell (on, and when the agent last answered the test), never the tunnel address (it carries the token) or the webhook. `context().relay` says whether the page has it |
| `vvpost.relay.approve(code)` / `deny(code)` | Answers the pending request with that code. Approving asks the person to confirm in VVPost, showing the code; a code that isn't the one waiting rejects with `RELAY_NO_REQUEST`, cancelling with `CANCELLED` |
| `vvpost.relay.open()` | Opens VVPost's MCP screen, where the tunnel and its address live |

Whoever holds a recipient's private key opens the envelope: that's why the confirmation shows each one, and the person
should only confirm recipients they recognize. In the permissions, the Extensions and Plugins tab shows that the page asks
for encrypted secrets.

#### The workspace's findings (`findings`)

A page can declare `"findings": ["history", "contract", "docs"]` (one or more) to read what is wrong in the open
workspace and turn it into work, as VVBuilder's Findings tab does. Read only, and only what belongs to this workspace:
History is app-wide, so a test counts only when its connector (or flow) exists here. Secrets come out redacted.

| Call | What it does |
| --- | --- |
| `vvpost.findings.list(kinds)` | `{ history, contract, docs }`, each a list of `{ id, kind, title, detail, severity, file?, state?, runId?, at?, flips? }` (at most 200). `history`: the tests whose last result failed (`state: "falhando"`) or that flipped between passing and failing 3 or more times in the last runs (`"instavel"`), with the run that serves as evidence in `runId`. `contract`: what the lint flags between code and the `.obk` (a route in the code missing from the catalog, a route without a scenario, a backend that changed). `docs`: the documentation lint findings. Only `error` and `warn` |
| `vvpost.findings.evidence(id, runId)` | `{ id, runId, markdown }`: the run report in markdown with the test on top, capped at 30,000 characters. Only with `history` |

`kinds` limits what is read, within what the manifest declares. In the permissions, the Extensions and Plugins tab shows
what each page reads.

```js
// ui/home.html: a <script> in the file itself
vvpost.onContext(async () => {
  const r = await vvpost.request({ url: '/api/jobs/page?page=0' })
  document.querySelector('#total').textContent = r.json().total
})
```

```js
// index.js: the page's vvpost.call('summary')
module.exports = {
  pages: {
    home: {
      async call(ctx) {
        if (ctx.method === 'summary') return (await ctx.http.send({ method: 'GET', url: '/api/state' })).json()
        throw new Error('unknown method: ' + ctx.method)
      }
    }
  }
}
```

### Commands in the CLI and tools in MCP

A plugin adds commands to the CLI (`vvpost <namespace> <command>`) and the same actions as tools of the VVPost MCP
server (`<namespace>_<command>`), so the person in a terminal and a connected agent can use them without opening the app:

```json
"contributes": {
  "commands": {
    "namespace": "vvbuilder",
    "connector": "vvbuilder",
    "items": [
      { "name": "jobs", "description": "Lists the runs.", "access": "read",
        "args": [{ "name": "status", "type": "string", "enum": ["running", "delivered"] }] },
      { "name": "approve", "description": "Approves the run.", "access": "destructive",
        "args": [{ "name": "id", "type": "integer", "required": true, "positional": true }] }
    ]
  }
}
```

- `namespace`: the first word after `vvpost` and the tool prefix (`-` becomes `_`). It can't be a VVPost command (`run`,
  `docs`, `plugin`...), and two enabled plugins with the same namespace get a conflict error.
- `connector`: the workspace connector `ctx.http.send` goes through, with the rules of [pages](#plugin-pages): relative
  URLs only, the connector's baseUrl and auth in the chosen environment, the credential kept in the host and the same
  limits. Without it, the command has no network through VVPost.
- `access`, per command: `read` (CLI and MCP, read only), `write` (CLI and MCP; left out of MCP with `--read-only` or
  `--no-write`), `destructive` (like `write`, with `destructiveHint`: the agent's client asks for confirmation first; in
  the CLI, VVPost asks, and `--yes` skips) and `person` (CLI only, never an MCP tool).
- `effect`, optional, for the hub's guardrails ([MCP](mcp.md#hub-guardrails)): `start` (opens work, like a run or a
  conversation: counts toward the hub's caps and stops under the person's "don't open" rule), `approve` (lets a
  delivery through: stops under "don't merge until I see it") and `reserved` (stays with the person, like a spending cap
  or releasing permissions: the hub never calls it). When the hub calls a command, `ctx.origin` is `"central"`, so the
  plugin can pass it on to its service, which applies its own caps.
  In a plugin with a `repo` and `explorer` page, the app's MCP (the status bar one and the relay mode one) reads the
  page's Git before a `start` command and again every 3 s while it runs: the same `explorer` call the Explorer makes, in
  the main process, which registers the repository and sends the commits (`sync`) with no page open and no window
  visible. The CLI and `vvpost mcp` don't do this read.
- `args`: `string`, `integer`, `number` or `boolean`, with `required`, `enum` and `positional` (in the CLI, without
  `--name`, in order). `--env`, `--workspace`, `--project`, `--json` and `--yes` belong to VVPost in every plugin command.

The plugin exports `commands[name].run(ctx)`, with `ctx.args` already checked by VVPost, `ctx.http`, `ctx.signal` and
`ctx.log`, and returns JSON. The CLI prints the answer's `text` (or the indented JSON; with `--json`, the whole JSON) and
exits with 0, 1 (the plugin threw), 2 (usage or configuration) or 3 (refused by policy). In MCP, the answer goes through
the Secret Sanitizer and personal data masking, like the other tools.

```js
module.exports = {
  commands: {
    jobs: {
      async run(ctx) {
        const r = await ctx.http.send({ method: 'GET', url: '/api/jobs' + (ctx.args.status ? '?status=' + ctx.args.status : '') })
        const jobs = r.json().items
        return { text: jobs.map((j) => `#${j.id} ${j.status}`).join('\n'), jobs }
      }
    }
  }
}
```

`vvpost vvbuilder` lists the plugin's commands and `vvpost vvbuilder jobs --help` shows the arguments. In the CLI, the
person runs in any environment (`--env`, protected ones included). Over MCP, the agent's guards apply: the server's
`--allow-env` and no protected environment. The install preview and `vvpost plugin info` show the namespace, the
commands, the tool prefix, which ones ask for confirmation and which are person only. `tools/list` reads the manifests
of the enabled plugins on every listing, without starting a process; enabling or disabling the plugin in the app changes
the tools on the next one. In `--tools`, the `plugins` profile brings all plugin tools.

When the same plugin has a [page with containers](#containers-on-the-machine-containers), the namespace gets
`vvpost <namespace> containers`, the Installation tab in the terminal, with the same state folder as the app (starting
it in the CLI and opening the app show the same installation):

| Operation | What it does |
|---|---|
| `status` | The runtime found, the Compose services and the address (`--json` for the object). |
| `up` | Pulls the images and starts the Compose from inside the plugin folder, showing the progress. |
| `stop` | Stops the containers; the data stays. |
| `down` | Removes the containers and the network; the volumes stay. Asks first (`--yes` skips). |
| `connect [--url <u>]` | Creates the page's connector in the workspace, pointing to this installation or to the given address. Leaves an existing connector alone. |

That is why `containers` can't be a plugin command name. In MCP only `status` comes in, as the read-only tool
`<namespace>_containers_status` (the runtime, the services with state, health and outdated image, the address and the
last operation, without the docker output): the agent checks the installation, but doesn't start, stop or remove containers.

### External tools in Docker (`contributes.tools`)

A plugin that needs an outside program, such as OpenSCAD to build a mesh from a `.scad` file or Blender to render a
figure, declares the tool and runs it from its own code with `ctx.tools.run`. The plugin process still cannot start
subprocesses. VVPost runs the tool in Docker on this machine:

```json
"contributes": {
  "tools": [{ "id": "openscad", "dockerfile": "tools/openscad/Dockerfile", "timeoutMs": 300000 }]
}
```

```js
// in a page or a command
const r = await ctx.tools.run('openscad', ['openscad', '-o', '/out/part.stl', 'models/part.scad'])
// { code, stdout, stderr, truncated, durationMs, files: [{ path, bytes, data (base64), text(), buffer() }] }
```

- **Image.** VVPost builds it on this machine from the `dockerfile`, which must be inside the plugin folder. The
  Dockerfile's folder is the build context. The tag carries a hash of that context (`vvpost-tool-<plugin>-<id>:<hash>`),
  so changing the Dockerfile or a file next to it builds a new image. The first build does not count toward the call's
  time.
- **Run.**
  - The tool runs with no network, a read-only image root, no capabilities, 4 GB of memory and 2 CPUs.
  - The open project's code folder is mounted read-only at `/work`, which is the working directory. In a page it is the
    same folder as the Explorer's Code group, so a `vvpost.file` path works inside the tool; in a command it is the
    command's workspace.
  - An empty folder is mounted at `/out`. What the command writes there comes back in `files`, up to 64 files and
    32 MB.
  - With `{ input: { 'part.scad': text } }`, the texts the plugin sends (up to 16 files and 4 MB, names without
    folders) are mounted read-only at `/in`. This lets a plugin render, for example, text the person has not saved yet.
- **Time.** The tool's `timeoutMs` applies: 2 minutes by default, 10 at most. The plugin call's own timer is paused while
  a tool runs.
- **Where it works.** In pages (`vvpost.call`) and commands (CLI and MCP), with a workspace open. The call fails with:
  - `NO_WORKSPACE` when no workspace is open;
  - `TOOL_UNAVAILABLE` for a tool the plugin does not declare;
  - `POLICY_DENIED` when the plugin declares no `tools`;
  - `TIMEOUT`, `TOOL_BUILD_FAILED` or `TOOL_FAILED` when the build or the run fails.
- **Permission.** The install preview says the plugin "runs the tool X in Docker on this machine". `VVPOST_DOCKER`
  swaps the program (podman, for example).

### Backend fact extractors

A plugin teaches VVPost to read a language, a framework or an in-house pattern with `contributes.extractors`. What it
finds becomes backend facts, which pages cite as `kind:name`, check in the lint, count in `vvpost docs coverage` and
merge with the backend contract (`contrato.obk`, [documentation](documentation.md#backend-contract)).

```json
"contributes": {
  "extractors": [
    {
      "id": "outbox",
      "title": "Table outbox",
      "kinds": ["outbox"],
      "files": "**/*.cs",
      "detect": { "files": ["*.csproj"] },
      "kindSchemas": { "outbox": { "title": "Outbox", "attributes": { "type": "object", "properties": { "table": { "type": "string" } } } } },
      "patterns": [
        { "kind": "outbox", "regex": "new OutboxMessage\\(\"(\\w+)\"\\)", "attributes": { "table": "OutboxMessages", "event": "$1" }, "links": [{ "rel": "message", "to": "message:$1" }] }
      ]
    }
  ]
}
```

- **Patterns** run inside VVPost with no process and no permission: one fact per match, in the same format as the
  project's `facts.patterns`, plus `attributes` and `links` with `$1` or `$<name>` for the groups.
- **Code**: without `patterns`, the plugin exports `extractors[id].extract(ctx)`. `ctx.files` holds the files that
  match `files` (`{ path, text }`, in batches; VVPost reads them, cached by file); it returns
  `{ objects: [{ kind, name, file, line, detail?, attributes?, links? }] }`. An object of another kind or from a file
  outside the batch is dropped. No network and no disk.
- `kindSchemas` brings a new kind (title and JSON Schema of the attributes), citable and checked like the contract's.
- Code extractors also get `ctx.config`: `kinds` when the read asks for on-demand kinds (`route-access`,
  `message-schema`), with the project's access markers in `access` and the message types in `messages`.
- `detect` says when the extractor fits.

**VVPost's core reads no code.** Routes and HTTP calls, tables and migrations, configuration and feature flags, queues
and messages, jobs and schedules, permissions and per-route access, cache and rate limits, integrations, metrics,
spans and log events, error codes, domain states and IaC resources (Terraform, CloudFormation, Kubernetes and Helm,
Prometheus alerts, Grafana dashboards, SLOs) all come from the official extractors, one per ecosystem:
`vvpost-extractor-dotnet`, `-node`, `-python`, `-java`, `-go`, `-ruby`, `-php`, `-iac` and `-contratos` (SQL, Prisma,
gRPC `.proto`, GraphQL schema, `.env.example` and the `.env` of each environment). The core only keeps the manifests' dependencies, the stored
database schema and the project's own `facts.patterns`. `vvpost plugin install --detect [folder] --yes` finds the
repository's stack and installs the ones missing; `vvpost docs coverage` (and the coverage in the MCP) suggests them
too. They live in `official/` of `victorverdoodt/vvpost-plugins`, generated from `packages/extractors` by
`node scripts/build-official-extractors.mjs <official folder>` (`--check` fails when they fell behind); each file
belongs to one ecosystem (`packages/extractors/src/ecosystems.ts`), so together they give the same facts as all the
sources.

### Documentation exporters

A plugin adds a format to **Send to…** and to `vvpost docs export` with
`contributes.exporters`:

```json
"contributes": {
  "exporters": [{ "id": "docusaurus", "title": "Docusaurus", "description": "docs/*.md e sidebars.js" }]
}
```

The `id` is the target's `provider` in `vvpost.publish.json` (lowercase letters, digits and hyphens; `html` and
`confluence-cloud` belong to VVPost). The code exports `exporters[id].export(ctx)`:

```js
/** @type {import('@vvpost/plugin-sdk').PluginModule} */
module.exports = {
  exporters: {
    docusaurus: {
      export(ctx) {
        const files = []
        const walk = (nodes) => nodes.forEach((n) => {
          if (n.page) files.push({ path: `docs/${n.key.replace(/[^a-z0-9]+/gi, '-')}.md`, page: n.key, text: `# ${n.title}\n\n${n.page.markdown}` })
          walk(n.children)
        })
        walk(ctx.bundle.nodes)
        return { files }
      }
    }
  }
}
```

| `ctx` field | What it is |
| --- | --- |
| `bundle` | The assembled documentation, with no secrets: `nodes` (the structure tree, each page with `blocks`, a neutral tree with headings, tables, code, callouts, diagrams and links between pages, and `markdown`), `assets` (images and diagrams, with the bytes in `base64`), `meta` (the template's title, version, color and logo), `api.endpoints` and `site` |
| `changelog` | The history of exports to this folder, with this one's entry at the top |
| `previous` | The previous export's `vvpost-site.json`, or `null` |
| `timeoutMs`, `signal`, `log(...)` | As in nodes (an export gets 3 minutes) |

`export` returns `{ files: [{ path, text | base64, page? }] }`. VVPost checks each path
(relative, inside the output folder, without `..` and not `vvpost-site.json`) and writes it; the plugin
process still has no disk write access. `page` ties the file to a page: in the app, a page that
changed is only rewritten after the person confirms, and the plan's diff shows the file's text. The
exporter has no `ctx.http`. The official [vvpost-plugin-mkdocs](../plugins/vvpost-plugin-mkdocs/index.js)
is a complete example.

### Documentation publishers

A publisher takes the documentation to a remote destination, using the person's account. The manifest says who
it talks to and how the credential comes in:

```json
"contributes": {
  "publishers": [
    {
      "id": "wiki",
      "title": "Wiki da empresa",
      "hosts": ["wiki.empresa.com"],
      "auth": { "type": "bearer", "label": "Token de integração", "help": "https://wiki.empresa.com/tokens" }
    }
  ]
}
```

| Field | What it is |
| --- | --- |
| `hosts` | The only hosts the publisher's `ctx.http` can reach (`api.x.com`, `*.x.com`, with the port if it isn't the default), HTTPS only; HTTP only for `127.0.0.1`, `localhost` and `[::1]`. The Extensions and Plugins tab shows the list before installing |
| `auth.type` | `bearer` (`Authorization: Bearer`), `basic` (the person pastes `user:token`) or `header` (the token in the `auth.header` header) |
| `auth.label`, `auth.help` | What the person pastes into **Send to…** and where to learn how to generate it (HTTPS) |

The code exports `publishers[id]` with `plan(ctx)` and `publish(ctx)`, and an optional `session(ctx)`:

```js
/** @type {import('@vvpost/plugin-sdk').PluginModule} */
module.exports = {
  publishers: {
    wiki: {
      async session(ctx) {
        const r = await ctx.http.send({ method: 'GET', url: 'https://wiki.empresa.com/api/me' })
        if (r.status !== 200) throw new Error(`HTTP ${r.status}`)
        return { account: r.json().name, destination: ctx.target.destination }
      },
      async plan(ctx) {
        // Só lê: compara ctx.bundle (as páginas) com o destino e ctx.bundle.published (o que já foi).
        return { destination: { label: ctx.target.destination }, items: [/* { key, kind, title, path, action } */] }
      },
      async publish(ctx) {
        // Cria o que é create; update, conflict e orphan só com a chave em ctx.approval.
        return { items: [/* { key, outcome, id, version, url } */] }
      }
    }
  }
}
```

| `ctx` field | What it is |
| --- | --- |
| `target` | The `vvpost.publish.json` target: `id`, `name`, `provider`, `destination` and `diagrams` |
| `http` | As in nodes, but only for the `hosts`, with the person's credential already applied (the plugin doesn't see it, and any `Authorization` or `Cookie` it sets is replaced). Redirects aren't followed |
| `bundle` | In `plan` and `publish`: the exporters' bundle, plus `published` (what the destination already has, by key) |
| `plan`, `approval` | In `publish`: the plan the person saw and what they confirmed (`update`, `conflicts`, `archive`) |
| `timeoutMs`, `signal`, `log(...)` | As in nodes (30 s for the session, 3 min for the plan, 10 min for publishing; up to 5,000 requests per call) |

If `session` throws, the credential doesn't work: on **Sign in**, it isn't even stored. VVPost checks
the plan and the result field by field; a page the plugin says it changed without confirmation becomes a
failure and doesn't go into `vvpost.publish.json` ([Plugin publishers](publish.md#plugin-publishers)).

### Process lifecycle

The process starts on the first call to any of the plugin's contributions, loads `main` once
and handles calls in parallel (independent nodes in a flow run together). After 60 s
without calls it stops. Module-level global state lives as long as the process does, so don't count
on it between runs. The process can only read the plugin folder: whatever it needs at runtime
(dependencies, data) goes inside it, and a `node_modules` with links pointing outside the folder won't
load. A `main` that throws while loading leaves the plugin showing the error in the
Extensions and Plugins tab and its nodes failing with `PLUGIN_UNAVAILABLE`.

### Publishing a plugin

**Start from the template:** `vvpost plugin new my-plugin --github <login>` creates a plugin with one sample node, no
dependencies (recipe `none`), tests for `node --test`, a README and a CI (`.github/workflows/ci.yml`) that builds it like
the index builds and loads it like the app loads (`vvpost plugin build` and `vvpost plugin index compat`). The id comes
from the folder (the `vvpost-` prefix is reserved); after the commit, `vvpost plugin submit . --key <file.key>` opens the
pull request in the index, and the index's CI accepts it as generated.

The CLI has the tools for plugin authors (`vvpost plugin`, no workspace needed):

```sh
vvpost plugin keygen --out acme.key          # once; keep the key out of the repository
vvpost plugin pack ./acme-greeter --key acme.key
# Pacote: acme-greeter-1.2.0.zip (3 arquivos, 2 KB)
# SHA-256: 5f0c...
# Assinatura: 1a2b:3c4d:...
# Entrada em plugins[].versions do vvpost-registry.json: { "version": "1.2.0", "url": ..., "sha256": ..., "publicKey": ... }
vvpost plugin verify acme-greeter-1.2.0.zip  # 0 if the signature is valid
```

`pack` signs (with `--key`), writes `vvpost-plugin.sig.json` into the folder and builds the `.zip` with every
file except `.git`. Distribute the `.zip` directly or publish the entry in a registry. `sign`
only signs the folder. Sign after the last change: any file that changes invalidates the
signature.

### Building from source (plugin catalog)

The plugin catalog pins each version to a commit in the author's repository: VVPost fetches that
commit and builds the plugin itself, and only installs it if the resulting package has the hash the
index announces. The build follows a recipe VVPost knows, never a command from the author:

| `build` | What VVPost does |
| --- | --- |
| `none` | Copies the repository files (or the plugin folder in a monorepo), without `.git`, `.github` and `node_modules` |
| `npm` | The same, plus `npm ci --omit=dev --ignore-scripts` with `package-lock.json`. Every production dependency must come from the npm registry with sha512 integrity; Git or linked dependencies are refused, and install scripts don't run |
| `bundle` | `entry` (TypeScript or JavaScript) and its production dependencies (as in `npm`) in a single `main` (CommonJS `.js` or `.cjs`). The package carries the repository files and the generated `main`, without `node_modules` |

Without `build`, `npm` applies when the repository has a `package-lock.json` with dependencies, and `none`
otherwise. Fetching the commit runs no hooks and refuses symbolic links and submodules. The result becomes
a canonical `.zip` (files in order, zeroed dates) with the commit's bytes, without the line-ending conversion of `core.autocrlf` or `.gitattributes`: on any machine, the same commit gives the same SHA-256. In a repository with nothing left to commit, `build` also builds from the commit rather than the folder.

The `bundle` bundler is esbuild in WebAssembly (`esbuild-wasm`), which is not in the installer: the first build
that needs it downloads the official package from the npm registry (about 4 MB; `VVPOST_BUILDKIT_REGISTRY` points
to a mirror) and only uses it if it matches the integrity pinned in VVPost's code. The copy lives in
`~/.vvpost/buildkit` (`VVPOST_BUILDKIT_DIR` changes it), shared by the app and the CLI. The bundle runs in its own
process with Node's permissions on: it reads only the plugin and the kit, writes only the output, with no
subprocesses or workers and, on Linux with user namespaces, no network. Imports are resolved by VVPost (relative
files, `./x.js` pointing to `x.ts`, `exports` and `main` of the packages, Node modules left out), with paths
relative to the plugin: the same commit gives the same `main` on any machine and folder. The bundler never runs the
plugin's code.

```sh
vvpost plugin build . --key acme.key   # builds the way VVPost does and signs the result
# Built: acme-greeter@1.2.0 in vvpost-build (npm recipe, 42 files)
# artifactSha256: 9e1f...
# Version for plugins/acme-greeter.json in the index: { "version": "1.2.0", "commit": "3f1c...", ... }
vvpost plugin check-entry plugins/acme-greeter.json --signatures signatures
# acme-greeter@1.2.0: matches (9e1f...)
```

`build` prints the version ready for the index entry (with the commit, if the repository has no
uncommitted changes). The author's signature lands in `vvpost-build/vvpost-plugin.sig.json`: since the
build is reproducible, it also holds for what the index and the people installing build. `check-entry`
is what the index CI runs on each PR: it fetches each version's commit, builds it and checks the hash, id,
version, permissions, contributions and signature (`signatures/<id>/<version>.sig.json`) against the
entry. The entry format is the
[`plugin-index-entry.json`](../packages/schemas/schemas/plugin-index-entry.json) schema.

In the terminal, the catalog uses the same sources and the same build as the tab:

```sh
vvpost plugin sources add https://github.com/acme/vvpost-plugins-acme --name Acme
vvpost plugin search greeter              # acme-greeter@1.2.0   [Acme] Greetings through the Acme API
vvpost plugin info acme-greeter           # versions, permissions, repository, signature
vvpost plugin install acme-greeter        # builds, checks and shows the preview (doesn't install)
vvpost plugin install acme-greeter --yes  # installs
vvpost plugin install acme-greeter acme-kafka --yes   # a list: the preview of all first; with one failing, none goes in
vvpost plugin install --file plugins.txt --yes        # the list in a file: one id (or id@version) per line, or JSON
vvpost plugin sources disable Community
```

With the same id in two sources, `install` asks for `--source <name>`. In a list, what is already installed at the
requested version stays, so the same command works as a setup script.

To send a version to the index in one command, `submit` builds from the commit, signs, and opens the pull
request on [vvpost-plugins](https://github.com/victorverdoodt/vvpost-plugins) with your `gh`, from a fork:

```sh
git push                                   # the index CI fetches the commit from your repository
vvpost plugin submit . --key acme.key      # Pull request opened: https://github.com/victorverdoodt/vvpost-plugins/pull/12
vvpost plugin submit . --key acme.key --index-dir ../vvpost-plugins   # only writes into your index checkout
vvpost plugin submit . --key acme.key --dry-run                       # only shows the files
```

The first time it writes the entry (`plugins/<id>.json`, with the name, `description` as the summary,
the `license` from `package.json` or `--license`, categories from what the plugin contributes, the
public key and the repository from the `origin` remote), `owners/<id>.json` with your GitHub login and
the signature. On the next versions it adds the version at the end of the entry. A published version, a
different key or a different repository are refused: those are manual pull requests, reviewed by the
maintainers. `--index <owner/repo>` points at a private index with the same layout.

### Testing the plugin

Install the folder through the Extensions and Plugins tab, create a flow with the node and run it. To change the code,
install it again (it replaces the version).

#### The development loop: `vvpost plugin dev`

While you (or an agent) write the plugin, keep `vvpost plugin dev <folder>` running. On every save in the folder (except
`node_modules`, `.git` and the signature), it runs a round:

1. rereads and validates the manifest; with the `bundle` recipe, builds `main` first;
2. starts `main` in a fresh process, the way the app does (isolated, only the plugin folder, only the declared
   network), and checks that it exports every node, adapter, exporter, publisher and extractor in the manifest, with the
   `console.*` output from loading;
3. calls `pages[id].call` with the methods the app calls on its own to draw (`explorer`, `status`, `chat.threads` and
   `docs`, the ones the page declares) and keeps what came back;
4. opens each page in a headless Chromium, in a `sandbox="allow-scripts"` iframe with the app's own bridge
   (`window.vvpost`) and the dark theme, waits for it to stop changing and keeps the visible text, the element count,
   the console, uncaught exceptions, every `window.vvpost` call and the screenshot (PNG).

```bash
vvpost plugin dev acme-panel                                # watches the folder and prints a summary per round
vvpost plugin dev acme-panel --json - --capture shots       # one JSON line per round, for the agent
vvpost plugin dev acme-panel --once --json -                # a single round: exits with 0 (all good) or 1
```

`vvpost.call` runs in the plugin process. `vvpost.request` and the `ctx.http` of `call` reach no server: the answers
come from `--responses <file.json>`, by method and path (`{ "GET /jobs": { "status": 200, "body": [...] } }`), and
anything missing fails with `DEV_NO_RESPONSE`. `vvpost.repo`, `vvpost.findings`, `vvpost.containers` and `vvpost.secrets` need the open
workspace and fail with `DEV_UNAVAILABLE`: check those parts in the app. A round fails (`ok: false`) on an invalid
manifest, a `main` that doesn't load or doesn't export what it declares, a drawing method that throws, and a page with
an uncaught exception, a console error or a call still unanswered after 10 s.

Pages open through `playwright-core`, looked up in the plugin folder and in the VVPost installation
(`npm i -D playwright-core` in the plugin folder if it is missing), with Playwright's Chromium or the machine's Chrome
or Edge; `--browser <executable>` (or `VVPOST_PLUGIN_DEV_BROWSER`) picks another one. Without a browser, the round goes
on without the pages and says why in `renderSkipped`. Screenshots go to `--capture` (default: a temporary folder), one
per page and round (`panel-3.png`). VVPost's tests show how to exercise a plugin without
the UI: [`test/plugins.test.ts`](../test/plugins.test.ts) uses `PluginManager` with a
temporary plugins folder.
