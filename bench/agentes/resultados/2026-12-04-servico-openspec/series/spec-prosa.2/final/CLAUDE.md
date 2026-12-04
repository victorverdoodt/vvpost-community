# Agenda API

## Desenvolvimento guiado por spec

Este repositório segue o desenvolvimento guiado por especificação (no estilo do Spec Kit): a spec é a fonte da
verdade, e o código a implementa.

1. Para cada funcionalidade ou mudança, crie `specs/NNN-nome-curto/` (NNN em sequência) com:
   - `spec.md`: o quê e por quê, no modelo de `specs/_modelos/spec.md` (histórias com cenários de aceite e
     requisitos funcionais `FR-NNN`, sem detalhe de implementação além do contrato da API);
   - `plan.md`: como, no modelo de `specs/_modelos/plan.md` (contexto técnico, estrutura, contrato);
   - `tasks.md`: as tarefas em ordem, no modelo de `specs/_modelos/tasks.md`.
2. Implemente seguindo as tarefas, com os testes (`npm test`).
3. Uma mudança que altera o que uma spec anterior diz atualiza também essa spec, para que todas continuem
   verdadeiras.
