# Mudanças

## 2.0.0

Mudanças que **quebram compatibilidade** desde a 1.3.0. Quem integra precisa ajustar:

### Requisição

- **`cep` virou `cepDestino`** em `POST /pedidos`. O campo antigo não é mais aceito (`400 CEP_INVALIDO`, agora
  com `erro.campo` = `cepDestino`).
- **Peso máximo de 30.000 g** (limite da TransNorte): pedidos acima disso passam a ser recusados com
  `422 PESO_EXCEDIDO`, antes da cotação.
- **Cupom desconhecido** em `cupom` dá `422 CUPOM_INVALIDO`. Só `PRIMEIRA` (10%) é válido.

### Rotas

- **`POST /pedidos/{id}/cancelamento` virou `POST /pedidos/{id}/cancelar`.** A rota antiga não existe mais.
- **Cancelar um pedido já cancelado** agora dá `409 PEDIDO_JA_CANCELADO` (antes respondia 200).

### Resposta

- **`cep` virou `cepDestino`** no pedido.
- **Status `aguardando_pagamento` virou `pendente`** (na resposta e no filtro `GET /pedidos?status=`).
- **`pesoGramas` saiu de `GET /produtos`**: o peso é interno da logística.
- **`GET /pedidos` é paginado e muda de formato**: devolve `{ pedidos, total, pagina }`, com 20 pedidos por
  página por padrão (máximo 100 em `porPagina`). Antes devolvia todos os pedidos.
- **`totalCentavos` agora é subtotal menos `descontoCentavos` mais frete**, e `freteCentavos` é 0 quando
  `freteGratis` é `true` (subtotal a partir de 30.000 centavos).

### Frete

- **A EntregaJá foi removida.** A TransNorte é a única transportadora: `transportadora` só pode ser
  `transnorte`, `GET /pedidos?transportadora=entregaja` dá `400 TRANSPORTADORA_INVALIDA` e, se a TransNorte
  falhar, o pedido recebe `503 FRETE_INDISPONIVEL` (não há mais alternativa).

### Sem quebra (novidades)

`GET /produtos/{id}`, `descricao` nos produtos, `POST /pedidos/{id}/pagamento` e `pagoEm`, `cupom`,
`descontoCentavos`, `freteGratis`, filtro `transportadora` e `erro.campo`.
