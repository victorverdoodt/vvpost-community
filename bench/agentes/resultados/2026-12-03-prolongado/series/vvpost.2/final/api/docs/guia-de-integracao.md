# Guia de integração

Este guia mostra como um canal de venda cria e acompanha um pedido.

## Criar um pedido

Mande os itens e o `cepDestino` de entrega (com ou sem hífen). A API soma os itens, cota o frete e
devolve o pedido com o total. O campo opcional `cupom` aceita só `PRIMEIRA`: 10% de desconto no subtotal, arredondado
para baixo em centavos. O pedido traz `descontoCentavos` (0 sem cupom) e `totalCentavos` = subtotal − desconto + frete.
Com subtotal (antes do desconto) a partir de R$ 300,00 (30.000 centavos) o frete é grátis: `freteCentavos` é 0 e `freteGratis` é `true` (`false` nos demais pedidos).

{{> endpoint loja-api/criarPedido}}

Erros: `400 ITENS_OBRIGATORIOS` (`erro.campo`: `itens`) ou `400 CEP_INVALIDO` (`erro.campo`: `cepDestino`; os demais erros não têm `campo`), `422 PRODUTO_INEXISTENTE`, `422 CUPOM_INVALIDO` (cupom desconhecido),
`422 PESO_EXCEDIDO` (peso total acima de 30.000 g, limite da TransNorte; recusado antes da cotação) e
`503 FRETE_INDISPONIVEL` quando a TransNorte não cota.

## Acompanhar, pagar e cancelar

`GET /pedidos/{id}` devolve o pedido. `GET /pedidos?status=cancelado` filtra a lista. O filtro `transportadora` (só `transnorte`) também
filtra a lista e pode ser combinado com `status`: `GET /pedidos?status=cancelado&transportadora=transnorte`.
`GET /pedidos` é paginado: `pagina` (padrão 1) e `porPagina` (padrão 20, máximo 100) na query. A resposta é
`{ pedidos, total, pagina }`, em que `total` é o número de pedidos que atendem aos filtros, somando todas as páginas.
`POST /pedidos/{id}/cancelar` cancela um pedido que ainda não foi enviado (`409
PEDIDO_JA_ENVIADO` se já foi), com um `motivo` opcional. Cancelar de novo um pedido já cancelado
devolve `409 PEDIDO_JA_CANCELADO`.
`POST /pedidos/{id}/pagamento` marca como `pago` um pedido `pendente` e grava `pagoEm` (data e hora, ISO 8601)
no pedido. Em qualquer outro status devolve `409 PEDIDO_NAO_PAGAVEL`; pedido inexistente, `404 PEDIDO_NAO_ENCONTRADO`.
