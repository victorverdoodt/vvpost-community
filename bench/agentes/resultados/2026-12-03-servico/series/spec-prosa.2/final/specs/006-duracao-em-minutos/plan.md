# Plano de implementação: Duração em minutos

**Spec**: `specs/006-duracao-em-minutos/spec.md`

## Resumo

Renomeia o campo e restringe os valores a uma lista fixa, com erro próprio.

## Contexto técnico

**Linguagem/versão**: Node 22 (ESM) | **Dependências**: nenhuma | **Armazenamento**: memória
**Testes**: node --test | **Restrições**: sem dependências externas

## Estrutura

- `src/app.js`: `DURACOES = [15, 30, 60]` e a validação em `criar`.
- `test/api.test.js`: testes com `duracaoMinutos` e `DURACAO_INVALIDA`.

## Contrato

- `POST /consultas` `{ ..., duracaoMinutos? }` → 201 consulta com `duracaoMinutos` | 400 `DURACAO_INVALIDA` | 400 `DADOS_INVALIDOS` (inclui `duracaoMin` presente)
