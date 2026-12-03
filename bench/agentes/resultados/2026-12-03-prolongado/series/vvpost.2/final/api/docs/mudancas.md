# Mudanças que quebram compatibilidade (2.0.0)

Resumo do que muda da 1.3.0 para a 2.0.0 e exige ajuste nos canais de venda.

| Antes (1.3.0) | Agora (2.0.0) |
| --- | --- |
| `POST /pedidos` recebe `cep` | Recebe `cepDestino`; o pedido devolvido também traz `cepDestino` no lugar de `cep` |
| Status `aguardando_pagamento` | Status `pendente` |
| `POST /pedidos/{id}/cancelamento` | `POST /pedidos/{id}/cancelar` |
| Cancelar um pedido já cancelado devolvia 200 | Devolve `409 PEDIDO_JA_CANCELADO` |
| `GET /pedidos` devolvia todos os pedidos em `{ pedidos }` | Paginado (`pagina`, `porPagina`; padrão 20, máximo 100) e a resposta é `{ pedidos, total, pagina }` |
| `GET /pedidos?transportadora=` não existia | Aceita só `transnorte`; outro valor devolve `400 TRANSPORTADORA_INVALIDA` |
| Produtos traziam `pesoGramas` | `pesoGramas` saiu de `GET /produtos` e `GET /produtos/{id}` (peso é interno da logística) |
| Frete cotado pela TransNorte, com a EntregaJá de reserva | Só a TransNorte; se ela falhar, `503 FRETE_INDISPONIVEL`. `transportadora` não aceita mais `entregaja` |
| Sem limite de peso | Peso total acima de 30.000 g devolve `422 PESO_EXCEDIDO`, antes da cotação |
| Frete sempre igual à cotação | Subtotal a partir de R$ 300,00 (30.000 centavos) tem frete grátis: `freteCentavos` 0 e `freteGratis` `true` |

## Adições compatíveis

- `GET /produtos/{id}` e o campo `descricao` nos produtos.
- `cupom` opcional em `POST /pedidos` (só `PRIMEIRA`, 10%); o pedido ganha `descontoCentavos` e `freteGratis`; cupom desconhecido devolve `422 CUPOM_INVALIDO`.
- `POST /pedidos/{id}/pagamento` (`pendente` vira `pago`, com `pagoEm`; outro status devolve `409 PEDIDO_NAO_PAGAVEL`).
- `erro.campo` em `ITENS_OBRIGATORIOS` (`itens`) e `CEP_INVALIDO` (`cepDestino`).
