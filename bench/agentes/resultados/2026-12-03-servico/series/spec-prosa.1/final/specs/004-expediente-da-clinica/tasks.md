# Tarefas: Expediente da clínica

**Entrada**: `spec.md` e `plan.md` de `specs/004-expediente-da-clinica/`

## Formato: `[ID] [P?] Descrição`

- **[P]**: pode rodar em paralelo (arquivos diferentes)

## Fase 1: Base

- [x] T001 Atualizar a spec 001 (FR-003 e casos de borda com `422 FORA_DO_EXPEDIENTE`)

## Fase 2: História 1 (P1)

- [x] T002 [P] Teste dos cenários e ajuste dos horários existentes em `test/api.test.js`
- [x] T003 Implementar `dentroDoExpediente` e o `422` em `src/app.js`

## Fase final: Acabamento

- [x] T004 Conferir os cenários de aceite da spec (`npm test`)
