# Plano de implementação: Agenda de consultas

**Spec**: `specs/001-agenda-consultas/spec.md`

## Resumo

Servidor HTTP com `node:http`, roteamento manual e repositório em memória.

## Contexto técnico

**Linguagem/versão**: Node 22 (ESM) | **Dependências**: nenhuma | **Armazenamento**: memória
**Testes**: `node --test` | **Restrições**: sem dependências externas; porta em `PORT` (padrão 3000)

## Estrutura

- `src/app.js`: `criarApp()` devolve um `http.Server` com rotas, validação e dados em memória (estado por instância).
- `src/server.js`: lê `PORT` e chama `listen`.
- `test/api.test.js`: testes de ponta a ponta sobre o servidor numa porta efêmera.

## Contrato

Ver FR-001 a FR-007 da spec. Detalhes: `id` das consultas é `c-N` sequencial; `inicio` é devolvido como enviado; o dia de `data` é calculado em UTC-03:00; a listagem é ordenada pelo instante de `inicio`.
