# Guia de integração

Este guia mostra como um canal de venda cria e acompanha um pedido.

## Criar um pedido

Mande os itens e o `cepDestino` (CEP de entrega, com ou sem hífen). Opcionalmente mande um `cupom`: o único válido é `PRIMEIRA`, com 10% de desconto no subtotal
(arredondado para baixo, em centavos). A API soma os itens, aplica o desconto, cota o frete e devolve o
pedido com o total (subtotal menos desconto mais frete). Com subtotal a partir de R$ 300,00 (30.000 centavos, antes do desconto) o frete é grátis: `freteCentavos` é 0 e `freteGratis` é `true`.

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

Erros: `400 ITENS_OBRIGATORIOS` (com `erro.campo` = `itens`) ou `400 CEP_INVALIDO` (com `erro.campo` = `cepDestino`), `422 PRODUTO_INEXISTENTE`, `422 CUPOM_INVALIDO` (cupom desconhecido), `422 PESO_EXCEDIDO` (peso total acima de 30.000 g, limite da TransNorte; recusado antes da cotação) e
`503 FRETE_INDISPONIVEL` quando a TransNorte não cota.

## Acompanhar e cancelar

`GET /pedidos/{id}` devolve o pedido. `GET /pedidos?status=cancelado` filtra a lista por status e `GET /pedidos?transportadora=transnorte`
pela transportadora (só `transnorte`); os dois filtros podem ser combinados.

A lista é paginada: `pagina` (padrão 1) e `porPagina` (padrão 20, máximo 100) na query. A resposta
é `{ pedidos, total, pagina }`, em que `total` é o número de pedidos que atendem aos filtros,
somando todas as páginas. Valores inválidos devolvem `400 PAGINACAO_INVALIDA`.
`POST /pedidos/{id}/cancelar` cancela um pedido que ainda não foi enviado (`409
PEDIDO_JA_ENVIADO` se já foi), com um `motivo` opcional. Um pedido já cancelado recusa novo
cancelamento com `409 PEDIDO_JA_CANCELADO`.

## Pagar

`POST /pedidos/{id}/pagamento` marca como `pago` um pedido em `pendente` e grava `pagoEm`
(data e hora, ISO 8601) no pedido. Em qualquer outro status devolve `409 PEDIDO_NAO_PAGAVEL`; pedido
inexistente devolve `404 PEDIDO_NAO_ENCONTRADO`.

## Endpoints

| Método | Caminho | O que faz |
| --- | --- | --- |
| GET | `/produtos` | Lista os produtos |
| GET | `/produtos/{id}` | Devolve um produto; `404` com `PRODUTO_NAO_ENCONTRADO` se não existir |
| GET | `/pedidos` | Lista os pedidos, com filtros `status` e `transportadora` e paginação `pagina` e `porPagina` |
| POST | `/pedidos` | Cria um pedido, com `cupom` opcional, e cota o frete |
| GET | `/pedidos/{id}` | Um pedido |
| POST | `/pedidos/{id}/pagamento` | Marca um pedido pendente como pago |
| POST | `/pedidos/{id}/cancelar` | Cancela um pedido |
