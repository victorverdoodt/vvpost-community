# Plano de implementação: Duração da consulta em `duracaoMinutos`

**Spec**: `specs/006-duracao-minutos/spec.md`

## Resumo

Renomear o campo e validar contra a lista fixa 15, 30, 60 em `criarConsulta`.

## Contexto técnico

**Linguagem/versão**: Node 22 (ESM) | **Dependências**: nenhuma | **Armazenamento**: memória
**Testes**: `node --test` | **Restrições**: sem dependências externas

## Estrutura

- `src/app.js`: `DURACOES`, validação e uso de `duracaoMinutos` (expediente, conflito, consulta).
- `test/api.test.js`: testes usam `duracaoMinutos`; casos de duração longa ajustados aos valores aceitos.
- `specs/001-agenda-consultas`, `specs/002-paciente-telefone/plan.md` e `specs/004-expediente-clinica`: nome e regra atualizados.

## Contrato

- `POST /consultas` recebe `duracaoMinutos?` (15, 30 ou 60; padrão 30) → `201` com `duracaoMinutos` | `400 DURACAO_INVALIDA`.
- `duracaoMin` na entrada → `400 DADOS_INVALIDOS`.
