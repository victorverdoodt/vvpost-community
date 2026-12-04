# Tarefas: Expediente da clínica

**Entrada**: `spec.md` e `plan.md` de `specs/004-expediente-da-clinica/`

## Formato: `[ID] [P?] Descrição`

- **[P]**: pode rodar em paralelo (arquivos diferentes)

## Fase 1: História 1 (P1)

- [x] T001 [P] Testes de limites do expediente, fim após 18:00 e fuso UTC em `test/api.test.js`; ajustar o teste de listagem, que usava 22:00 de Brasília
- [x] T002 Implementar a verificação em `agendar` em `src/app.js`
- [x] T003 Atualizar `specs/001-agenda-consultas/` com o `422 FORA_DO_EXPEDIENTE`

## Fase final: Acabamento

- [x] T004 Conferir os cenários de aceite da spec
