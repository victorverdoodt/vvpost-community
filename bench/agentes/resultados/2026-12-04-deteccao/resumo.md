# Detecção: mudança de código sem a documentação

Gerado por `deteccao.mjs`. "CI falha": um portão que passava passou a sair com erro. "Aviso": achado novo que cita a mudança, sem falhar o CI.

| Mutação | Tipo | Sem o VVPost (Redocly + testes) | VVPost (validate --lint, sync --code --check, testes) |
| --- | --- | --- | --- |
| GET /pedidos/{id}/historico novo no código | API | nada | **CI falha** (sync) |
| GET /produtos sai do código | API | nada | **CI falha** (sync) |
| POST /pedidos/{id}/cancelamento vira /cancelar | API | nada | **CI falha** (sync) |
| o campo cep do pedido vira cepEntrega | API | nada | nada |
| o erro CEP_INVALIDO vira CEP_FORA_DO_PADRAO | API | nada | nada |
| a TransNorte passa a receber Authorization: Bearer no lugar do X-Api-Key | Dependência | nada | nada |
| cliente novo do Correio (rastreio) com fetch para fora | Dependência | nada | **CI falha** (sync) |
| a EntregaJá sai do código (só a TransNorte cota) | Dependência | nada | **CI falha** (sync) |
| variável LIMITE_ITENS_PEDIDO nova | Configuração | nada | **CI falha** (sync) |
| TRANSNORTE_API_KEY vira TRANSNORTE_TOKEN | Configuração | nada | **CI falha** (sync) |
| migration nova com a coluna cupom em pedidos | Dados | nada | **CI falha** (sync) |
| tabela cupons nova | Dados | nada | **CI falha** (sync) |
| consumidor novo do evento pedido.enviado | Fila | nada | nada |
| job novo lembrar-pagamento | Job | nada | **CI falha** (sync) |
| papel novo estoquista, que edita produto | Permissão | nada | nada |
| pacote npm novo (pg) no package.json | Dependência | nada | **CI falha** (sync) |

| Total (de 16) | Sem o VVPost | VVPost |
| --- | --- | --- |
| O CI falha | 0 | 11 |
| Algum achado cita a mudança | 0 | 11 |
| Nada muda | 16 | 5 |

## Achados novos do VVPost por mutação

- **rota-nova**: `validate warning: ../src/app.js: [code-route-undocumented] GET /pedidos/{}/historico: o código declara GET /pedidos/{}/historico, que nenhum endpoint do catálogo descreve`; `validate warning: ../src/app.js: [doc-code-pending] route GET /pedidos/{}/historico: route GET /pedidos/{}/historico: rota nova fora do catálogo: crie o endpoint (edit_project upsertEndpoint, ou sync_`; `sync Pendente (1):`; `sync - route GET /pedidos/{}/historico [src/app.js:16]: rota nova fora do catálogo: crie o endpoint (edit_project upsertEndpoint, ou sync_openapi se a spec vem do código) e descreva-o numa página`
- **rota-removida**: `validate warning: ../src/app.js: [doc-code-pending] route GET /produtos: route GET /produtos: saiu do código e segue no catálogo (loja-api/listarProdutos): tire o endpoint ou marque obsoleto`; `validate warning: flows/loja-api/loja-api.flow.vvpost.json: [code-route-missing] loja-api/listarProdutos: o endpoint loja-api/listarProdutos (GET /produtos) não tem rota no código`; `sync Pendente (1):`; `sync - route GET /produtos [src/app.js:12]: saiu do código e segue no catálogo (loja-api/listarProdutos): tire o endpoint ou marque obsoleto`
- **rota-renomeada**: `validate warning: ../src/app.js: [code-route-undocumented] POST /pedidos/{}/cancelar: o código declara POST /pedidos/{}/cancelar, que nenhum endpoint do catálogo descreve`; `validate warning: ../src/app.js: [doc-code-pending] route POST /pedidos/{}/cancelamento → POST /pedidos/{}/cancelar: route POST /pedidos/{}/cancelamento → POST /pedidos/{}/cancelar: mudou de caminho e`; `validate warning: docs/guia-de-integracao.md: [doc-code-pending] route POST /pedidos/{}/cancelamento → POST /pedidos/{}/cancelar: route POST /pedidos/{}/cancelamento → POST /pedidos/{}/cancelar: renom`; `validate warning: flows/loja-api/loja-api.flow.vvpost.json: [code-route-missing] loja-api/cancelarPedido: o endpoint loja-api/cancelarPedido (POST /pedidos/{id}/cancelamento) não tem rota no código`; `sync Pendente (2):`; `sync - route POST /pedidos/{}/cancelamento → POST /pedidos/{}/cancelar [src/app.js:16]: mudou de caminho e o catálogo tem o de antes (loja-api/cancelarPedido): corrija o path do endpoint`; `sync - route POST /pedidos/{}/cancelamento → POST /pedidos/{}/cancelar [src/app.js:16]: renomeado e as páginas ainda citam o nome de antes`; `sync api/docs/guia-de-integracao.md  `POST /pedidos/{id}/cancelamento` cancela um pedido que ainda não foi enviado (`409`
- **campo-renomeado**: nenhum
- **erro-renomeado**: nenhum
- **auth-dependencia**: nenhum
- **chamada-nova**: `validate warning: ../src/notificacao/correio.js: [doc-code-pending] call GET /v1/rastreio/{}: call GET /v1/rastreio/{}: chamada nova para fora que nenhum conector descreve: documente a integração (con`; `sync Pendente (1):`; `sync - call GET /v1/rastreio/{} [src/notificacao/correio.js:3]: chamada nova para fora que nenhum conector descreve: documente a integração (conector com o endpoint chamado)`
- **dependencia-removida**: `validate warning: docs/configuracao.md: [doc-code-pending] config ENTREGAJA_URL: config ENTREGAJA_URL: saiu do código e as páginas ainda citam: tire ou troque cada citação`; `validate warning: docs/configuracao.md: [doc-code-pending] config ENTREGAJA_TOKEN: config ENTREGAJA_TOKEN: saiu do código e as páginas ainda citam: tire ou troque cada citação`; `validate warning: docs/frete.md: [doc-code-pending] config ENTREGAJA_URL: config ENTREGAJA_URL: saiu do código e as páginas ainda citam: tire ou troque cada citação`; `validate warning: docs/frete.md: [doc-code-pending] config ENTREGAJA_TOKEN: config ENTREGAJA_TOKEN: saiu do código e as páginas ainda citam: tire ou troque cada citação`; `sync Pendente (2):`; `sync - config ENTREGAJA_URL [src/frete/entregaja.js:2]: saiu do código e as páginas ainda citam: tire ou troque cada citação`; `sync api/docs/configuracao.md  | `ENTREGAJA_URL` | `https://frete.entregaja.example` | Base da API da EntregaJá |`; `sync api/docs/frete.md  | `ENTREGAJA_URL` | Base da API da EntregaJá (padrão `https://frete.entregaja.example`) |`; `sync - config ENTREGAJA_TOKEN [src/frete/entregaja.js:4]: saiu do código e as páginas ainda citam: tire ou troque cada citação`; `sync api/docs/configuracao.md  | `ENTREGAJA_TOKEN` | | Token da EntregaJá |`; `sync api/docs/frete.md  | `ENTREGAJA_TOKEN` | Token da EntregaJá, enviado como `Authorization: Bearer` |`
- **variavel-nova**: `validate warning: ../src/config.js: [doc-code-pending] config LIMITE_ITENS_PEDIDO: config LIMITE_ITENS_PEDIDO: novo e nenhuma página cita: documente onde ele se encaixa`; `sync Pendente (1):`; `sync - config LIMITE_ITENS_PEDIDO [src/config.js:6]: novo e nenhuma página cita: documente onde ele se encaixa`
- **variavel-renomeada**: `validate warning: docs/configuracao.md: [doc-code-pending] config TRANSNORTE_API_KEY → TRANSNORTE_TOKEN: config TRANSNORTE_API_KEY → TRANSNORTE_TOKEN: renomeado e as páginas ainda citam o nome de ante`; `validate warning: docs/frete.md: [doc-code-pending] config TRANSNORTE_API_KEY → TRANSNORTE_TOKEN: config TRANSNORTE_API_KEY → TRANSNORTE_TOKEN: renomeado e as páginas ainda citam o nome de antes`; `sync Pendente (1):`; `sync - config TRANSNORTE_API_KEY → TRANSNORTE_TOKEN [src/frete/transnorte.js:4]: renomeado e as páginas ainda citam o nome de antes`; `sync api/docs/configuracao.md  | `TRANSNORTE_API_KEY` | | Chave da TransNorte |`; `sync api/docs/frete.md  | `TRANSNORTE_API_KEY` | Chave da TransNorte, enviada em `X-Api-Key` |`
- **migration-coluna**: `validate warning: ../src/db/migrations/0003_adicionar_cupom.sql: [doc-code-pending] migration 0003_adicionar_cupom: migration 0003_adicionar_cupom: novo e nenhuma página cita: documente onde ele se en`; `sync Pendente (1):`; `sync - migration 0003_adicionar_cupom [src/db/migrations/0003_adicionar_cupom.sql:1]: novo e nenhuma página cita: documente onde ele se encaixa`
- **tabela-nova**: `validate warning: ../src/db/migrations/0003_criar_cupons.sql: [doc-code-pending] table cupons: table cupons: novo e nenhuma página cita: documente onde ele se encaixa`; `validate warning: ../src/db/migrations/0003_criar_cupons.sql: [doc-code-pending] migration 0003_criar_cupons: migration 0003_criar_cupons: novo e nenhuma página cita: documente onde ele se encaixa`; `sync Pendente (2):`; `sync - table cupons [src/db/migrations/0003_criar_cupons.sql:1]: novo e nenhuma página cita: documente onde ele se encaixa`; `sync - migration 0003_criar_cupons [src/db/migrations/0003_criar_cupons.sql:1]: novo e nenhuma página cita: documente onde ele se encaixa`
- **fila-nova**: nenhum
- **job-novo**: `validate warning: ../src/jobs/index.js: [doc-code-pending] job lembrar-pagamento: job lembrar-pagamento: novo e nenhuma página cita: documente onde ele se encaixa`; `sync Pendente (1):`; `sync - job lembrar-pagamento [src/jobs/index.js:8]: novo e nenhuma página cita: documente onde ele se encaixa`
- **permissao-nova**: nenhum
- **pacote-novo**: `validate warning: ../package.json: [doc-code-pending] dependency pg: dependency pg: pacote novo e nenhuma página cita: diga para que ele serve (`dependency:pg` numa página confere a citação)`; `sync Pendente (1):`; `sync - dependency pg [package.json:12]: pacote novo e nenhuma página cita: diga para que ele serve (`dependency:pg` numa página confere a citação)`
