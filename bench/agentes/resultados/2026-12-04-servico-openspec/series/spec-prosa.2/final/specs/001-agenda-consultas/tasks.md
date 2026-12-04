# Tarefas: Agenda de consultas

**Entrada**: `spec.md` e `plan.md` de `specs/001-agenda-consultas/`

## Formato: `[ID] [P?] Descrição`

- **[P]**: pode rodar em paralelo (arquivos diferentes)

## Fase 1: Base

- [x] T001 Scripts `start` e `test` em `package.json`
- [x] T002 `src/server.js` lendo `PORT`

## Fase 2: Agendar e consultar (P1/P2)

- [x] T003 [P] Testes de profissionais, agendamento, conflito e listagem em `test/api.test.js`
- [x] T004 Implementar rotas e validação em `src/app.js`

## Fase 3: Cancelar (P2)

- [x] T005 [P] Testes de cancelamento em `test/api.test.js`
- [x] T006 Implementar o cancelamento em `src/app.js`

## Fase final: Acabamento

- [x] T007 Conferir os cenários de aceite da spec
