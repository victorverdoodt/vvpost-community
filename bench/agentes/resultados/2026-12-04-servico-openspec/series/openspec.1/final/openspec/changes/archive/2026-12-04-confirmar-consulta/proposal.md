# Proposal

## Why

Hoje toda consulta nasce `agendada` e só pode ir para `cancelada`. A clínica precisa registrar que o paciente confirmou presença, para distinguir consultas confirmadas das que ainda aguardam confirmação.

## What Changes

- Novo endpoint `POST /consultas/{id}/confirmacao`, que muda o `status` da consulta de `agendada` para `confirmada` e devolve a consulta.
- Só uma consulta `agendada` pode ser confirmada. Consulta `confirmada` ou `cancelada` resulta em `409 CONSULTA_NAO_CONFIRMAVEL`.
- Id inexistente resulta em `404 CONSULTA_NAO_ENCONTRADA`, como nas demais rotas.
- Sem mudança de comportamento nas rotas existentes: uma consulta `confirmada` continua bloqueando o horário do profissional (só a cancelada libera) e continua podendo ser cancelada.

## Capabilities

### New Capabilities

### Modified Capabilities
- `consultas`: novo requisito de confirmação de consulta.

## Impact

- Código: `src/agenda.js` (nova operação `confirmar`) e `src/servidor.js` (nova rota).
- Testes: `test/consultas.test.js`.
- API: um endpoint novo, aditivo; nenhum cliente existente é afetado.
