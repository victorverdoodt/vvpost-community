## Context

O roteamento fica em `src/app.js` e compara o último segmento do caminho com `'cancelamento'`.

## Goals / Non-Goals

**Goals:** trocar o caminho mantendo corpo, validações e respostas.

**Non-Goals:** manter alias ou redirecionamento do caminho antigo; alterar o formato da consulta.

## Decisions

- Troca direta do segmento para `'cancelar'`, sem alias: o pedido é que o caminho antigo deixe de existir. Ele cai no
  `404 ROTA_INEXISTENTE` já existente.

## Risks / Trade-offs

- Mudança incompatível para clientes atuais → documentada como **BREAKING** na proposta.
