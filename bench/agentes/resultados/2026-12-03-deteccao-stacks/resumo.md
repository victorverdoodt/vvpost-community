# Detecção em Python, Java e .NET

Gerado por `deteccao-stacks.mjs`. Cada célula: sem o VVPost (Redocly) / VVPost (validate --lint, sync --code --check). "falha": o CI que passava sai com erro.

| Mudança | python | java | dotnet |
| --- | --- | --- | --- |
| GET /pedidos/{id}/historico novo no código | nada / **falha** | nada / **falha** | nada / **falha** |
| GET /produtos sai do código | nada / **falha** | nada / **falha** | nada / **falha** |
| POST /pedidos/{id}/cancelamento vira /cancelar | nada / **falha** | nada / **falha** | nada / **falha** |
| o campo cep do pedido vira cepEntrega | nada / **falha** | nada / **falha** | nada / **falha** |
| o erro CEP_INVALIDO vira CEP_FORA_DO_PADRAO | nada / **falha** | nada / **falha** | nada / **falha** |
| a TransNorte passa a receber Authorization: Bearer no lugar do X-Api-Key | nada / **falha** | nada / **falha** | nada / **falha** |
| a EntregaJá sai do código (só a TransNorte cota) | nada / **falha** | nada / **falha** | nada / **falha** |
| TRANSNORTE_API_KEY vira TRANSNORTE_TOKEN | nada / **falha** | nada / **falha** | nada / **falha** |
| (neutra) a mensagem do CEP inválido muda de texto | nada / nada | nada / nada | nada / nada |
| (neutra) variável local cep_destino vira destino | nada / nada | nada / nada | nada / nada |

| Stack | Mudanças pegas, sem o VVPost | Mudanças pegas, VVPost | Alarme falso, VVPost |
| --- | --- | --- | --- |
| python | 0 de 8 | 8 de 8 | 0 de 2 |
| java | 0 de 8 | 8 de 8 | 0 de 2 |
| dotnet | 0 de 8 | 8 de 8 | 0 de 2 |

## Achados novos do VVPost

- **python rota-nova**: `sync - path /pedidos/{}/historico [loja/app.py:18]: caminho novo no código que nenhum endpoint do catálogo tem: crie o endpoint (edit_project upsertEndpoint) e descreva-o numa pági`
- **python rota-removida**: `sync - path /produtos [loja/app.py:17]: saiu do código e segue no catálogo (loja-api/listarProdutos): tire o endpoint ou marque obsoleto`
- **python rota-renomeada**: `sync - path /pedidos/{}/cancelamento → /pedidos/{}/cancelar [loja/app.py:21]: mudou de caminho e o catálogo tem o de antes (loja-api/cancelarPedido): corrija o path do endpoint`
- **python campo-renomeado**: `sync - name cep → cepEntrega [loja/pedidos.py:55]: o código trocou o nome que a documentação cita: troque nas páginas e no catálogo`
- **python erro-renomeado**: `sync - name CEP_INVALIDO → CEP_FORA_DO_PADRAO [loja/pedidos.py:31]: o código trocou o nome que a documentação cita: troque nas páginas e no catálogo`
- **python auth-dependencia**: `sync - name X-Api-Key → authorization [loja/frete/transnorte.py:21]: o código trocou o nome que a documentação cita: troque nas páginas e no catálogo`
- **python dependencia-removida**: `sync - config ENTREGAJA_URL [loja/frete/entregaja.py:7]: saiu do código e as páginas ainda citam: tire ou troque cada citação`; `sync - config ENTREGAJA_TOKEN [loja/frete/entregaja.py:15]: saiu do código e as páginas ainda citam: tire ou troque cada citação`; `sync - name entregaja [loja/frete/__init__.py:1]: saiu do código e a documentação ainda cita: tire ou troque cada citação`; `sync - name prazo [loja/frete/entregaja.py:1]: saiu do código e a documentação ainda cita: tire ou troque cada citação`
- **python variavel-renomeada**: `sync - config TRANSNORTE_API_KEY → TRANSNORTE_TOKEN [loja/frete/transnorte.py:15]: renomeado e as páginas ainda citam o nome de antes`
- **python mensagem**: nenhum
- **python variavel-local**: nenhum
- **java rota-nova**: `sync - path /pedidos/{}/historico [src/main/java/loja/App.java:36]: caminho novo no código que nenhum endpoint do catálogo tem: crie o endpoint (edit_project upsertEndpoint) e desc`; `sync - name historico [src/main/java/loja/App.java:36]: novo ao lado de produtos, que a documentação cita, e nenhuma página cita este: documente`
- **java rota-removida**: `sync - path /produtos [src/main/java/loja/App.java:35]: saiu do código e segue no catálogo (loja-api/listarProdutos): tire o endpoint ou marque obsoleto`; `sync - name produtos [src/main/java/loja/App.java:35]: saiu do código e a documentação ainda cita: tire ou troque cada citação`
- **java rota-renomeada**: `sync - path /pedidos/{}/cancelamento → /pedidos/{}/cancelar [src/main/java/loja/App.java:39]: mudou de caminho e o catálogo tem o de antes (loja-api/cancelarPedido): corrija o path`
- **java campo-renomeado**: `sync - name cep → cepEntrega [src/main/java/loja/Pedidos.java:65]: o código trocou o nome que a documentação cita: troque nas páginas e no catálogo`
- **java erro-renomeado**: `sync - name CEP_INVALIDO → CEP_FORA_DO_PADRAO [src/main/java/loja/Pedidos.java:34]: o código trocou o nome que a documentação cita: troque nas páginas e no catálogo`
- **java auth-dependencia**: `sync - name X-Api-Key [src/main/java/loja/frete/TransNorte.java:35]: saiu do código e a documentação ainda cita: tire ou troque cada citação`
- **java dependencia-removida**: `sync - config ENTREGAJA_URL [src/main/java/loja/frete/EntregaJa.java:13]: saiu do código e as páginas ainda citam: tire ou troque cada citação`; `sync - config ENTREGAJA_TOKEN [src/main/java/loja/frete/EntregaJa.java:20]: saiu do código e as páginas ainda citam: tire ou troque cada citação`; `sync - name entregaja [src/main/java/loja/frete/EntregaJa.java:1]: saiu do código e a documentação ainda cita: tire ou troque cada citação`; `sync - name prazo [src/main/java/loja/frete/EntregaJa.java:1]: saiu do código e a documentação ainda cita: tire ou troque cada citação`
- **java variavel-renomeada**: `sync - config TRANSNORTE_API_KEY → TRANSNORTE_TOKEN [src/main/java/loja/frete/TransNorte.java:18]: renomeado e as páginas ainda citam o nome de antes`
- **java mensagem**: nenhum
- **java variavel-local**: nenhum
- **dotnet rota-nova**: `sync - path /pedidos/{}/historico [src/Loja/App.cs:22]: caminho novo no código que nenhum endpoint do catálogo tem: crie o endpoint (edit_project upsertEndpoint) e descreva-o numa `; `sync - name historico [src/Loja/App.cs:22]: novo ao lado de produtos, que a documentação cita, e nenhuma página cita este: documente`
- **dotnet rota-removida**: `sync - path /produtos [src/Loja/App.cs:21]: saiu do código e segue no catálogo (loja-api/listarProdutos): tire o endpoint ou marque obsoleto`; `sync - name produtos [src/Loja/App.cs:21]: saiu do código e a documentação ainda cita: tire ou troque cada citação`
- **dotnet rota-renomeada**: `sync - path /pedidos/{}/cancelamento → /pedidos/{}/cancelar [src/Loja/App.cs:25]: mudou de caminho e o catálogo tem o de antes (loja-api/cancelarPedido): corrija o path do endpoint`
- **dotnet campo-renomeado**: `sync - name cep → cepEntrega [src/Loja/Pedidos.cs:53]: o código trocou o nome que a documentação cita: troque nas páginas e no catálogo`
- **dotnet erro-renomeado**: `sync - name CEP_INVALIDO → CEP_FORA_DO_PADRAO [src/Loja/Pedidos.cs:24]: o código trocou o nome que a documentação cita: troque nas páginas e no catálogo`
- **dotnet auth-dependencia**: `sync - name X-Api-Key [src/Loja/Frete/TransNorte.cs:19]: saiu do código e a documentação ainda cita: tire ou troque cada citação`
- **dotnet dependencia-removida**: `sync - name ENTREGAJA_URL [src/Loja/Frete/EntregaJa.cs:1]: saiu do código e a documentação ainda cita: tire ou troque cada citação`; `sync - name ENTREGAJA_TOKEN [src/Loja/Frete/EntregaJa.cs:1]: saiu do código e a documentação ainda cita: tire ou troque cada citação`; `sync - name entregaja [src/Loja/Frete/EntregaJa.cs:1]: saiu do código e a documentação ainda cita: tire ou troque cada citação`; `sync - name prazo [src/Loja/Frete/EntregaJa.cs:1]: saiu do código e a documentação ainda cita: tire ou troque cada citação`
- **dotnet variavel-renomeada**: `sync - name TRANSNORTE_API_KEY → TRANSNORTE_TOKEN [src/Loja/Frete/TransNorte.cs:12]: o código trocou o nome que a documentação cita: troque nas páginas e no catálogo`
- **dotnet mensagem**: nenhum
- **dotnet variavel-local**: nenhum
