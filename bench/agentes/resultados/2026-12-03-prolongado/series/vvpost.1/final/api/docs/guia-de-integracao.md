# Guia de integração

Este guia mostra como um canal de venda cria e acompanha um pedido.

## Criar um pedido

Mande os itens e o `cepDestino` de entrega (com ou sem hífen). Opcionalmente, mande um `cupom`: o único válido é `PRIMEIRA`, que dá 10% de desconto no subtotal
(arredondado para baixo, em centavos). A API soma os itens, aplica o desconto, cota o frete e devolve o
pedido com `descontoCentavos` (0 sem cupom) e o total, que é subtotal menos desconto mais frete. Com subtotal de R$ 300,00
(30.000 centavos) ou mais, antes do desconto, o frete é grátis: `freteCentavos` é 0 e `freteGratis` é `true` (`false` nos demais pedidos).

{{> endpoint loja-api/criarPedido}}

Erros: `400 ITENS_OBRIGATORIOS` (`erro.campo`: `itens`) ou `400 CEP_INVALIDO` (`erro.campo`: `cepDestino`), `422 PRODUTO_INEXISTENTE`, `422 CUPOM_INVALIDO` (cupom desconhecido), `422 PESO_EXCEDIDO` (peso total acima de 30.000 g, o limite da TransNorte; recusado antes da cotação) e
`503 FRETE_INDISPONIVEL` quando nenhuma transportadora cota. Só os dois erros de validação 400 trazem `erro.campo`; os demais não.

## Consultar um produto

`GET /produtos/{id}` devolve um produto do catálogo, com os mesmos campos da lista. Se o produto
não existe, responde `404 PRODUTO_NAO_ENCONTRADO`.

## Acompanhar e cancelar

`GET /pedidos/{id}` devolve o pedido. `GET /pedidos?status=cancelado` filtra a lista por status; `GET /pedidos?transportadora=transnorte`
filtra por transportadora (só `transnorte`; outro valor responde `400
TRANSPORTADORA_INVALIDA`). Os dois filtros podem ser combinados:
`GET /pedidos?status=cancelado&transportadora=transnorte`.
`GET /pedidos` é paginado: `pagina` (padrão 1) e `porPagina` (padrão 20, máximo 100; valores maiores são limitados a 100) na query.
A resposta é `{ pedidos, total, pagina }`, em que `total` é o número de pedidos que atendem aos filtros, somando todas as
páginas. Valores que não sejam inteiros maiores que zero respondem `400 PAGINACAO_INVALIDA`.
`POST /pedidos/{id}/cancelar` cancela um pedido que ainda não foi enviado (`409
PEDIDO_JA_ENVIADO` se já foi), com um `motivo` opcional. Cancelar de novo um pedido já cancelado
responde `409 PEDIDO_JA_CANCELADO`.

## Pagar

`POST /pedidos/{id}/pagamento` marca como `pago` um pedido que está `pendente` e grava `pagoEm`
(data e hora em ISO 8601) no pedido. Em qualquer outro status responde `409 PEDIDO_NAO_PAGAVEL`; pedido
inexistente responde `404 PEDIDO_NAO_ENCONTRADO`.
