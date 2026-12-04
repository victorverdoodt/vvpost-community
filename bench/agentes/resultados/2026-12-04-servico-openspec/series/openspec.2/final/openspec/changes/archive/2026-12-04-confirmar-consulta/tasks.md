# Tasks

## 1. Regras da agenda

- [x] 1.1 Em `src/agenda.js`, criar `confirmar(id)`: `404 CONSULTA_NAO_ENCONTRADA` se não existir, `409 CONSULTA_NAO_CONFIRMAVEL` se o status não for `agendada`, senão `status` `confirmada`; cobrir em `test/agenda.test.js` (confirmar, já confirmada, cancelada sem alterar, inexistente, cancelar confirmada, horário de confirmada continua ocupado)

## 2. Camada HTTP

- [x] 2.1 Em `src/app.js`, rotear `POST /consultas/{id}/confirmacao` para `agenda.confirmar` com `200`, e cobrir em `test/api.test.js` (200, 409, 404, `GET` posterior) e rodar `npm test`

## Workflow follow-up

- Arquivar a mudança com `openspec-archive-change` e verificar que `openspec/specs/consultas/spec.md` tem o requisito "Confirmar consulta".
