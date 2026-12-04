# Tarefas: Confirmar consulta

**Entrada**: `spec.md` e `plan.md` de `specs/003-confirmar-consulta/`

## Formato: `[ID] [P?] Descrição`

- **[P]**: pode rodar em paralelo (arquivos diferentes)

## Fase 1: História 1 (P1)

- [x] T001 [P] Testes dos cenários de aceite em `test/agenda.test.js`
- [x] T002 Implementar `confirmar` em `src/agenda.js`
- [x] T003 Rotear `POST /consultas/{id}/confirmacao` em `src/servidor.js`
- [x] T004 Atualizar `specs/001-agenda-consultas/` com o status `confirmada` e a rota

## Fase final: Acabamento

- [x] T005 Conferir os cenários de aceite da spec
