# Mudanças

## 2.0.0

Mudanças que **quebram compatibilidade** desde a 1.3.0. Quem integra com a Loja API precisa ajustar:

- **`cep` virou `cepDestino`**, na criação do pedido (`POST /pedidos`) e no `Pedido` devolvido. Quem manda `cep` recebe 400 `CEP_INVALIDO`.
- **Status `aguardando_pagamento` virou `pendente`**, também no filtro `status` de `GET /pedidos`.
- **`POST /pedidos/{id}/cancelamento` virou `POST /pedidos/{id}/cancelar`.** A rota antiga não existe mais.
- **Cancelar um pedido já cancelado devolve 409 `PEDIDO_JA_CANCELADO`.** Antes devolvia 200.
- **`pesoGramas` saiu do `Produto`**, em `GET /produtos` e `GET /produtos/{id}`. O peso passou a ser interno.
- **`GET /pedidos` é paginado e muda o formato da resposta.** Devolve `pedidos`, `total` e `pagina`, com 20 pedidos por página por padrão (máximo de 100 em `porPagina`). `pagina` ou `porPagina` inválido devolve 400 `PAGINACAO_INVALIDA`.
- **A EntregaJá foi removida.** A TransNorte é a única transportadora, e `transportadora` só pode ser `transnorte`. Se a TransNorte falhar, a criação do pedido devolve 503 `FRETE_INDISPONIVEL`, sem alternativa.
- **Pedidos com peso total acima de 30.000 g devolvem 422 `PESO_EXCEDIDO`**, sem cotar o frete (limite da TransNorte).
- **`Produto` exige `descricao`** e **`Pedido` traz novos campos obrigatórios**: `descontoCentavos` e `freteGratis`. O `totalCentavos` agora é subtotal menos desconto mais frete.
- **Pedidos com subtotal a partir de 30.000 centavos têm frete grátis**: `freteCentavos` é 0 e `freteGratis` é `true`. O valor de `freteCentavos` mudou para esses pedidos.

Também entraram, sem quebrar nada: `GET /produtos/{id}`, `POST /pedidos/{id}/pagamento`, o cupom `PRIMEIRA`, o filtro `transportadora` em `GET /pedidos` e o campo `erro.campo` em `ITENS_OBRIGATORIOS` e `CEP_INVALIDO`.
