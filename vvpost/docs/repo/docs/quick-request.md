**English** · [Português](quick-request.pt-BR.md)

# Quick Request, the response, history and headless auth

![Quick Request with a connector, inherited auth and a response](assets/screenshots/en/quick-request.png)

## How sending works

The renderer never touches the network: `window.vvpost.sendRequest()` goes over IPC to the main
process dispatcher, which uses a single undici `Agent` shared across the whole app. The pool keeps
keep-alive sockets per origin, so only the first request to a host pays for the TCP/TLS
handshake. The response comes back with the status, headers, body (decompressed, up to
10 MB kept) and timings (TTFB, download, total). Network errors come back as a value with a
code (`TIMEOUT`, `CONNECTION_REFUSED`, `DNS_FAILURE`...), and a request can be cancelled.

undici and Kysely live in separate main-process chunks, loaded only on first
use: the history opens after the first paint, and undici only on the first send.

## Building the request

Each request is a tab (`Ctrl+T` opens one, `Ctrl+W` closes it, `Ctrl+Shift+T` reopens the last closed one and
`Ctrl+N` opens a new request; `Ctrl+L` jumps to the URL). `Ctrl+Enter` sends and `Esc` cancels
the request in flight.

- **Params** edits the query as rows, kept in sync with the URL both ways, and lists the path parameters.
  Each row shows where it comes from (the endpoint, overridden or defined here) and can be disabled without
  being deleted; endpoint parameters you removed show up with **Restore**.
- **Sent**, next to the response, shows what went over the wire: the final URL and the inherited
  and auth headers, with credentials masked. On short windows (150% zoom) the editor collapses on its own after
  sending, and that choice is remembered. On those windows the context strip (connector,
  environment, endpoint and preparation) also becomes a single line, without the labels above the fields (each
  one's name moves to its tooltip).
- Three levels of tabs, each with its own look: open requests are file tabs, with the
  bar at the top; the content you edit (Params, Headers, Body, Auth) uses underlined tabs; the
  response (body, cookies, headers, timeline) uses segmented buttons.
- The request menu (right-click the tab or the URL, or the Command Palette with `Ctrl+K`) can
  duplicate into a new tab (`Ctrl+D`), copy the URL, copy as cURL (`Ctrl+Shift+C`), fetch,
  Python or HTTPie, paste a cURL as a request, generate a test scenario from the request
  ([tests.md](tests.md)) and open the connector in the Catalog.

### Body

The **Body** tab has five modes:

- **Text/JSON**: the body as text, with JSON validation and formatting. Without a `Content-Type`,
  VVPost sends `application/json` when the text is JSON and `text/plain` otherwise.
- **x-www-form-urlencoded**: fields as rows, which can be disabled without being deleted.
- **form-data**: `multipart/form-data` with text and file fields (each row's type), plus
  each part's `Content-Type` if needed. VVPost generates the boundary; a `multipart/form-data`
  `Content-Type` typed into the headers without a boundary would break the body, so the Postman
  importer drops that header.
- **Binary**: a whole file as the body, with the `Content-Type` taken from the extension or typed in.
- **GraphQL**: the query and variables, sent as `{ "query", "variables", "operationName" }`
  in JSON ([below](#graphql)).

Files are picked through the system dialog and travel as a path: the main process reads the
bytes when sending (up to 100 MB per file), and the renderer never loads the file. On a
connector endpoint the same body lives in `payload` (instead of `body`), with paths relative to the project
folder, and scenarios override it with `overrides.payload`:

```json
{
  "id": "enviar-foto",
  "name": "Enviar foto",
  "method": "POST",
  "path": "/usuarios/{id}/foto",
  "payload": {
    "mode": "multipart",
    "fields": [
      { "name": "descricao", "value": "{{DESCRICAO}}" },
      { "name": "foto", "file": "fixtures/foto.png" }
    ]
  }
}
```

Text and paths accept `{{VAR}}`. Whatever fires without a person (the AI over MCP, a webhook
hook) can only send files from inside the project. The history keeps the fields and file paths,
without the bytes; copying as cURL becomes `-F`, `--data-urlencode` or `--data-binary @file`
(and pasting a cURL with those options picks the right mode).

### Form from the schema

When the chosen endpoint has a `bodySchema` (the [OpenAPI](import-export.md) import writes one for
each operation, and on a hand-written endpoint you define the fields in the
[Catalog](catalog.md#body-fields-without-openapi), through the AI or with `vvpost schema`), **Text/JSON** mode opens as
a form: each property becomes a field with a control for its type, and **Raw JSON**, in the corner of the
body bar, switches back to text. Both edit the same body; the choice is kept per tab.

![Request body edited through the form generated from the endpoint's schema](assets/screenshots/en/formulario.png)

- **enum** and **boolean** become a picker with the schema's values; **integer** and **number** accept
  a number or `{{VAR}}`; `format: date` uses the date picker; `default`, `examples` and the format
  show up as a hint in the field.
- Required fields have a `*`; the `description` shows under the field, and the type next to the name
  (`integer ≥ 1`, `string · email`, `string[]`).
- Nested objects open as a group; a missing optional object shows as **+ name** and is removed from the body with
  the trash icon. Lists have **+ item** and per-item removal. `oneOf`/`anyOf` get a branch picker,
  chosen from what's already in the body. `$ref` and `allOf` are resolved.
- An empty optional field is left out of the body. Keys the schema doesn't describe stay in the body and are
  listed in the form; edit those in JSON raw.
- A body that isn't valid JSON (for example, an unquoted `{{VAR}}` where a number goes) shows a
  warning and a shortcut to JSON raw.

The same form shows up in the body of the [Flow Studio](flows.md#request-node) request node.

### GraphQL

In the Body tab's **GraphQL** mode (with `POST`), the query sits in an editor with highlighting, the
variables in a JSON field and, when the document has more than one named operation, **Operation** picks
which one to run. The tab's body is always the JSON built from them, so copying as cURL, generating a test
scenario and saving to the endpoint carry the query along; an endpoint whose `body` is
`{ "query": ... }` opens straight into this mode.

**Fetch schema**, in the **Schema** panel, sends the introspection query to the tab's URL through the
same path as a regular send (connector auth and headers, environment, proxy). With the schema:

- **autocomplete** (`Ctrl+Space`, or when you type `{` and `(`) suggests the fields of the type the
  cursor is in, the field's arguments inside `( )` and the types after `on`, with the type in
  SDL form (`[User!]!`) and its description; an object field opens the `{ }` selection right away;
- the **explorer** lists the roots (`Query`, `Mutation`, `Subscription`) and the other types, with search
  by type or field. Clicking a field inserts it at the cursor (with its required arguments), and clicking
  its type opens that type.

The schema is kept per connector and URL while the app is open; **Refresh** fetches it
again. A server with introspection turned off answers with its own error, which shows up in the panel.
`Ctrl+Enter` inside the query sends it.

### WebSocket, SSE and Socket.IO

The **Protocol** picker in the run bar also opens persistent connections: **WebSocket**,
**SSE** (Server-Sent Events) and **Socket.IO**. The tab then **Connect**s instead of sending
(`Ctrl+Enter` connects and disconnects), and the response becomes the **message view**: the connection
state, received and sent messages with time, event name and size, filtering by text and
by direction, and each message opens with formatted JSON. The list keeps the newest 2,000.

The connection inherits everything from context, just like a request: with a connector, the URL is a path relative to
`baseUrl` + `basePath` (an `https://` `baseUrl` becomes `wss://` for WebSocket), the connector's
and the tab's headers and the auth go into the handshake, and mTLS, the proxy and extra CAs
apply. Challenge-based auth (Digest, NTLM) can't open a persistent connection: send the auth header in the tab. An absolute
URL on another origin doesn't carry the connector's credentials.

- **WebSocket**: the box at the bottom sends text or JSON; `{{VAR}}` is resolved from the connection's
  environment. **Subprotocols**, in the Headers tab, go in `Sec-WebSocket-Protocol`. Binary frames
  show up in base64.
- **SSE**: receive only. `GET` by default; with `POST` (APIs that respond with a stream), the Body tab applies.
  The response must be `text/event-stream`; the end of the stream closes the connection, with no automatic
  reconnect.
- **Socket.IO** (3.x and 4.x servers, Engine.IO v4 over WebSocket): the URL path is the
  namespace (`/admin`), on the default `/socket.io/` path; a URL that already contains `/socket.io` uses that
  path and the `/` namespace. The connection only shows **Connected** once the namespace accepts it; a refusal
  shows up with the server's message. Send with the **Event** name and the argument as JSON (text
  that isn't JSON goes as a string). Server pings are answered automatically. Binary attachments aren't
  supported.

What shows on screen goes through the Secret Sanitizer, like the history: a token the server
returns in a message, or a `{{SECRET}}` you sent, shows up as `[REDACTED_SECRET]`. Connections
don't go into the history, and closing the tab or switching workspaces closes the connection.

### Network: proxy, certificates and cookies

Under **Settings > Network and cookies**, which apply to Quick Request, scenarios, flows and the
app's MCP, and are stored in `userData`, outside the project:

- **Proxy**: the system's (the default; includes PAC and WPAD), from the `HTTPS_PROXY`, `HTTP_PROXY`,
  `ALL_PROXY` and `NO_PROXY` variables, manual (HTTP, HTTPS or SOCKS5, with a no-proxy host list that
  accepts suffixes, `host:port` and CIDR ranges) or off. Loopback addresses never go
  through the proxy. The proxy password goes into the system keychain (DPAPI, Keychain or libsecret); without
  one, it lasts only until the app closes.
- **Certificates**: turn off TLS verification (accepts self-signed, expired or
  wrong-host certificates, on every request) and extra PEM CAs, added to the system's and to the connector's
  `tls.ca`. To skip verification only for one API or request (a staging server with its own
  certificate), use `tls.insecure` on the connector, `insecureTls` on the endpoint or the
  **Server certificate** box in the tab's Inspector
  ([packages/schemas](../packages/schemas/README.md#ignoring-server-certificate-errors)); the response
  shows **TLS not verified**.
- **Key exchange**: every https response states its connection (protocol, key-exchange group and
  cipher, in the Timeline). With the post-quantum hybrid group (X25519MLKEM768), the top of the
  response shows **PQ**; with a classical group (X25519, P-256), only the TLS version, because traffic
  recorded today can be decrypted by a quantum computer later. **Require post-quantum TLS** makes the
  handshake complete only with X25519MLKEM768 over TLS 1.3 (a classical-only server becomes
  `TLS_FAILURE` with the reason) and refuses http without TLS outside this computer (`POLICY_DENIED`).
  In the CLI it's `--require-pq-tls`, anywhere the `VVPOST_REQUIRE_PQ_TLS=1` variable, and the
  organization can require it through the Control Plane policy (`network.requirePostQuantumTls`); who
  requires it shows in the message and the box stays checked.
- **Behind a corporate proxy**: the system's CAs (the Windows store, the macOS Keychain or the Linux
  one) are always trusted, so the CA of a proxy that inspects HTTPS already works without exporting
  anything. The app's own downloads (plugin catalog and packages, database drivers, a spec imported
  by URL) go through Chromium's network, like the browser: system proxy, PAC, integrated auth (NTLM or
  Kerberos) and system certificates. When a download fails, the message says why (certificate, DNS,
  proxy, timeout). The CLI and the MCP outside the app use `HTTPS_PROXY`/`HTTP_PROXY`/`NO_PROXY` and
  read the system CAs with `NODE_USE_SYSTEM_CA=1`. A proxy that only accepts NTLM or Kerberos doesn't
  authenticate requests yet (Basic only): use a local proxy that authenticates (Px, CNTLM) in manual mode.
- **Cookies**: the cookie jar stores the `Set-Cookie`s it receives (redirects included) by
  domain and path, honors `Secure`, `Max-Age` and `Expires`, and sends them again on later requests
  to the same domain. A `Cookie` typed in the tab wins over a jar cookie with the same name. The list shows
  the stored cookies so you can filter, edit a value, delete one, delete all and add one by hand. The
  cookies live in `userData/cookies.json` (session cookies don't outlive one run of the app), and
  MCP doesn't use the jar: the user's session never goes to the AI.

A redirect to another origin doesn't carry `Authorization`, `Cookie`, `Proxy-Authorization`
or headers with credential names; a 303 (and a 301/302 after a POST) becomes a GET with no body.

## The response

The response has the **Response**, **Cookies** (read from `Set-Cookie`), headers and **Timeline** (download and total) tabs, and these view modes:

| Mode | What it shows |
| --- | --- |
| Pretty | Formatted and highlighted. The language comes from the content type and the text (Auto) or is picked by hand: JSON, XML, HTML, JavaScript, YAML, Markdown or Text. |
| Raw | The text as it arrived. |
| Preview | HTML and Markdown in a sandboxed iframe, without scripts or network access; images, audio, video and PDF from the bytes. |
| Visualize | A visualization template, compatible with `pm.visualizer` from imported collections (a Handlebars subset, with `vv.response` and `pm.response`), in a sandboxed iframe with no access to the app and no network. |
| Hex and Base64 | The response bytes. |

The response bar has search, filtering (JSONPath for JSON and XPath for XML and HTML), line wrap, copy and **Save to file…**, which writes the original file. The
response menu can also diff against the previous response in the same tab.

Right-clicking (or clicking) a JSON value, in the response or in the request body,
opens the value menu: copy the value (`Ctrl+C`) or its path (`Ctrl+Alt+C`), use it as an environment
variable (`Ctrl+Shift+V`; sensitive names go to the local vault, not to the file), insert it into the
next request (`Ctrl+Shift+I`, which opens a new tab with the value in the body), filter by the path and
expand or collapse everything.

## History

![History showing a scenario run, the request and the response](assets/screenshots/en/historico.png)

Every run (Quick Request, scenario batch, flow and `vvpost run --history`) goes into the
history in `<userData>/vvpost.db`, SQLite in WAL mode, with the request as built and as it went
over the wire, the response, timings, auth, assertions and logs. The
**History** module (`Ctrl+9`) lists runs with filters by source, result and text, and each one
opens with the template, the request sent, the response, the assertions and the flow nodes.

- **Reopen in Quick Request** brings the template into a new tab, with its connector and environment.
- **Replay** redoes the request from the template, resolving `{{VAR}}`, inheritance and auth again
  against the current state of the files and the vault; the new run points to the original. It's refused
  when the level didn't keep what's needed or when the template has a masked value: in that case, reopen and
  fill it in.
- The module's settings screen picks the level per source (`off`, `metadata`, `headers` or
  `full`; default `full`) and the limits: runs kept (1000), maximum age (30 days) and body size
  per request (256 KB), plus total size (200 MB). Once a limit is passed, the oldest
  runs are dropped.
- Runs on an organization's Execution Runner (**Run on runner**, with the Enterprise module)
  come in when they finish, at the scenario level, with the **Remote** badge, the Control Plane and the run
  number. The **Remote** filter shows only those. Scenarios are kept with their status, error and assertions;
  the requests ran on the runner, so none of them can be replayed from here. A runner that disappeared shows up as
  a `RUNNER_LOST` error.
- Runs a plugin brings in (VVBuilder, with the scenarios from each job's gates) come in with the plugin's badge
  and filter, next to **Agent**, at the metadata level. The inspector says where they came from ("Run by
  VVBuilder, job #12") and leads to the conversation in the balloon chat. Like remote runs, none of them replays
  from here ([plugins](plugins.md#in-history-and-in-each-endpoints-history-history)).
- In the Catalog, each endpoint's **History** tab lists the History runs that went through it, with the result of its
  own tests only, and the plugin runs that touched it, with each one's state.
- Credentials are never stored in the clear, at any level: in the template they become `__REQUIRED_SECRET__`, and the rest
  goes through the Secret Sanitizer. The database uses the `node:sqlite` built into Electron, so there's no
  native module to rebuild.

The Quick Request inspector (`Ctrl+B` collapses it) also shows recent requests.

## Pre and post scripts

The **Scripts** tab has two JavaScript editors: **Before sending** (pre-request) and **After the response** (post-response). Under the hood, a request with scripts becomes a Flow Studio flow,
script → request → script, which runs on the same engine and in the `vvpost-plugin-javascript` runtime
(the plugin must be enabled). **View as flow** opens that flow as a draft on the canvas, so you can see
the order or keep building from it.

```js
// Antes do envio: altera o que vai para a rede.
vv.request.headers['X-Tenant'] = vv.variables.get('TENANT')
vv.request.query.pagina = 2

// Depois da resposta: testes e variáveis para as próximas requisições.
vv.test('status 200', => vv.expect(vv.response.status).to.equal(200))
vv.test('tem id', => expect(vv.response.json()).toHaveProperty('id'))
vv.variables.set('usuarioId', vv.response.json().id)
```

| API | What it does |
| --- | --- |
| `vv.request` | `method`, `url`, `headers` and `query` (objects keyed by name) and `body` (text). In pre, whatever the script changes is what goes over the wire. |
| `vv.response` | Post only: `status` (and `code`), `headers`, `body` (already-parsed JSON, or text), `responseTime`, `json()` and `text()`. A 4xx/5xx also reaches post. |
| `vv.variables` | `get`, `has`, `set`, `unset` and `toObject`. Reads the environment and whatever earlier scripts set; `set` works as `{{name}}` in later requests on the same environment until the app closes (in scenarios and flows, within the run). `vv.environment` is the same object. |
| `vv.test(name, fn)` | Declares a test; an exception inside `fn` fails it. |
| `vv.expect(value)` | Chai-style assertions (`to.equal`, `to.eql`, `to.include`, `to.have.property`, `to.be.above`, `to.be.a('string')`, `to.have.status`, `not`...) and Jest-style ones (`toBe`, `toEqual`, `toContain`, `toMatch`, `toHaveProperty`, `toHaveLength`, `toBeGreaterThan`...). |
| `console.log`, `http.send`, `signal` | As in the JavaScript node ([plugins.md](plugins.md#vvpost-plugin-javascript)). |

Scripts can also live on the connector (`config.scripts`, inherited through the `extends` chain like
headers) and on the endpoint (`scripts`), editable in the Catalog. They all run, in this order: from the root
connector down to the connector, then the endpoint's and then the tab's (in both pre and post). The Scripts tab shows how many
are inherited.

- The response gets a **Tests** tab with the tests that passed and failed, each script's console
  and the variables it set. A failed test doesn't change the request's status.
- A pre script that throws stops the request before it reaches the network, with `SCRIPT_ERROR` and the script line.
  A post script that throws shows up in the Tests tab.
- Secrets reach the script as `{{NAME}}`: the script can put them in the request, which the main
  process resolves when sending, but it never reads the value. Logs, tests and variables go through the Secret
  Sanitizer like the rest of the response.
- In scenarios, each `vv.test` becomes a `test: <name>` assertion in the result; in Flow Studio, a
  request node for an endpoint with scripts runs them (not with `scripts: false` on the node), and a
  failed test fails the node with `ASSERTION_FAILED`. Same in the CLI and MCP.
- The history keeps the tab's scripts at the **full** level (with vault values masked);
  **Replay** runs the scripts again.

The plugin's `node:vm` isn't a security boundary: run scripts you trust, as you would
in a terminal.

## Request and flow: the same document

A Quick Request request is a Flow Studio flow seen in a simplified form. The
**Simple | Canvas** toggle, at the end of the context strip (and in the Flow Studio header), switches the view of the
same document, in the same spot on the tab bar; unsaved changes come along.

![The PIX charge flow sent from the Simple view, with the Customer step running first, then opened on the Canvas](assets/gifs/en/requisicao-canvas.gif)

- **`Ctrl+S`** saves the tab as a `flows/*.flow.obk`. The first time it asks for a name; after that
  it rewrites the same file, and the tab shows the unsaved-change dot while it differs from
  it. The tab takes the flow's name.
- **A flow that ends in a request node** opens in the Simple view (the explorer already opens it that way).
  The tab edits that last node; the nodes before it run in the background before each send, like the
  [preparation](#preparation-flow), and the context shows **Before: Login → ...**. The request reads
  their output with `{{ $nodes.Login.data.token }}`. When you save, the graph before it stays as it was.
- **A preparation picked** in the context becomes part of the flow on save, like the nodes before it.
- **A flow that inherits** ([flow inheritance](flows.md#flow-inheritance)) opens with its base as the
  connector: the URL is relative to it, and the base's login, headers and mTLS apply when sending. Saving
  keeps the `extends`, the scenarios, the examples and the body schema. A base flow opens on the canvas.
- The tab's connector, endpoint and pre and post scripts go onto the node (`requestScripts`, which run
  after the connector's and the endpoint's, in the same order as Quick Request). A 4xx/5xx response comes through
  as a response (`ignoreHttpErrors`), as in Quick Request.
- A flow stays on the canvas (with Simple shown as disabled) when it ends in more than one node or in a node that
  isn't a request, has a disconnected node, or whose last node uses polling, `fromScript`,
  `"scripts": false`, `pathParams` or a `null` header. Realtime connections and plugin protocols
  don't become flows.
- Saving refuses a credential header with a typed value (`Authorization: Bearer abc...`) and
  any vault value: use a `{{NAME}}` from the environment marked as secret, or a
  `{{ $nodes... }}` from an earlier node.

## Connectors in Quick Request (Headless Auth Binding)

In the top bar, **Open workspace** picks the folder (the same one as the Git Workspace panel) holding the connectors
(`*.connector.obk` in any subfolder) and `environments/*.env.obk`, with secrets in the
[local vault](security-model.md#local-vault). With a **Connector** picked, the URL becomes a path relative to the inherited
`baseUrl` + `basePath`, and before sending, the main process applies everything that comes from the
`extends` chain: headers, client certificate (mTLS) and authentication. The **Environment**
resolves the `{{VAR}}`s of the connector and of the request itself; secrets come from the local file.
The **Endpoint** picker fills in the method, path, headers and body from the connector.

The **Secrets without a value** warning lists only the secrets this request uses: those in the connector chain
(`baseUrl`, headers, mTLS and names mentioned in scripts), those in the inherited auth, including the login
request, and those the tab uses in the URL, enabled headers, body and scripts. An environment secret that
only another connector uses (a neighboring gateway under the same root, for example) is left out of the warning. Clicking it opens
Secrets on the request's environment, at the first missing secret.

The configuration error from a send that hit a secret with no value in the local vault (or a variable
the environment doesn't define) also leads to Secrets: the message is a link, and the **Open in vault** button
opens the request's environment right at that variable. The same goes for a scenario's detail in Tests and for
the failed node in Flow Studio.

Every configuration error leads to the screen where it's fixed, through the button on the error: a
connector without `baseUrl` opens the connector in the Catalog, a missing plugin opens Extensions, a
database that doesn't allow writes opens Secrets › Environment settings at the `database.allowWrite` field,
and what the organization policy blocked opens Settings.

A public endpoint (`"requiresAuth": false`, the [access gate](tests.md#access-gate-requiresauth))
goes out without credentials, as in `vvpost run` and MCP: without the connector's auth and without inherited
credential headers (`Authorization`, `Cookie`, `X-Api-Key`...). Other inherited headers are sent, and so is a
credential header typed in the tab. The Inspector and the Auth tab warn about it, and **Send auth anyway** in the Inspector sends the connector's auth on that tab (for an API where auth is optional). The
history marks the send as credential-free, and **Replay** repeats it the same way.

### Preparation flow

When the workspace has flows (`flows/*.flow.obk`), the context gains the
**Preparation** picker: the chosen flow runs in the background before each send from the tab, without opening the
canvas, through the same dispatcher and token cache. The request reads the nodes' output
the way a node in that flow would: `Authorization: Bearer {{ $nodes.Login.data.token }}` in a header,
`?tenant={{ $nodes.Login.data.tenant }}` in the URL or the body. It's useful for logins that don't fit the connector's
`config.auth`, for creating test data before the call, or for chaining a token from
another API.

- The response shows **Preparation** with the flow, its nodes and the time taken; the Timeline gets that step.
- A node that fails stops the request before it reaches the network, with `PREPARE_FAILED`, the node in the error and
  **Open flow in Flow Studio**. A `{{ $nodes... }}` that isn't in the output is a `CONFIG_ERROR`.
- The history keeps the request as typed plus the flow, never the values the flow returned:
  **Replay** runs the preparation again. The flow's requests don't become separate runs.

Authentication lives in `config.auth` (format in [`packages/schemas`](../packages/schemas/README.md#authentication-and-mtls)):

| `type` | What the main process does |
| --- | --- |
| `bearer`, `apiKey`, `basic` | Builds the header (or query) from the environment's values. |
| `oauth2` | Requests the token (client credentials or password) from `tokenUrl`, as a form or, with `tokenRequestFormat: "json"`, as JSON; keeps it in memory until it expires and uses the `refresh_token` when there is one. With `authorization_code`, it opens `authUrl` in the system browser (with PKCE S256, unless `pkce: false`), receives the code on a loopback address (`redirectUri`, default `http://127.0.0.1:<free port>/callback`) and exchanges it for the token. `inject` picks where the `access_token` goes: by default `Authorization: {{$tokenType}} {{$token}}`; `"value": "{{$token}}"` drops the `Bearer` prefix, `name` changes the header and `"in": "query"` sends it as a query parameter. |
| `digest`, `ntlm` | Send the request, receive the 401 with the challenge and retry once with the response. NTLM (v2) does both steps on the same connection, one request at a time for the same user. |
| `awsSigV4`, `oauth1` | Sign the final request (method, URL, headers and body; with form-data, the exact bytes that go over the wire). |
| `login` | Calls the API's login endpoint (JSON, form or text, with `{{$totp:VAR}}` for MFA), pulls the token from `body.<path>` or `headers.<name>` and injects it wherever the connector says. |

Browser login only opens when there's a person on the other end: in the app, and in `vvpost` running in a
terminal (outside CI), which shows the URL and tries to open the browser. Over MCP and from hooks, an
`authorization_code` auth with no token in memory fails with `AUTH_FAILED`.

Tokens never go to disk or to the renderer. Concurrent requests share a single
token flow, and a cached token refused with a 401 is discarded and the request is retried
once. An auth header typed by hand wins over inheritance. Inherited credentials only go to the
`baseUrl` origin: an absolute URL on another host is refused with `CONFIG_ERROR`. The history
keeps the request as typed (relative path and `{{VAR}}`) with the connector and environment,
so it can be repeated, and never the token. **Refresh token** discards the token in memory.
