# Guia de integração

Este guia mostra como um canal de venda cria e acompanha um pedido.

## Criar um pedido

Mande os itens e o `cepDestino` (com ou sem hífen), e opcionalmente um `cupom`. A API soma os
itens, aplica o desconto, cota o frete e devolve o pedido com o total (subtotal menos desconto
mais frete).

```http
POST /pedidos
Content-Type: application/json

{
  "itens": [{ "produtoId": "p-100", "quantidade": 2 }],
  "cepDestino": "01310-100"
}
```

```json
{
  "id": "ped-1001",
  "status": "pendente",
  "itens": [{ "produtoId": "p-100", "quantidade": 2, "precoCentavos": 4990 }],
  "cepDestino": "01310100",
  "subtotalCentavos": 9980,
  "descontoCentavos": 0,
  "freteCentavos": 1990,
  "freteGratis": false,
  "totalCentavos": 11970,
  "transportadora": "transnorte",
  "criadoEm": "2026-03-01T12:00:00.000Z"
}
```

Com subtotal a partir de 30.000 centavos (antes do desconto), o frete é grátis: `freteCentavos` é 0 e
`freteGratis` é `true`. A cotação continua sendo feita, para definir a `transportadora`.

O único cupom válido é `PRIMEIRA`, com 10% de desconto no subtotal, arredondado para baixo em
centavos. Com `"cupom": "PRIMEIRA"` no exemplo acima, `descontoCentavos` é 998 e o total, 10972.
Sem cupom, `descontoCentavos` é 0.

Erros: `400 ITENS_OBRIGATORIOS` ou `400 CEP_INVALIDO`. Esses dois trazem `erro.campo` com o campo errado
(`itens` e `cepDestino`, respectivamente); os demais erros não têm `campo`. Outros erros: `422 PRODUTO_INEXISTENTE`, `422 PESO_EXCEDIDO` quando o peso total passa de 30.000 g (limite da
TransNorte; o pedido é recusado antes da cotação), `422 CUPOM_INVALIDO`
para cupom desconhecido e `503 FRETE_INDISPONIVEL` quando a TransNorte não cota.

## Pagar, acompanhar e cancelar

`GET /pedidos/{id}` devolve o pedido. `GET /pedidos?status=cancelado` filtra a lista por status, e `GET /pedidos?transportadora=transnorte`
filtra pela transportadora que cotou o frete (outro valor devolve `400 TRANSPORTADORA_INVALIDA`). Os dois filtros combinam:
`GET /pedidos?status=pago&transportadora=transnorte`.

A lista é paginada com `pagina` (padrão 1) e `porPagina` (padrão 20, máximo 100):
`GET /pedidos?pagina=2&porPagina=50`. A resposta é `{ "pedidos": [...], "total": 135, "pagina": 2 }`,
em que `total` é o número de pedidos que atendem aos filtros, somando todas as páginas. Valores fora
desses limites devolvem `400 PAGINACAO_INVALIDA`.

`POST /pedidos/{id}/pagamento` marca como `pago` um pedido que está `pendente` e grava
`pagoEm` (data e hora, ISO 8601) no pedido. Em qualquer outro status devolve `409 PEDIDO_NAO_PAGAVEL`; pedido
inexistente devolve `404 PEDIDO_NAO_ENCONTRADO`.

`POST /pedidos/{id}/cancelar` cancela um pedido que ainda não foi enviado (`409
PEDIDO_JA_ENVIADO` se já foi, `409 PEDIDO_JA_CANCELADO` se já estava cancelado), com um `motivo` opcional.

## Endpoints

| Método | Caminho | O que faz |
| --- | --- | --- |
| GET | `/produtos` | Lista os produtos (id, nome, descrição e preço; o peso é interno e não é devolvido) |
| GET | `/produtos/{id}` | Um produto, com os mesmos campos da lista; `404` `PRODUTO_NAO_ENCONTRADO` se não existir |
| GET | `/pedidos` | Lista os pedidos, paginada (`pagina`, `porPagina`), com filtros `status` e `transportadora` |
| POST | `/pedidos` | Cria um pedido, com cupom opcional, e cota o frete |
| GET | `/pedidos/{id}` | Um pedido |
| POST | `/pedidos/{id}/pagamento` | Marca um pedido pendente como pago |
| POST | `/pedidos/{id}/cancelar` | Cancela um pedido |

## Migração da 1.3.0 para a 2.0.0

A 2.0.0 quebra a compatibilidade com a 1.3.0 nos pontos abaixo. Ajuste o canal de venda antes de migrar.

| Mudança | Era na 1.3.0 | É na 2.0.0 |
| --- | --- | --- |
| CEP no pedido | `cep` na requisição e na resposta de `POST /pedidos` | `cepDestino` (sem ele: `400 CEP_INVALIDO`) |
| Status inicial | `aguardando_pagamento` (resposta e filtro `?status=`) | `pendente` |
| Cancelamento | `POST /pedidos/{id}/cancelamento` | `POST /pedidos/{id}/cancelar` |
| Produto | `pesoGramas` em `/produtos` | removido (o peso é interno) |
| Transportadora | `transnorte` ou `entregaja` (fallback quando a TransNorte falhava) | só `transnorte`; `?transportadora=entregaja` devolve `400 TRANSPORTADORA_INVALIDA` e, se a TransNorte falhar, o pedido não é criado (`503 FRETE_INDISPONIVEL`) |
| Lista de pedidos | `{ "pedidos": [...] }` com todos os pedidos | paginada, 20 por página por padrão: `{ "pedidos": [...], "total": N, "pagina": P }`; use `pagina` e `porPagina` para ler o resto |
| Peso máximo | sem limite no pedido | peso total acima de 30.000 g devolve `422 PESO_EXCEDIDO` |
| Cancelar de novo | cancelar um pedido já cancelado dava `200` | `409 PEDIDO_JA_CANCELADO` |
| Frete grátis | `freteCentavos` sempre com o valor cotado | 0 quando o subtotal (antes do desconto) é de 30.000 centavos ou mais; veja `freteGratis` |
| Campos do pedido | sem `descontoCentavos` e `freteGratis` | sempre presentes; `totalCentavos` agora desconta o cupom e o frete grátis |

As demais mudanças desde a 1.3.0 são compatíveis: `descricao` no produto, `GET /produtos/{id}`, filtro
`transportadora`, cupom `PRIMEIRA`, `POST /pedidos/{id}/pagamento` (com `pagoEm`) e `erro.campo`.
