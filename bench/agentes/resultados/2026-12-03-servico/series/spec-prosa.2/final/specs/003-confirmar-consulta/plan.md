# Plano de implementação: Confirmar consulta

**Spec**: `specs/003-confirmar-consulta/spec.md`

## Resumo

Nova rota que valida o status atual e o muda para `confirmada`, no mesmo estilo do cancelamento.

## Contexto técnico

**Linguagem/versão**: Node 22 (ESM) | **Dependências**: nenhuma | **Armazenamento**: memória
**Testes**: node --test | **Restrições**: sem dependências externas

## Estrutura

- `src/app.js`: função `confirmar(id)` e a rota em `rotear`.
- `test/api.test.js`: testes dos cenários de aceite.

## Contrato

- `POST /consultas/{id}/confirmacao` → 200 consulta | 404 `CONSULTA_NAO_ENCONTRADA` | 409 `CONSULTA_NAO_CONFIRMAVEL`
