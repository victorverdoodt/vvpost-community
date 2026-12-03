# Plano de implementação: Confirmar consulta

**Spec**: `specs/003-confirmar-consulta/spec.md`

## Resumo

Nova rota que troca o `status` de `agendada` para `confirmada`, reaproveitando `buscar` e `ErroApi`.

## Contexto técnico

**Linguagem/versão**: Node 22 | **Dependências**: nenhuma | **Armazenamento**: memória
**Testes**: `node --test` | **Restrições**: sem dependências externas

## Estrutura

- `src/app.js`: função `confirmar(id)` e rota `POST /consultas/{id}/confirmacao`.
- `test/api.test.js`: teste dos cenários.
- `specs/001-agenda-consultas/spec.md`: entidade Consulta atualizada com a nova situação.

## Contrato

`POST /consultas/{id}/confirmacao` (sem corpo) → `200` consulta com `status: "confirmada"`. Erros: `404 CONSULTA_NAO_ENCONTRADA`, `409 CONSULTA_NAO_CONFIRMAVEL` (status diferente de `agendada`).
