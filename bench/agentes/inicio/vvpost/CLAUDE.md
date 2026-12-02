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
**Fluxos, conectores, ambientes e schemas do VVPost** (`*.flow.vvpost.json`, `*.connector.vvpost.json`, os ambientes e
`schemas/`) **só mudam pelas ferramentas do MCP**: `edit_project` (`patchFlow`, `upsertFlowNode`, `setFlowEdges`,
`setFlowDependsOn`, `upsertFlowCase`, `patchConnector`, `setVariable`...). Nunca edite esses arquivos no disco (editor,
`sed`, script ou a ferramenta de escrever arquivo): a edição à mão pula a validação, a revisão de auth e de código e o
histórico, e o app a acusa. Se nenhuma operação fizer o que precisa, avise a pessoa em vez de editar o JSON.

A documentação deste projeto é escrita no VVPost, não em arquivos .md soltos:

- **Código e documentação andam juntos.** Ao mudar o código (APIs, integrações, regras, arquitetura),
  atualize no mesmo trabalho, sem esperar pedido, o projeto no VVPost: o catálogo (`edit_project`), as
  páginas que descrevem o que mudou (`write_docs_page` com `edits`) e o PDF (`export_docs`), quando
  a resposta de escrita trouxer `stalePdf` (sem ele, não exporte). As respostas de escrita dizem o que ficou para trás (`documentErrors`).
- Pelo MCP do VVPost: `get_docs_project` para ler, `save_docs_project` (com `template`, ex.: `builtin:c4`) para o
  documento e o modelo, `write_docs_page` para páginas em `docs/` incluídas com `{{> include docs/pagina.md}}`,
  e `generate_docs` com `outline: true` para ver a estrutura.
- Uma mudança de API é um `edit_project` só, tudo ou nada: `replaceReferences` para o nome que mudou
  (catálogo, schemas e páginas), `setSchemaField` com `fillExamples: true` para um campo novo e
  `writePage` com `edits` para o texto das páginas. Não precisa de `dryRun`: com erro, nada é gravado.
- Se o catálogo segue uma spec OpenAPI gerada pelo código (conector com `source`), depois de mudar a API e
  regerar a spec rode `sync_openapi` com `apply: true` em vez de editar os endpoints à mão, e trate os `breaks`.
- Para chamar uma API do catálogo, use `execute_dry_run` com `request` (e `select` para trazer só os
  campos que interessam), em vez de `curl` ou script.
- Use as diretivas `{{> endpoint <conector>/<endpoint>}}`, `{{> connector <id>}}`, `{{> map}}`, `{{> flows}}` e
  `{{> reference}}` em vez de copiar detalhes das APIs à mão.
- O mapa do código (uma linha por área com os arquivos) entra na documentação com `{{> codemap <pasta>}}`; a cópia no
  AGENTS.md leva `<!-- vvpost:codemap <pasta> -->` logo acima das linhas, e o achado `doc-code-map` traz a linha certa.
- As respostas de escrita já conferem o documento (`documentErrors`); `vvpost docs --strict` é para o CI, não precisa rodar.
- Se a escrita devolver em `lint` achados `c4-*` ou `doc-unknown-reference`, o C4 ou um ADR ficou velho: atualize o diagrama
  (`fix_diagrams` com `apply: true`, ou o Mermaid pronto do `hint`) ou o texto na mesma mudança.
- Antes de mexer no frontend (tela, CSS, tema), leia a marca com `get_brand` e use os tokens em vez de escrever
  cores e fontes à mão; achados `brand-*` ou `tokens-*` no `lint` da escrita se corrigem na mesma mudança.
- Nunca escreva valores de credenciais; variáveis secretas aparecem só pelo nome.
