**English** · [Português](webhooks.pt-BR.md)

# Local webhook server

VVPost has a local HTTP server (Fastify, on `127.0.0.1:4480`) for debugging asynchronous
integrations end to end: an external system sends the webhook, VVPost shows the event as it
arrived, responds the way you configured and, if you want, triggers a flow or test scenarios. A
**Webhook** node in Flow Studio waits for these events, so a flow can create an order and wait for
the payment callback.

## Turning it on

| Where | How |
| --- | --- |
| App | **Webhooks** on the status bar, or the **Webhooks** panel (`Ctrl+0`). It starts on its own when a flow with a webhook node runs. With no workspace open the panel asks you to open one, since the hooks come from `.vvpost/webhooks.json`. |
| Terminal | `vvpost webhooks` (until `Ctrl+C`), or `vvpost run`, which starts the server only if a flow in the batch has a webhook node. |
| MCP | `node out/main/mcp.js --webhooks`: the AI reads the events, and flows with a webhook node wait for them. |

To receive from a service on the internet, **Expose to the internet** in the panel (or `vvpost webhooks
--tunnel`) opens a Microsoft Dev Tunnel to the server, without touching `allowHosts`; in flows,
`{{$webhookUrl}}` holds the public URL. Guide in [Dev Tunnels for webhooks](dev-tunnels.md).

The port comes from `port` in `.vvpost/webhooks.json`, from `VVPOST_WEBHOOK_PORT`, or from
`--port` (CLI) and `--webhook-port` (MCP). Events are kept in memory only (the last 200) and are
gone when the server stops.

With no configuration at all, the server accepts any method on any path and answers
`200 {"received":true,"id":N}`:

```bash
curl -X POST http://127.0.0.1:4480/pedidos/123 -H 'content-type: application/json' -d '{"status":"paid"}'
```

## Configuring hooks

`.vvpost/webhooks.json` (schema `https://vvpost.dev/schemas/v1/webhooks.json`) goes into Git like
the rest of the workspace. No secret value goes in it.

```json
{
  "$schema": "https://vvpost.dev/schemas/v1/webhooks.json",
  "environment": "dev",
  "allowHosts": ["*.ngrok-free.app"],
  "hooks": [
    {
      "id": "github",
      "path": "/github",
      "methods": ["POST"],
      "signature": { "header": "X-Hub-Signature-256", "secret": "{{GITHUB_WEBHOOK_SECRET}}", "prefix": "sha256=" },
      "trigger": { "connector": "repos", "scenarios": ["status"] }
    },
    {
      "id": "pagamentos",
      "path": "/pagamentos/*",
      "response": { "status": 202, "body": { "ok": true }, "delayMs": 200 },
      "trigger": { "flow": "flow.conciliar" }
    }
  ]
}
```

| Field | What it does |
| --- | --- |
| `path` | Exact path (a trailing slash doesn't matter) or ending in `/*`. When several match, the most specific one wins. |
| `methods` | Accepted methods; others get `405` with `Allow`. |
| `response` | Status, headers, body (JSON or text) and `delayMs` (up to 30 s) of the response. |
| `signature` | HMAC (`sha256`, `sha1` or `sha512`, in `hex` or `base64`, with an optional `prefix`) of the raw body. `secret` is always a `{{VAR}}` reference to an environment variable; the value stays in the vault. Invalid or missing signature: `401`; variable with no value: `500`. |
| `trigger` | `flow` runs a flow; `connector` runs the connector's scenarios (or only those in `scenarios`, by `"<endpoint>"` or `"<endpoint>/<scenario>"`). `environment` picks the environment; in a [protected environment](security-model.md#protected-environments) the trigger doesn't run. |
| `environment` (root) | Environment for signatures and triggers; without it, the workspace's first one. |
| `allowHosts` | Hosts accepted besides `localhost` and `127.0.0.1`, with `*` (for tunnels like ngrok or cloudflared). |
| `maxEvents`, `maxBodyKB` | Events kept (200) and maximum body size (1024 KB; above that, `413`). |

## Inspecting

The **Webhooks** panel lists events live, with a filter by hook and search. Each event shows the
body with the Response Viewer's viewers, the headers and query as they arrived, the signature, the
response given and the trigger, with a link to the run in History. From the context menu or the
inspector you can copy the event's URL or a cURL and **Resend** the event to the server
(handy after fixing the flow); the replay arrives with the `x-vvpost-replay-of` header.

In the terminal, `vvpost webhooks` prints one line per event and per trigger; `--json -` prints one
JSON object per line, without headers or body. Over MCP, `list_webhook_events` and
`get_webhook_event` return the same data, with credentials masked.

## Webhook node

In Flow Studio, **Webhook** waits for an event before moving on:

```json
{
  "id": "callback",
  "name": "Callback",
  "type": "webhook",
  "webhook": {
    "path": "/pagamentos/{{ $nodes.CriarPedido.data.id }}",
    "method": "POST",
    "until": { "target": "$nodes.Callback.data.body.status", "operator": "equals", "expected": "paid" },
    "timeoutMs": 120000
  }
}
```

`hook`, `path`, `method` and `until` filter the event (all optional); `timeoutMs` is how long to
wait (60 s). The node only counts events that arrive after the flow started, except in a flow
triggered by a hook, where the triggering event already counts. The output is in
`$nodes.<name>.data`: `id`, `receivedAt`, `method`, `path`, `query`, `headers` (lowercased), `body`
(JSON and forms already parsed, binary as base64) and `hook`. With no server, the node fails with
`WEBHOOK_UNAVAILABLE`; with no event in time, with `WEBHOOK_TIMEOUT`.

## Security

- **Local only.** The server listens on `127.0.0.1`. Requests with an `Origin` header (a page open
  in the browser) and a `Host` outside `localhost`, `127.0.0.1` and `allowHosts` (DNS rebinding)
  get `403` and show up in the panel as rejected.
- **Limited triggers.** A hook triggers without a human checking, so the unattended dispatch
  policy applies (60 requests per minute, 4 concurrent, timeout up to 60 s), with at most 2
  triggers at a time and 20 queued. A flow with unreviewed code, or a connector whose auth or
  destination was changed by the AI, doesn't trigger until it's reviewed (as with MCP).
- **Secrets.** The signing key is read from the vault only to verify and never goes into the event,
  the responses or the messages. Whatever goes to the AI and to the terminal passes through the
  Secret Sanitizer.
