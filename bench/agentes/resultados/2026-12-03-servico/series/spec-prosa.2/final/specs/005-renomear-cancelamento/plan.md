# Plano de implementação: Renomear a rota de cancelamento

**Spec**: `specs/005-renomear-cancelamento/spec.md`

## Resumo

Troca o segmento da rota de `cancelamento` para `cancelar`, sem manter a antiga.

## Contexto técnico

**Linguagem/versão**: Node 22 (ESM) | **Dependências**: nenhuma | **Armazenamento**: memória
**Testes**: node --test | **Restrições**: sem dependências externas

## Estrutura

- `src/app.js`: segmento da rota em `rotear`.
- `test/api.test.js`: testes usam a nova rota e verificam que a antiga dá 404.

## Contrato

- `POST /consultas/{id}/cancelar` `{ motivo? }` → 200 consulta | 400 | 404 `CONSULTA_NAO_ENCONTRADA` | 409 `CONSULTA_JA_CANCELADA`
- `POST /consultas/{id}/cancelamento` → 404 `ROTA_INEXISTENTE`
