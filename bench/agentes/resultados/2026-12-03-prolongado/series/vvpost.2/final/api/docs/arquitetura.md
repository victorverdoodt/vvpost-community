# Arquitetura

A Loja API recebe os pedidos do site e do app, guarda os pedidos e cota o frete com as
transportadoras parceiras. O frete é cotado só pela TransNorte.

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
| Pedidos | `src/pedidos.js` | Valida, soma os itens, cota o frete e guarda o pedido |
| Frete | `src/frete/index.js` | Cota o frete com a TransNorte; se ela falhar, o pedido recebe 503 |
| Cliente TransNorte | `src/frete/transnorte.js` | Conector `transnorte`, `POST /cotacoes` |
| Catálogo | `src/produtos.js` | Produtos, descrições, preços e pesos (o peso é interno: usado no frete, não exposto em `/produtos`) |
