# Plano de implementação: Confirmar consulta

**Spec**: `specs/003-confirmar-consulta/spec.md`

## Resumo

Nova rota que faz a transição `agendada` → `confirmada` em memória.

## Contexto técnico

**Linguagem/versão**: Node 22 (ESM) | **Dependências**: nenhuma | **Armazenamento**: memória
**Testes**: `node --test` | **Restrições**: sem dependências externas

## Estrutura

- `src/app.js`: rota `POST /consultas/{id}/confirmacao` em `rotear`.
- `test/api.test.js`: testes da confirmação.
- `specs/001-agenda-consultas/spec.md`: entidade Consulta e FR-006 atualizados.

## Contrato

- `POST /consultas/{id}/confirmacao` → `200` consulta com `status: "confirmada"` | `404 CONSULTA_NAO_ENCONTRADA` | `409 CONSULTA_NAO_CONFIRMAVEL` | `400 DADOS_INVALIDOS` (corpo presente que não é objeto JSON).
