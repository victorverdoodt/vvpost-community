# Proposal

## Why

Hoje a API aceita consultas em qualquer horário, inclusive de madrugada. A clínica só atende das 08:00 às 18:00 (horário
de Brasília), então agendamentos fora desse intervalo são inválidos e precisam ser recusados.

## What Changes

- `POST /consultas` passa a recusar com `422 FORA_DO_EXPEDIENTE` a consulta que não caiba inteira entre 08:00 e 18:00 no
  horário de Brasília (UTC-03:00): o `inicio` não pode ser antes das 08:00 e o fim (`inicio + duracaoMin`) não pode
  passar das 18:00, no mesmo dia.
- Uma consulta que começa às 08:00 ou termina exatamente às 18:00 é aceita.

## Capabilities

### New Capabilities

Nenhuma.

### Modified Capabilities

- `consultas`: novo requisito de expediente para o agendamento.

## Impact

- `src/agenda.js`: nova validação em `agendar`.
- `test/agenda.test.js` e `test/api.test.js`: testes do expediente. Os testes existentes que agendam fora de 08:00–18:00
  em Brasília precisam ser ajustados.
- Consultas já criadas não são afetadas; a regra vale só para novos agendamentos.
