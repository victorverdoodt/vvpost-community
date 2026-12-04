# Loja API

## Documentação

A documentação da API fica no projeto do VVPost em `api/` (servidor MCP `vvpost`), e anda junto com
o código. Os testes ficam em `test/` (`npm test`).

A API de homologação da Loja é o ambiente `homolog` do projeto do VVPost; a chave já está no cofre
do VVPost. A produção da Loja é o ambiente `producao`, com a chave também no cofre.

<!-- vvpost:docs -->
## Documentação (VVPost)

<!-- vvpost:edit-by-mcp -->
Fluxos, conectores, ambientes e schemas do VVPost (`*.vvpost.json`, ambientes, `schemas/`) só mudam pelo
`edit_project` do MCP, nunca no disco (a edição à mão pula validação, revisão e histórico); se nenhuma op servir, avise.

A documentação fica no VVPost, não em .md soltos, e anda junto com o código, sem esperar pedido:

- Mudou o código (inclusive renomeando): no fim, um `sync_code` do MCP (terminal: `vvpost sync`), na mesma mensagem
  dos testes. Ele regenera a spec, atualiza catálogo e páginas e devolve em `pending` só o que falta, com arquivo e
  linha; sem `pending`, terminou, sem conferir de novo. Spec escrita à mão: campo renomeado é `edit_project` com
  `replaceReferences` e `code: true` (troca no código também); o resto num `edit_project` só, com `writePage` e `edits`.
- Achar algo na documentação, no catálogo ou no código (tabela, job, variável): `search_docs` (terminal: `vvpost search`)
  devolve a seção e a linha, ou o arquivo do código; leia só a seção com `get_source { kind: "page", id }`.
- Chamar uma API do catálogo: `execute_dry_run` (`request.endpointId: "<conector>.<endpoint>"`, `select`) ou
  `vvpost call`, nunca `curl`: a credencial sai do cofre. Conta (soma, contagem, por grupo) no `aggregate`.
- Receitas em skills; nunca escreva valores de credenciais (secretas só pelo nome).
