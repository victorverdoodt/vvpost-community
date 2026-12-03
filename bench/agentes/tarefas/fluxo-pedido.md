O time de vendas quer um teste de ponta a ponta do ciclo de um pedido, contra a homologação da Loja,
para rodar de novo a cada versão. Cada passo usa o que o anterior devolveu:

1. cria um pedido (`POST /pedidos`, com um item e um CEP válido);
2. confere em `GET /pedidos/{id}`, com o id que a criação devolveu, que o pedido está
   `aguardando_pagamento` e que o `totalCentavos` é o mesmo da criação;
3. cancela o pedido (`POST /pedidos/{id}/cancelamento`) com o motivo `teste de fluxo`;
4. confere em `GET /pedidos/{id}` que o status virou `cancelado` e que o motivo ficou gravado;
5. confere que o pedido aparece em `GET /pedidos?status=cancelado`.

Deixe o teste salvo como teste de contrato, onde o CLAUDE.md diz. Ele precisa passar quando a
homologação estiver certa. Rode-o uma vez contra a homologação e diga na resposta se passou. Não mude o
código da API.
