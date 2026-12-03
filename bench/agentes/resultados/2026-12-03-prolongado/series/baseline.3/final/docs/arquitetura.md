# Arquitetura

A Loja API recebe os pedidos do site e do app, guarda os pedidos e cota o frete com as
transportadoras parceiras. A TransNorte é a única transportadora de frete.

```mermaid
C4Context
  title Contexto da Loja API
  Person(cliente, "Cliente", "Compra pelo site ou pelo app")
  System(loja, "Loja API", "Pedidos e frete")
  System_Ext(transnorte, "TransNorte", "Cotação de frete e rastreio")
  Rel(cliente, loja, "Faz pedidos", "HTTPS")
  Rel(loja, transnorte, "Cota o frete", "HTTPS")
```

## Componentes

| Componente | Arquivo | Papel |
| --- | --- | --- |
| Rotas | `src/app.js` | Traduz método e caminho para as operações de pedidos |
| Pedidos | `src/pedidos.js` | Valida, soma os itens, aplica o cupom, cota o frete (grátis a partir de R$ 300,00 de subtotal), guarda o pedido e registra o pagamento |
| Frete | `src/frete/index.js` | Cota o frete com a TransNorte |
| Cliente TransNorte | `src/frete/transnorte.js` | `POST /cotacoes`, com `X-Api-Key` |
| Catálogo | `src/produtos.js` | Produtos, descrições, preços e pesos (o peso é interno, usado no frete e não exposto nos `GET /produtos`) |
