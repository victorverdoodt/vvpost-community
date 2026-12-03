# Tarefas: `duracaoMinutos` restrita a 15, 30 ou 60

**Entrada**: `spec.md` e `plan.md` de `specs/006-duracao-minutos/`

## Formato: `[ID] [P?] Descrição`

- **[P]**: pode rodar em paralelo (arquivos diferentes)

## Fase 1: Base

- [x] T001 Atualizar as specs 001, 002 e 004 com o novo nome e a nova regra

## Fase 2: História 1 (P1)

- [x] T002 [P] Testes de `duracaoMinutos` (padrão, 15/60, inválidos, `duracaoMin` antigo) em `test/api.test.js`
- [x] T003 Renomear e validar em `src/app.js`

## Fase final: Acabamento

- [x] T004 Conferir os cenários de aceite da spec (`npm test`)
