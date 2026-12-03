---
name: vvpost-montar-projeto
description: "Monta do zero o projeto do VVPost de uma API a partir de specs OpenAPI ou coleção do Postman: importa, escreve os testes de contrato e a página de visão geral. Use quando o projeto ainda não tem a API."
---

# Montar o projeto a partir das specs

Ferramentas: import_openapi, import_postman, edit_project, execute_dry_run, write_docs_page. Chame direto nas formas abaixo (argumento errado: o erro traz o formato); se o seu agente carrega definições sob demanda, carregue estas de uma vez.

1. **Não leia as specs nem a coleção antes**: o import lê. `import_openapi { locations: ["../entrada/a.yaml", ...], detach: true, apply: true, derive: "<ambiente>" }`
   numa chamada só (`detach`: o projeto não depende da pasta de entrada). Postman: `import_postman { collection: "../entrada/x.json", apply: true, derive: "<ambiente>" }`.
2. O ambiente já existe: deixe a base `{{VAR}}` e a auth do ambiente; não escreva host nem chave.
3. `derive` já gravou os cenários que a spec permite afirmar e passam (`derived.written`). Escreva só os `derived.gaps` (e veja `failed`):
   **um** `edit_project` com um `upsertScenario` por caso (formato na resposta do import; não chame `get_schema`).
   Caso de sucesso: status e `{ target: "body", operator: "matchesExample" }` (pega campo renomeado e formato de item de lista);
   exemplo sem schema (Postman): `matchesSchema` com o formato do corpo salvo, como o derive faz.
   Caso de erro: status e o código do erro. O endpoint com auth já tem o `$sem-credencial`.
4. Rode todos de uma vez: `execute_dry_run { connectorId, environmentIds }`. Só as falhas vêm detalhadas; corrija só elas.
5. Página: `write_docs_page` com `{{> endpoint <conector>/<endpoint>}}` no lugar de copiar a API. Leia o código só para regra de negócio.
6. Não chame `export_docs` (só com `stalePdf`) nem `list_projects`.
7. Não mexa no código da aplicação (nem em comentário): o setup é só documentação e testes.
