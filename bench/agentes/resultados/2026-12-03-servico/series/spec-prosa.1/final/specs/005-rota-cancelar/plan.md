# Plano de implementação: Rota de cancelamento como `/cancelar`

**Spec**: `specs/005-rota-cancelar/spec.md`

## Resumo

Troca o padrão da rota em `src/app.js`; nada mais muda no comportamento.

## Contexto técnico

**Linguagem/versão**: Node 22 | **Dependências**: nenhuma | **Armazenamento**: memória
**Testes**: `node --test` | **Restrições**: sem dependências externas

## Estrutura

- `src/app.js`: rota `/consultas/{id}/cancelar`.
- `test/api.test.js`: chamadas na nova rota e teste de que a antiga dá `404`.
- `specs/001-agenda-consultas`, `specs/003-confirmar-consulta`: referências à rota atualizadas.

## Contrato

`POST /consultas/{id}/cancelar` (mesmo corpo e respostas de antes). `POST /consultas/{id}/cancelamento` deixa de existir.
