# Guia de integração

Este guia mostra como um canal de venda cria e acompanha um pedido.

## Criar um pedido

Mande os itens e o `cepDestino` de entrega (com ou sem hífen). O campo antigo `cep` não é mais aceito: use `cepDestino`. A API soma os itens, cota o frete e
devolve o pedido com o total (subtotal menos `descontoCentavos` mais frete).

Pedido com subtotal a partir de R$ 300,00 (30.000 centavos, antes do desconto) tem frete grátis: `freteCentavos` vem 0 e `freteGratis` vem `true` (`false` nos demais). A cotação continua sendo feita, para saber a `transportadora`.

O campo opcional `cupom` aceita só `PRIMEIRA`, que dá 10% de desconto no subtotal (arredondado para baixo, em centavos); sem cupom, `descontoCentavos` é 0.

{{> endpoint loja-api/criarPedido}}

Erros: `400 ITENS_OBRIGATORIOS` ou `400 CEP_INVALIDO`, `422 PRODUTO_INEXISTENTE`, `422 CUPOM_INVALIDO` (cupom desconhecido) e
`503 FRETE_INDISPONIVEL` quando nenhuma transportadora cota.

Os erros de validação dizem qual campo está errado: o objeto `erro` ganha `campo`, com `itens` em `ITENS_OBRIGATORIOS` e `cepDestino` em `CEP_INVALIDO`. Os outros erros não têm `campo`.

## Consultar um produto

`GET /produtos/{id}` devolve um produto do catálogo, com os mesmos campos de `GET /produtos`.
Produto que não existe responde `404 PRODUTO_NAO_ENCONTRADO`.

{{> endpoint loja-api/obterProduto}}

## Acompanhar e cancelar

`GET /pedidos/{id}` devolve o pedido. `GET /pedidos?status=cancelado` filtra a lista por status; `transportadora` (só `transnorte`) filtra pela transportadora do frete, e os dois filtros podem ser combinados (`GET /pedidos?status=cancelado&transportadora=transnorte`). A lista é paginada: `pagina` (padrão 1) e `porPagina` (padrão 20, máximo 100). A resposta é `{ pedidos, total, pagina }`, em que `total` é o número de pedidos que atendem aos filtros, somando todas as páginas.
`POST /pedidos/{id}/cancelar` cancela um pedido que ainda não foi enviado (`409
PEDIDO_JA_ENVIADO` se já foi), com um `motivo` opcional. Cancelar de novo um pedido já cancelado
recusa com `409` e o código `PEDIDO_JA_CANCELADO`.

## Pagar

`POST /pedidos/{id}/pagamento` marca o pedido como `pago` e grava `pagoEm` (data e hora, ISO 8601) no pedido.
Só um pedido em `pendente` pode ser pago; nos outros casos a resposta é `409` com o código
`PEDIDO_NAO_PAGAVEL`. Pedido inexistente responde `404 PEDIDO_NAO_ENCONTRADO`.

{{> endpoint loja-api/pagarPedido}}

## Mudanças que quebram compatibilidade na 2.0.0

Desde a 1.3.0, quem integra precisa ajustar:

| Mudança | Antes (1.3.0) | Agora (2.0.0) |
| --- | --- | --- |
| CEP do pedido | `cep` na criação e no `Pedido` | `cepDestino`; `cep` não é mais aceito (`400 CEP_INVALIDO`) |
| Status inicial | `aguardando_pagamento` | `pendente` (filtro `?status=pendente`) |
| Cancelar | `POST /pedidos/{id}/cancelamento` | `POST /pedidos/{id}/cancelar` |
| Cancelar de novo | cancelava outra vez | `409 PEDIDO_JA_CANCELADO` |
| Lista de pedidos | devolvia todos | paginada: `porPagina` padrão 20, máximo 100; resposta `{ pedidos, total, pagina }` |
| Produto | trazia `pesoGramas` | `pesoGramas` removido (interno da logística); entra `descricao` |
| Transportadora | TransNorte, com EntregaJá de reserva | só `transnorte`; `entregaja` some do enum e do filtro; sem reserva, falha da TransNorte dá `503 FRETE_INDISPONIVEL` |
| Peso do pedido | sem limite | acima de 30.000 g: `422 PESO_EXCEDIDO` |
| Frete e total | sempre somava o frete | subtotal a partir de R$ 300,00: `freteCentavos` 0 e `freteGratis` `true` |
| `Pedido` | `transportadora` obrigatória | `descontoCentavos` e `freteGratis` obrigatórios; `transportadora` deixa de ser obrigatória |

Também novos, sem quebrar: `GET /produtos/{id}`, `POST /pedidos/{id}/pagamento` (`pagoEm`), cupom `PRIMEIRA`, filtro `transportadora`, e `campo` nos erros de validação.
