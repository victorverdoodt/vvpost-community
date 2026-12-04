## Why

Hoje uma consulta nasce `agendada` e só pode virar `cancelada`. A clínica precisa registrar que o paciente confirmou
presença, para distinguir consultas confirmadas das que ainda aguardam retorno.

## What Changes

- Novo endpoint `POST /consultas/{id}/confirmacao`, que muda o `status` da consulta de `agendada` para `confirmada`.
- Uma consulta que não esteja `agendada` (já `confirmada` ou `cancelada`) não pode ser confirmada e resulta em
  `409 CONSULTA_NAO_CONFIRMAVEL`.
- Um id inexistente resulta em `404 CONSULTA_NAO_ENCONTRADA`, como nas demais rotas da consulta.

## Capabilities

### New Capabilities

Nenhuma.

### Modified Capabilities

- `consultas`: novo requisito para confirmar consulta; o status `confirmada` passa a existir.

## Impact

- `src/agenda.js`: nova regra `confirmar(id)`.
- `src/app.js`: nova rota `POST /consultas/{id}/confirmacao`.
- `test/agenda.test.js` e `test/api.test.js`: testes da confirmação.
- Uma consulta `confirmada` continua ocupando o horário do profissional (só a `cancelada` libera), sem mudança no
  requisito de conflito de horário. Cancelar uma consulta `confirmada` continua permitido.
