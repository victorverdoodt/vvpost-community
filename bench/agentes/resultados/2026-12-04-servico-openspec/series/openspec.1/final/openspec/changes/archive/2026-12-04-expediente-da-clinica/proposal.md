# Proposal

## Why

Hoje a API aceita agendar consultas em qualquer horário, inclusive de madrugada. A clínica só atende das 08:00 às 18:00 (horário de Brasília), então agendamentos fora desse intervalo são sempre erro e precisam ser recusados.

## What Changes

- `POST /consultas` passa a responder `422 FORA_DO_EXPEDIENTE` quando a consulta inteira não couber entre 08:00 e 18:00 no horário de Brasília (UTC-03:00): o `inicio` não pode ser antes das 08:00 e o fim (`inicio + duracaoMin`) não pode passar das 18:00. Terminar exatamente às 18:00 é permitido.
- O horário é sempre avaliado em Brasília, qualquer que seja o fuso informado em `inicio`.
- Uma consulta que atravesse a meia-noite também é recusada.
- A verificação vem depois da validação dos dados (400) e da existência do profissional (404), e antes do conflito de horário (409).
- Ajuste do cenário do filtro `data` em `GET /consultas`: o exemplo antigo (22:00 em Brasília) agora seria recusado no agendamento, então passa a usar um horário dentro do expediente.

## Capabilities

### New Capabilities

### Modified Capabilities
- `consultas`: novo requisito de expediente da clínica; cenário de filtro por data de "Listar consultas" ajustado.

## Impact

- Código: `src/agenda.js` (validação do expediente em `agendar`).
- Testes: `test/consultas.test.js` (novos casos e ajuste do teste de filtro por data).
- API: novo erro 422 em `POST /consultas`. Clientes que agendam fora das 08:00–18:00 passam a receber erro (mudança de comportamento intencional). Consultas já existentes não são afetadas (armazenamento em memória).
