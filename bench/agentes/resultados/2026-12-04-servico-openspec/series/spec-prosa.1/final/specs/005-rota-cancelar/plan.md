# Plano de implementação: Rota de cancelamento como ação

**Spec**: `specs/005-rota-cancelar/spec.md`

## Resumo

Renomear o segmento da rota de cancelamento em `src/servidor.js`; a regra de negócio não muda.

## Contexto técnico

**Linguagem/versão**: Node 22 (ESM) | **Dependências**: nenhuma | **Armazenamento**: memória
**Testes**: `node --test` | **Restrições**: sem dependências externas

## Estrutura

- `src/servidor.js`: o roteador passa a casar `cancelar` em vez de `cancelamento`.
- `test/agenda.test.js`: chamadas atualizadas e teste de que o caminho antigo dá `404`.
- `specs/001-agenda-consultas/`: atualizada com o novo caminho.

## Contrato

- `POST /consultas/{id}/cancelar` `{ motivo? }`: mesmas respostas de antes.
- `POST /consultas/{id}/cancelamento`: removida (`404 ROTA_INEXISTENTE`).
