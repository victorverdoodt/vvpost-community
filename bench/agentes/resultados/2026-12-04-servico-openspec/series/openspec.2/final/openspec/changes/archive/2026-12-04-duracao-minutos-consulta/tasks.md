## 1. Renomear e validar a duração

- [x] 1.1 Em `src/agenda.js`, trocar `duracaoMin` por `duracaoMinutos` (entrada, consulta guardada, cálculo de intervalo e expediente), com padrão 30. Verificar: `npm test` com as respostas de `POST`, `GET`, confirmação e cancelamento trazendo `duracaoMinutos` e sem `duracaoMin`.
- [x] 1.2 Validar que `duracaoMinutos`, se informado, seja 15, 30 ou 60, e lançar `400 DURACAO_INVALIDA` para qualquer outro valor (0, 45, 1.5, `"30"`, `null`). Verificar: testes em `test/agenda.test.js` e `test/api.test.js` cobrindo cada valor inválido e os três válidos, e a ausência do campo resultando em 30.
- [x] 1.3 Conferir em `src/app.js` que o corpo é repassado sem referência ao nome antigo. Verificar: `grep -rn duracaoMin src` sem ocorrências.

## 2. Ajustar os testes existentes

- [x] 2.1 Atualizar os testes que usavam `duracaoMin` (45, 600, 1440, 0, 2.5) para `duracaoMinutos` com valores aceitos ou com o novo erro, mantendo a cobertura de expediente (por exemplo, 60 minutos às 17:30) e de conflito. Verificar: `npm test` passa e `grep -rn duracaoMin test` não encontra o nome antigo, exceto em teste que prove que o campo devolvido não o contém.

## Workflow follow-up

- Aplicar com `openspec-apply-change`, depois arquivar com `openspec-archive-change` para atualizar `openspec/specs/consultas/spec.md`.
