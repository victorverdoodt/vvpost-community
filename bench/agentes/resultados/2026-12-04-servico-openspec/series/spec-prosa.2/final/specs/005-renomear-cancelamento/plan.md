# Plano de implementação: Renomear a rota de cancelamento

**Spec**: `specs/005-renomear-cancelamento/spec.md`

## Resumo

Troca o caminho da rota de cancelamento de `/cancelamento` para `/cancelar`, sem mudar o comportamento.

## Contexto técnico

**Linguagem/versão**: Node 22 | **Dependências**: nenhuma | **Armazenamento**: memória
**Testes**: `node --test` | **Restrições**: sem dependências externas

## Estrutura

- `src/app.js`: padrão da rota em `rotear`.
- `test/api.test.js`: testes usam o novo caminho; o antigo vira `ROTA_INEXISTENTE`.
- `specs/001-agenda-consultas/`: atualizada com o novo caminho.

## Contrato

- `POST /consultas/{id}/cancelar` `{ motivo? }` → `200` consulta; `404 CONSULTA_NAO_ENCONTRADA`, `409 CONSULTA_JA_CANCELADA` (igual ao antigo `/cancelamento`).
- `POST /consultas/{id}/cancelamento` → `404 ROTA_INEXISTENTE`.
