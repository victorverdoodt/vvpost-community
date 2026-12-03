# Plano de implementação: Expediente da clínica

**Spec**: `specs/004-expediente-clinica/spec.md`

## Resumo

Verificação do expediente em `criarConsulta`, calculada em minutos desde a meia-noite de Brasília (UTC-03:00 fixo).

## Contexto técnico

**Linguagem/versão**: Node 22 (ESM) | **Dependências**: nenhuma | **Armazenamento**: memória
**Testes**: `node --test` | **Restrições**: sem dependências externas

## Estrutura

- `src/app.js`: `dentroDoExpediente` e a verificação entre o `404` e o conflito.
- `test/api.test.js`: teste do expediente; testes de listagem ajustados para horários dentro dele.
- `specs/001-agenda-consultas/spec.md`: FR-003 atualizado.

## Contrato

- `POST /consultas` → também `422 FORA_DO_EXPEDIENTE`.
