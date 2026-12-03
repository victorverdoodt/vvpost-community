# Mudanças que quebram compatibilidade (1.3.0 → 2.0.0)

A versão 2.0.0 da Loja API reúne as mudanças abaixo. Quem integra com a 1.3.0 precisa ajustar o cliente.

## Contrato

| Mudança | Antes (1.3.0) | Agora (2.0.0) |
| --- | --- | --- |
| CEP do pedido | campo `cep` na criação e no pedido devolvido | `cepDestino`, na criação e no pedido |
| Status inicial do pedido | `aguardando_pagamento` | `pendente` (também no filtro `GET /pedidos?status=`) |
| Cancelamento | `POST /pedidos/{id}/cancelamento` | `POST /pedidos/{id}/cancelar` |
| Peso do produto | `pesoGramas` em `GET /produtos` e `GET /produtos/{id}` | removido: o peso é interno e só o frete o usa |
| Transportadora | `transnorte` ou `entregaja` (reserva) | só `transnorte`; a EntregaJá foi removida e o contrato acabou |
| Lista de pedidos | devolve todos os pedidos | paginada: `pagina` (padrão 1) e `porPagina` (padrão 20, máximo 100); resposta `{ pedidos, total, pagina }` |

## Comportamento

- **Peso máximo:** pedido com peso total acima de 30.000 g é recusado com `422 PESO_EXCEDIDO`, antes da cotação.
- **Frete grátis:** com subtotal de R$ 300,00 (30.000 centavos) ou mais, antes do desconto, `freteCentavos` é 0 e `freteGratis` é `true`; o `totalCentavos` muda para esses pedidos.
- **Cancelar duas vezes:** cancelar um pedido já cancelado responde `409 PEDIDO_JA_CANCELADO`.
- **Validação da lista:** `transportadora` diferente de `transnorte` responde `400 TRANSPORTADORA_INVALIDA`; `pagina` ou `porPagina` que não sejam inteiros maiores que zero respondem `400 PAGINACAO_INVALIDA`.
- **Erros de validação:** `400 ITENS_OBRIGATORIOS` e `400 CEP_INVALIDO` passam a trazer `erro.campo` (aditivo).

## Novidades compatíveis

`GET /produtos/{id}`, `POST /pedidos/{id}/pagamento` (grava `pagoEm`), cupom `PRIMEIRA` (`descontoCentavos`), filtro `transportadora` e `freteGratis`.
