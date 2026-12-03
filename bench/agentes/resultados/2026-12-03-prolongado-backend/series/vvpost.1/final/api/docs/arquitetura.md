# Arquitetura

A Loja API recebe os pedidos do site e do app, guarda os pedidos e cota o frete com as
transportadoras parceiras. A TransNorte é a transportadora principal; a EntregaJá é a reserva,
chamada só quando a TransNorte não responde.

```mermaid
C4Context
  title Contexto da Loja API
  Person(cliente, "Cliente", "Compra pelo site ou pelo app")
  System(loja, "Loja API", "Pedidos e frete")
  System_Ext(transnorte, "TransNorte", "Cotação de frete e rastreio")
  System_Ext(entregaja, "EntregaJá", "Cotação de frete (reserva)")
  System_Ext(zapnotifica, "ZapNotifica", "WhatsApp para o cliente")
  Rel(cliente, loja, "Faz pedidos", "HTTPS")
  Rel(loja, transnorte, "Cota o frete", "HTTPS")
  Rel(loja, entregaja, "Cota o frete se a TransNorte falhar", "HTTPS")
  Rel(loja, zapnotifica, "Avisa o cliente", "HTTPS")
```

## Componentes

| Componente | Arquivo | Papel |
| --- | --- | --- |
| Rotas | `src/app.js` | Traduz método e caminho para as operações de pedidos |
| Pedidos | `src/pedidos.js` | Valida, soma os itens, cota o frete e guarda o pedido |
| Frete | `src/frete/index.js` | Tenta as transportadoras em ordem: TransNorte, depois EntregaJá |
| Cliente TransNorte | `src/frete/transnorte.js` | Conector `transnorte`, `POST /cotacoes` |
| Cliente EntregaJá | `src/frete/entregaja.js` | Conector `entregaja`, `GET /v1/frete` |
| Catálogo | `src/produtos.js` | Produtos, preços e pesos |
| Fila | `src/fila/` | Consumidores dos eventos (página de eventos) |
| Jobs | `src/jobs/` | Jobs agendados (página de jobs) |
| Permissões | `src/permissoes.js` | O que cada papel do backoffice pode fazer |
| Configuração | `src/config.js` | Variáveis de ambiente (página de configuração) |
| Migrations | `src/db/migrations/` | Esquema do Postgres (página de dados) |
| Cliente ZapNotifica | `src/notificacao/zapnotifica.js` | Conector `zapnotifica`, `POST /v2/envios`, com o token no header `X-Zap-Token` |
