# Plano de implementação: Renomear o cancelamento para `/cancelar`

**Spec**: `specs/005-renomear-cancelamento/spec.md`

## Resumo

Trocar o segmento de rota `cancelamento` por `cancelar` no roteador; a lógica não muda.

## Contexto técnico

**Linguagem/versão**: Node 22 (ESM) | **Dependências**: nenhuma | **Armazenamento**: memória
**Testes**: `node --test` | **Restrições**: sem dependências externas

## Estrutura

- `src/app.js`: rota `cancelar`.
- `test/api.test.js`: testes usam `/cancelar`; o caminho antigo devolve `404`.
- `specs/001-agenda-consultas/spec.md` e `plan.md`: caminho atualizado (FR-006 e contrato).

## Contrato

- `POST /consultas/{id}/cancelar` → mesmo contrato do antigo `/cancelamento`.
- `POST /consultas/{id}/cancelamento` → `404 ROTA_INEXISTENTE`.
