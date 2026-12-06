<!-- vvpost:translation-of 47b1135550bd -->
[English](dev-tunnels.md) · **Português**

# Dev Tunnels para webhooks

O [servidor local de webhooks](webhooks.pt-BR.md) escuta em `127.0.0.1:4480`, que um provedor de
pagamento, o GitHub ou o sandbox de um parceiro na internet não alcançam. O VVPost abre um **Dev
Tunnel da Microsoft** para ele, a mesma URL pública que o Visual Studio usa para depurar webhooks,
e assim um fluxo pode criar um pedido num sandbox de verdade, mandar a própria URL de callback e
esperar o evento num nó webhook. Nada muda em `.vvpost/webhooks.json`: o host do túnel só é
aceito enquanto o túnel está aberto.

```text
provedor ──HTTPS──▶ https://<id>-4480.<região>.devtunnels.ms ──relay──▶ devtunnel (sua máquina) ──▶ 127.0.0.1:4480
```

## Abrir um túnel

| Onde | Como |
| --- | --- |
| App | **Expor na internet** na barra do painel **Webhooks**. Liga o servidor de webhooks se preciso e mostra a URL pública (clique para copiar). O inspector mostra o estado do túnel, o código do login e a opção **URL fixa**. |
| Terminal | `vvpost webhooks --tunnel` (temporário) ou `vvpost webhooks --tunnel-id auto` (o túnel persistente do workspace, o mesmo do app). `--tunnel-id <id>` usa um túnel escolhido por você. |

Na primeira vez, o VVPost precisa do CLI `devtunnel` e de um login. Os dois são feitos uma vez só.

### O CLI `devtunnel`

O VVPost roda o CLI oficial da Microsoft como processo filho, direto, sem shell, `cmd` nem
PowerShell, então funciona em Windows corporativo com scripts do PowerShell bloqueados. Ele procura
o executável nesta ordem:

1. `VVPOST_DEVTUNNEL` (caminho completo do executável);
2. a cópia que o VVPost baixou, em `<userData>/bin` (a mesma para o app e o CLI);
3. o `PATH` e, no Windows, a pasta de links do winget (`%LOCALAPPDATA%\Microsoft\WinGet\Links`).

Sem ele, o app oferece **Baixar o devtunnel**: baixa o build oficial de
`https://aka.ms/TunnelsCliDownload/<plataforma>` por HTTPS, pelo proxy do sistema, confere que o
arquivo é um executável da plataforma e o grava em `<userData>/bin`. Sem instalador e sem
administrador. Você também pode instalar por conta própria:

| Sistema | Comando |
| --- | --- |
| Windows | `winget install Microsoft.devtunnel`, ou baixe `https://aka.ms/TunnelsCliDownload/win-x64` como `devtunnel.exe` |
| macOS | `brew install --cask devtunnel` |
| Linux | `curl -sL https://aka.ms/DevTunnelCliInstall \| bash` |

No Windows só o `devtunnel.exe` vale: um `.cmd` ou `.bat` precisaria de um shell.

### Login

O Dev Tunnels exige uma conta Microsoft (Entra ID ou pessoal) ou GitHub para **hospedar** um túnel.
O VVPost usa o login por código (`devtunnel user login -d`, ou `-g -d` para o GitHub): o app mostra
a página e o código, você entra em qualquer navegador e o túnel abre sozinho depois. O login por
código não depende de um navegador aberto pelo processo nem de redirecionamento para `localhost`,
que máquinas corporativas costumam bloquear. O CLI guarda o token no cofre do sistema; o VVPost
nunca o vê.

No terminal, `vvpost webhooks --tunnel` faz o mesmo login quando há um TTY. Num pipe ou no CI ele
falha com código `2` e o comando para rodar uma vez (`devtunnel user login -d`).

## Temporário ou persistente

| | Temporário (padrão) | Persistente (**URL fixa**, `--tunnel-id`) |
| --- | --- | --- |
| URL | Nova a cada abertura | Sempre a mesma para o workspace |
| Duração | Apagado quando o túnel fecha | Guardado pelo Dev Tunnels (apagado depois de 30 dias sem uso) |
| Bom para | Um teste rápido, um callback avulso | Um webhook cadastrado uma vez no painel do provedor |
| CLI | `devtunnel host -p <porta> --allow-anonymous` | `devtunnel create <id> --allow-anonymous`, `devtunnel port create <id> -p <porta>` (uma vez), depois `devtunnel host <id>` |

O id do túnel persistente é criado por workspace (`vvpost-` e 12 caracteres hexadecimais
aleatórios) e fica em `<userData>/tunnels.json`, nunca no workspace: o túnel é da conta desta
máquina e, com acesso anônimo, o id é o que dá acesso à porta. Duas pessoas no mesmo repositório
têm dois túneis diferentes.

## A URL pública nos fluxos

Num fluxo com nó webhook, `{{$webhookUrl}}` é a raiz do servidor de webhooks: a URL do túnel quando
há um aberto, senão `http://127.0.0.1:4480`. Mande-a como callback e espere o evento:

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

Fora de um fluxo com nó webhook, `{{$webhookUrl}}` falha com a explicação (só um fluxo que espera
webhooks liga o servidor).

## Segurança

- **Acesso anônimo.** Quem manda webhook não faz login na Microsoft, então o túnel aceita conexões
  anônimas: qualquer um com a URL chega ao servidor de webhooks (e só a ele, na porta dele). Use
  [assinatura](webhooks.pt-BR.md#configurar-hooks) nos hooks que disparam fluxos e feche o túnel quando
  terminar. Os limites de disparo do servidor continuam valendo.
- **Hosts.** O servidor aceita o host do túnel só enquanto aquele túnel está aberto. Requisição com
  header `Origin` (uma página no navegador) continua recusada.
- **Política.** O túnel faz parte do servidor de webhooks: com `webhooks` desligado pela organização
  ([recursos desligados](security-model.pt-BR.md#recursos-desligados)), não há servidor nem túnel.
- **Rede.** O CLI fala com `global.rel.tunnels.api.visualstudio.com`,
  `*.rel.tunnels.api.visualstudio.com`, `*.devtunnels.ms` e os hosts de login
  (`login.microsoftonline.com`, `github.com`). Um proxy corporativo é lido pelo CLI de
  `HTTPS_PROXY`, que o VVPost repassa.
- **Processos.** O túnel fecha com o servidor de webhooks e com o app; o VVPost não deixa um
  processo `devtunnel` para trás.

## Outros túneis

ngrok, cloudflared e outros continuam funcionando: rode-os por conta própria e ponha o host deles
em `allowHosts` no `.vvpost/webhooks.json`. O Dev Tunnels é a opção embutida porque não pede conta
nova para quem já tem Visual Studio ou GitHub, e mantém a mesma URL nos túneis persistentes sem
custo.
