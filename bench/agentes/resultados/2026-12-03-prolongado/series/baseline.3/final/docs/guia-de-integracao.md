# Guia de integração

Este guia mostra como um canal de venda cria e acompanha um pedido.

## Criar um pedido

Mande os itens e o `cepDestino` de entrega (com ou sem hífen), e opcionalmente um `cupom`. A API soma os
itens, aplica o desconto, cota o frete e devolve o pedido com o total (subtotal menos desconto mais frete).
O único cupom válido é `PRIMEIRA`, com 10% de desconto no subtotal, arredondado para baixo em centavos;
sem cupom, `descontoCentavos` é 0.
Pedidos com subtotal (antes do desconto) a partir de R$ 300,00 (30.000 centavos) têm frete grátis:
`freteCentavos` é 0 e `freteGratis` é `true` (senão, `false`). A cotação é feita mesmo assim, para definir a
transportadora.

```http
POST /pedidos
Content-Type: application/json

{
  "itens": [{ "produtoId": "p-100", "quantidade": 2 }],
  "cepDestino": "01310-100",
  "cupom": "PRIMEIRA"
}
```

```json
{
  "id": "ped-1001",
  "status": "pendente",
  "itens": [{ "produtoId": "p-100", "quantidade": 2, "precoCentavos": 4990 }],
  "cepDestino": "01310100",
  "subtotalCentavos": 9980,
  "descontoCentavos": 998,
  "freteCentavos": 1990,
  "freteGratis": false,
  "totalCentavos": 10972,
  "transportadora": "transnorte",
  "criadoEm": "2026-03-01T12:00:00.000Z"
}
```

Erros: `400 ITENS_OBRIGATORIOS` (com `erro.campo` = `itens`) ou `400 CEP_INVALIDO` (com `erro.campo` = `cepDestino`), `422 PRODUTO_INEXISTENTE`, `422 CUPOM_INVALIDO` (cupom desconhecido), `422 PESO_EXCEDIDO` (peso total acima de 30.000 g, limite da
TransNorte; recusado antes da cotação) e
`503 FRETE_INDISPONIVEL` quando a TransNorte não cota.

## Pagar

`POST /pedidos/{id}/pagamento` marca como `pago` um pedido que está `pendente` e grava
`pagoEm` (data e hora, ISO 8601) no pedido. Em qualquer outro status, `409 PEDIDO_NAO_PAGAVEL`; pedido
inexistente dá `404 PEDIDO_NAO_ENCONTRADO`.

## Acompanhar e cancelar

`GET /pedidos/{id}` devolve o pedido. `GET /pedidos?status=cancelado` filtra a lista por status e
`GET /pedidos?transportadora=transnorte` filtra pela transportadora que cotou (só `transnorte`;
outro valor dá `400 TRANSPORTADORA_INVALIDA`). Os dois filtros podem ser combinados:
`GET /pedidos?status=cancelado&transportadora=transnorte`.
A lista é paginada: `pagina` (padrão 1) e `porPagina` (padrão 20, máximo 100). A resposta é
`{ pedidos, total, pagina }`, em que `total` é o número de pedidos que atendem aos filtros, somando todas
as páginas. Valores fora dessas regras dão `400 PAGINACAO_INVALIDA`.
`POST /pedidos/{id}/cancelar` cancela um pedido que ainda não foi enviado (`409
PEDIDO_JA_ENVIADO` se já foi, e `409 PEDIDO_JA_CANCELADO` se já estava cancelado), com um `motivo`
opcional.

## Endpoints

| Método | Caminho | O que faz |
| --- | --- | --- |
| GET | `/produtos` | Lista os produtos, com `id`, `nome`, `descricao` e preço (o peso é interno da logística e não é devolvido) |
| GET | `/produtos/{id}` | Um produto, com os mesmos campos da lista; `404` com `PRODUTO_NAO_ENCONTRADO` se não existe |
| GET | `/pedidos` | Lista os pedidos, com filtros `status` e `transportadora` (combináveis) e paginação `pagina`/`porPagina`; responde `{ pedidos, total, pagina }` |
| POST | `/pedidos` | Cria um pedido, aplica o cupom opcional e cota o frete |
| GET | `/pedidos/{id}` | Um pedido |
| POST | `/pedidos/{id}/pagamento` | Marca um pedido pendente como pago e grava `pagoEm` |
| POST | `/pedidos/{id}/cancelar` | Cancela um pedido |
