# Plano de implementação: Duração da consulta em `duracaoMinutos`

**Spec**: `specs/006-duracao-minutos/spec.md`

## Resumo

Renomear o campo e trocar a validação de faixa por uma lista de valores aceitos em `src/agenda.js`.

## Contexto técnico

**Linguagem/versão**: Node 22 (ESM) | **Dependências**: nenhuma | **Armazenamento**: memória
**Testes**: `node --test` | **Restrições**: sem dependências externas

## Estrutura

- `src/agenda.js`: `duracaoMinutos` na entrada e na consulta; valida contra `[15, 30, 60]`.
- `test/agenda.test.js`: testes atualizados e novo teste da duração.
- `specs/001-agenda-consultas/`, `specs/002-paciente-com-telefone/` e `specs/004-expediente-da-clinica/`: atualizadas.

## Contrato

- `POST /consultas` `{ ..., duracaoMinutos? }` (15, 30 ou 60; padrão 30) → `201` consulta com `duracaoMinutos` |
  `400 DURACAO_INVALIDA` para outro valor.
