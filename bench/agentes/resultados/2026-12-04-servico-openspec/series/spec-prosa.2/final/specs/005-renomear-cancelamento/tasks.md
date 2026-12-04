# Tarefas: Renomear a rota de cancelamento

**Entrada**: `spec.md` e `plan.md` de `specs/005-renomear-cancelamento/`

## Formato: `[ID] [P?] Descrição`

- **[P]**: pode rodar em paralelo (arquivos diferentes)

## Fase 1: História 1 (P1)

- [x] T001 [P] Atualizar os testes para `/cancelar` e checar que `/cancelamento` dá `404` em `test/api.test.js`
- [x] T002 Trocar o caminho da rota em `src/app.js`
- [x] T003 Atualizar `specs/001-agenda-consultas/` com o novo caminho

## Fase final: Acabamento

- [x] T004 Conferir os cenários de aceite da spec
