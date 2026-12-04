# Tasks

## 1. Regras da agenda

- [x] 1.1 Em `src/agenda.js`, validar o expediente em `agendar` (depois do 404 do profissional, antes do conflito) com `422 FORA_DO_EXPEDIENTE`; cobrir em `test/agenda.test.js` (dentro, antes das 08:00, termina após 18:00, limites 08:00 e 18:00, outro fuso, atravessa a meia-noite, ordem com 404 e 409) e ajustar os testes existentes que agendam fora do expediente

## 2. Camada HTTP

- [x] 2.1 Cobrir em `test/api.test.js` o `POST /consultas` com `422` e `erro.codigo` `FORA_DO_EXPEDIENTE`, e rodar `npm test`

## Workflow follow-up

- Arquivar a mudança com `openspec-archive-change` e verificar que `openspec/specs/consultas/spec.md` tem o requisito "Expediente da clínica".
