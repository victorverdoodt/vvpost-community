# Variante V2: instruções do servidor MCP na notação .obk

Experimento de eficiência do benchmark v2, feito no PC do Victor em 07/12/2026. Isto **não é código do produto**: é o
proxy MCP de teste que ficou entre o Claude Code e o `out/main/mcp.js` real (renomeado para `mcp-real.js`), com o
`mcp-stub.js` no lugar do `out/main/mcp.js`. Ferramentas, respostas e validações são as do servidor real da main
159913c4 (#239). A única mudança é o texto de `instructions` do `initialize`: a constante `INSTR_V2` do `proxy.mjs`.

## O que muda para o produto

Trocar as instruções do servidor MCP pelo texto de `INSTR_V2`, que tem quatro partes:
- um exemplo de fluxo em .obk, no lugar da descrição em prosa;
- as cinco ops mais usadas com a forma exata (setSchemaField com fillExamples, setQueryParam, upsertExample,
  replaceReferences com `code: true`, writePage com find/replace);
- "grave direto, sem dryRun, e não reconsulte: a resposta já vem conferida";
- `edit_project { help: [op] }` só para as outras ops.

## Resultado (Haiku, recorte r2 de 37 rodadas, mesmo recorte do #239)

| Passada | Acertos | US$ total | US$/acerto | req/rodada |
|---|---|---|---|---|
| #239 (base) | 37/37 | 1,21 | 0,0328 | 22,7 |
| V2 | 36/37 | 1,04 (−14%) | 0,0288 | 20,7 |

A falha da V2 (aspnet rw-busca, CA1304 no build) caiu no bug da bancada do NuGet (d8b890c5): o `dotnet test` do
agente dava NU1301, então ele não viu o erro de compilação. Uma passada de 37 rodadas é amostra pequena; a diferença
de custo pode ser parte ruído.
