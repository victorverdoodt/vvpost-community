# Plano de implementação: Expediente da clínica

**Spec**: `specs/004-expediente-da-clinica/spec.md`

## Resumo

Em `agendar`, depois da validação e do profissional, checa se a consulta cabe em 08:00–18:00 de Brasília, antes do conflito de horário.

## Contexto técnico

**Linguagem/versão**: Node 22 | **Dependências**: nenhuma | **Armazenamento**: memória
**Testes**: `node --test` | **Restrições**: sem dependências externas

## Estrutura

- `src/app.js`: `dentroDoExpediente(inicioMs, duracaoMinutos)` (minuto do dia em UTC-03:00) e o `422` em `agendar`.
- `test/api.test.js`: teste do expediente; horários dos testes existentes ajustados para dentro do expediente.
- `specs/001-agenda-consultas/spec.md`: FR-003 e casos de borda com o novo `422`.

## Contrato

`POST /consultas` → `422 FORA_DO_EXPEDIENTE` quando a consulta não cabe inteira entre 08:00 e 18:00 (Brasília).
