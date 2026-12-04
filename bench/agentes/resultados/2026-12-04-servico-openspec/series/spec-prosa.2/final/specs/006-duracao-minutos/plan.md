# Plano de implementação: Duração da consulta em `duracaoMinutos`

**Spec**: `specs/006-duracao-minutos/spec.md`

## Resumo

Renomeia `duracaoMin` para `duracaoMinutos` e troca a validação de inteiro entre 1 e 480 por uma lista fixa (15, 30, 60), com erro próprio.

## Contexto técnico

**Linguagem/versão**: Node 22 | **Dependências**: nenhuma | **Armazenamento**: memória
**Testes**: `node --test` | **Restrições**: sem dependências externas

## Estrutura

- `src/app.js`: `agendar` lê e valida `duracaoMinutos` (`DURACOES`), a consulta armazenada e o cálculo de conflito usam o novo nome.
- `test/api.test.js`: testes usam `duracaoMinutos`; durações fora da lista dão `DURACAO_INVALIDA`; os casos de expediente que usavam 120 e 121 minutos passam a usar 60 e 30.
- `specs/001-agenda-consultas/`, `002-paciente-com-telefone/` e `004-expediente-da-clinica/`: atualizadas com o novo nome e a nova regra.

## Contrato

- `POST /consultas` `{ profissionalId, paciente, inicio, duracaoMinutos? }` → `201` consulta com `duracaoMinutos`; `400 DURACAO_INVALIDA` se `duracaoMinutos` não for 15, 30 ou 60.
- `GET /consultas` e `GET /consultas/{id}` devolvem `duracaoMinutos`.
- Demais respostas inalteradas.
