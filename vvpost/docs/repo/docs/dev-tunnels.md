**English** · [Português](dev-tunnels.pt-BR.md)

# Dev Tunnels for webhooks

The [local webhook server](webhooks.md) listens on `127.0.0.1:4480`, which a payment provider,
GitHub or a partner sandbox on the internet cannot reach. VVPost opens a **Microsoft Dev Tunnel**
for it, the same public URL Visual Studio uses to debug webhooks, so a flow can create an order in
a real sandbox, send its own callback URL and wait for the event in a webhook node. Nothing in
`.vvpost/webhooks.json` changes: the tunnel host is accepted only while the tunnel is open.

```text
provider ──HTTPS──▶ https://<id>-4480.<region>.devtunnels.ms ──relay──▶ devtunnel (your machine) ──▶ 127.0.0.1:4480
```

## Open a tunnel

| Where | How |
| --- | --- |
| App | **Expose to the internet** in the **Webhooks** panel toolbar. It starts the webhook server if needed and shows the public URL (click to copy). The inspector has the tunnel state, the login code and the **URL fixa** option. |
| Terminal | `vvpost webhooks --tunnel` (temporary) or `vvpost webhooks --tunnel-id auto` (the workspace's persistent tunnel, the same one the app uses). `--tunnel-id <id>` uses a tunnel of your choice. |

The first time, VVPost needs the `devtunnel` CLI and a login. Both are one-time steps.

### The `devtunnel` CLI

VVPost runs Microsoft's official CLI as a child process, directly, without a shell, `cmd` or
PowerShell, so it works on corporate Windows machines where PowerShell scripts are blocked. It
looks for the executable in this order:

1. `VVPOST_DEVTUNNEL` (full path to the executable);
2. the copy VVPost downloaded, in `<userData>/bin` (shared by the app and the CLI);
3. the `PATH`, and on Windows the winget links folder (`%LOCALAPPDATA%\Microsoft\WinGet\Links`).

Without it, the app offers **Download devtunnel**: it downloads the official build from
`https://aka.ms/TunnelsCliDownload/<platform>` over HTTPS, through the system proxy, checks that
the file is an executable for the platform, and saves it in `<userData>/bin`. No installer and no
admin rights. You can also install it yourself:

| System | Command |
| --- | --- |
| Windows | `winget install Microsoft.devtunnel`, or download `https://aka.ms/TunnelsCliDownload/win-x64` as `devtunnel.exe` |
| macOS | `brew install --cask devtunnel` |
| Linux | `curl -sL https://aka.ms/DevTunnelCliInstall \| bash` |

On Windows only `devtunnel.exe` is used: a `.cmd` or `.bat` wrapper would need a shell.

### Login

Dev Tunnels requires a Microsoft (Entra ID or personal) or GitHub account to **host** a tunnel.
VVPost uses the device code login (`devtunnel user login -d`, or `-g -d` for GitHub): the app shows
the page and the code, you sign in in any browser, and the tunnel opens by itself afterwards. Device
code login does not depend on a browser launched by the process or on a redirect to `localhost`,
which corporate machines often block. The CLI keeps the token in the system key chain; VVPost never
sees it.

In the terminal, `vvpost webhooks --tunnel` runs the same login when there is a TTY. In a pipe or in
CI it fails with exit code `2` and the command to run once (`devtunnel user login -d`).

## Temporary or persistent

| | Temporary (default) | Persistent (**URL fixa**, `--tunnel-id`) |
| --- | --- | --- |
| URL | New on every open | Always the same for the workspace |
| Lifetime | Deleted when the tunnel closes | Kept by Dev Tunnels (deleted after 30 days without use) |
| Good for | A quick test, a one-off callback | A webhook registered once in the provider's dashboard |
| CLI | `devtunnel host -p <port> --allow-anonymous` | `devtunnel create <id> --allow-anonymous`, `devtunnel port create <id> -p <port>` (once), then `devtunnel host <id>` |

The persistent tunnel id is created per workspace (`vvpost-` plus 12 random hex characters) and
stored in `<userData>/tunnels.json`, never in the workspace: the tunnel belongs to the account on
this machine, and with anonymous access the id is what grants access to the port. Two people on the
same repository get two different tunnels.

## Use the public URL in flows

In a flow that has a webhook node, `{{$webhookUrl}}` is the root of the webhook server: the tunnel
URL when one is open, otherwise `http://127.0.0.1:4480`. Send it as the callback and wait for the
event:

```json
{
  "nodes": [
    {
      "id": "order",
      "name": "CriarPedido",
      "type": "request",
      "request": {
        "connector": "payments",
        "endpoint": "create_order",
        "body": { "amount": 100, "callbackUrl": "{{$webhookUrl}}/pagamentos" }
      }
    },
    {
      "id": "callback",
      "name": "Callback",
      "type": "webhook",
      "webhook": {
        "path": "/pagamentos",
        "method": "POST",
        "until": { "target": "$nodes.Callback.data.body.status", "operator": "equals", "expected": "paid" },
        "timeoutMs": 120000
      }
    }
  ],
  "edges": [{ "from": "order", "to": "callback" }]
}
```

Outside a flow with a webhook node, `{{$webhookUrl}}` fails with an explanation (the server is only
started by a flow that waits for webhooks).

## Security

- **Anonymous access.** Webhook senders do not log in to Microsoft, so the tunnel allows anonymous
  connections: anyone with the URL reaches the webhook server (and only it, on its port). Use
  [signatures](webhooks.md#configuring-hooks) on hooks that trigger flows, and close the tunnel when
  you are done. The trigger limits of the webhook server still apply.
- **Hosts.** The server accepts the tunnel host only while that tunnel is open. Requests with an
  `Origin` header (a browser page) are still refused.
- **Policy.** The tunnel is part of the webhook server: when the organization turns off `webhooks`
  ([disabled features](security-model.md#disabled-features)), there is no server and no tunnel.
- **Network.** The CLI talks to `global.rel.tunnels.api.visualstudio.com`,
  `*.rel.tunnels.api.visualstudio.com`, `*.devtunnels.ms` and the login hosts
  (`login.microsoftonline.com`, `github.com`). A corporate proxy is read by the CLI from
  `HTTPS_PROXY`, which VVPost passes through.
- **Processes.** The tunnel closes with the webhook server and with the app; VVPost does not leave
  a `devtunnel` process behind.

## Other tunnels

ngrok, cloudflared and others still work: run them yourself and add their host to `allowHosts` in
`.vvpost/webhooks.json`. Dev Tunnels is the built-in option because it needs no extra account for
anyone who has Visual Studio or GitHub, and it keeps the same URL for persistent tunnels at no cost.
