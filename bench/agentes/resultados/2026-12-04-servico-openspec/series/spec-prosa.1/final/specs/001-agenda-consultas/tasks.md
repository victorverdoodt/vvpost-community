# Tarefas: Agenda de consultas

**Entrada**: `spec.md` e `plan.md` de `specs/001-agenda-consultas/`

## Formato: `[ID] [P?] Descrição`

- **[P]**: pode rodar em paralelo (arquivos diferentes)

## Fase 1: Base

- [x] T001 Scripts `start` e `test` e `engines` em `package.json`
- [x] T002 Servidor, roteamento, corpo JSON e erros em `src/servidor.js`; entrada em `src/index.js`

## Fase 2: Histórias 1 a 4

- [x] T003 [P] Testes dos cenários de aceite em `test/agenda.test.js`
- [x] T004 Profissionais, validação e agendamento com conflito em `src/agenda.js`
- [x] T005 Listagem com filtros, busca por id e cancelamento em `src/agenda.js`

## Fase final: Acabamento

- [x] T006 Conferir os cenários de aceite da spec
