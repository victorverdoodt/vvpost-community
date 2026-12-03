# Tarefas: Rota de cancelamento como `/cancelar`

**Entrada**: `spec.md` e `plan.md` de `specs/005-rota-cancelar/`

## Formato: `[ID] [P?] Descrição`

- **[P]**: pode rodar em paralelo (arquivos diferentes)

## Fase 1: Base

- [x] T001 Atualizar as specs 001 e 003 com a nova rota

## Fase 2: História 1 (P1)

- [x] T002 [P] Testes na nova rota e da rota antiga inexistente em `test/api.test.js`
- [x] T003 Trocar a rota em `src/app.js`

## Fase final: Acabamento

- [x] T004 Conferir os cenários de aceite da spec (`npm test`)
