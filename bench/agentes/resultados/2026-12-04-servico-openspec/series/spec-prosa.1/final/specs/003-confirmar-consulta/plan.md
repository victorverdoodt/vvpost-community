# Plano de implementação: Confirmar consulta

**Spec**: `specs/003-confirmar-consulta/spec.md`

## Resumo

Nova operação `confirmar` em `src/agenda.js` e a rota `POST /consultas/{id}/confirmacao` em `src/servidor.js`.

## Contexto técnico

**Linguagem/versão**: Node 22 (ESM) | **Dependências**: nenhuma | **Armazenamento**: memória
**Testes**: `node --test` | **Restrições**: sem dependências externas

## Estrutura

- `src/agenda.js`: `confirmar(id)` muda `agendada` para `confirmada` ou lança `ErroApi`.
- `src/servidor.js`: roteia `POST /consultas/{id}/confirmacao` (sem ler o corpo).
- `test/agenda.test.js`: testes de aceite via HTTP.
- `specs/001-agenda-consultas/`: atualizada com o novo status e a nova rota.

## Contrato

- `POST /consultas/{id}/confirmacao` → `200` consulta com `status: "confirmada"` | `404 CONSULTA_NAO_ENCONTRADA` |
  `409 CONSULTA_NAO_CONFIRMAVEL` (consulta `confirmada` ou `cancelada`).
- Demais rotas: sem mudança; o `status` da consulta pode ser `confirmada`.
