# Loja API

## Documentação

A documentação da API fica no projeto do VVPost em `api/` (servidor MCP `vvpost`), e anda junto com
o código. O projeto ainda não tem a API: só o ambiente `homolog`.

- Os testes de unidade ficam em `test/` (`npm test`). Os testes de contrato, contra uma Loja no ar,
  são os cenários dos endpoints no projeto do VVPost (`vvpost run --workspace api --env homolog`).

## Homologação

A API de homologação da Loja é o ambiente `homolog` do projeto do VVPost: `LOJA_URL` aponta para ela,
e a chave (`LOJA_API_KEY`, no header `X-Api-Key`) já está no cofre do VVPost.

<!-- vvpost:docs -->
## Documentação (VVPost)

<!-- vvpost:edit-by-mcp -->
**Fluxos, conectores, ambientes e schemas do VVPost** (`*.obk` ou `*.vvpost.json`, os ambientes e `schemas/`) **só mudam pelo
`edit_project` do MCP**, nunca no disco (editor, `sed`, script): a edição à mão pula a validação, a revisão e o
histórico. Se nenhuma operação fizer o que precisa, avise a pessoa em vez de editar o JSON.

A documentação deste projeto é escrita no VVPost, não em arquivos .md soltos:

- **Código e documentação andam juntos.** Ao mudar o código (APIs, integrações, regras, arquitetura), atualize no
  mesmo trabalho, sem esperar pedido, o catálogo e as páginas: um `edit_project` só (tudo ou nada, sem `dryRun`),
  com `writePage` e `edits` para o texto. Siga o que a resposta de escrita apontar. Mudou o código à mão (fora do
  `replaceReferences`)? Comece pelo `sync_code` do MCP (no terminal, `vvpost sync`): ele troca nas páginas o nome
  que mudou e devolve em `pending` só o que falta, com arquivo e linha.
- Campo ou termo renomeado: comece por um `edit_project` com `replaceReferences` e `code: true` (ou `code: [arquivos]`,
  se o termo também for de outra API), que troca no código, nos testes, no README, no catálogo e nas páginas de
  uma vez; não troque antes à mão nem por script.
- As receitas do VVPost (skills) têm o passo a passo de cada mudança; outra ferramenta, só quando a resposta pedir.
- Para chamar uma API do catálogo, use o `execute_dry_run` do MCP (`request.endpointId: "<conector>.<endpoint>"` e
  `select`; o `get_api_catalog { view: "ob" }` traz o contrato no Open Backend: rotas, query, corpo, respostas e campos) ou, no terminal, o
  `vvpost call` (sozinho lista; `vvpost call <conector>.<endpoint> --env <amb> -q k=v --select campo` chama). Nunca
  `curl` ou script: a credencial sai do cofre. Conta (soma, contagem, média, por grupo) vai no `aggregate` (no
  terminal, `--count`, `--sum`, `--group-by` e `--where k=v`), que o VVPost calcula: não some de cabeça.
- Nunca escreva valores de credenciais; variáveis secretas aparecem só pelo nome.
