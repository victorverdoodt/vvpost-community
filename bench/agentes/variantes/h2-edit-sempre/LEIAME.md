# Variante H2: edit_project sempre carregado e dryRun limpo aplicado na hora

Experimento de eficiência do benchmark v2, feito no PC do Victor em 07/12/2026. Isto **não é código do produto**: é o
proxy MCP de teste que ficou entre o Claude Code e o `out/main/mcp.js` real (renomeado para `mcp-real.js`), com o
`mcp-stub.js` no lugar do `out/main/mcp.js`. O servidor por trás é o da main 159913c4 (#239) e as instruções são as
originais.

## O que o proxy muda (modo `h2` no `proxy.mjs`)

1. **`tools/list`**: o `edit_project` ganha `_meta["anthropic/alwaysLoad"] = true` e o `execute_dry_run` perde o seu.
   Com o Claude Code adiando as ferramentas, o agente deixa de gastar um ToolSearch para achar a ferramenta de escrita.
2. **`edit_project` com `dryRun: true`**: se a resposta não tem erro, aviso nem lint novo, o proxy aplica o plano na
   hora (pelo `planId` ou repetindo a chamada sem `dryRun`) e devolve o resultado da aplicação com a nota "o dryRun não
   tinha erro nem aviso, então já foi aplicado: não mande de novo". Com erro ou aviso, a resposta do dryRun volta como
   veio. Isso está em `dryRunDireto`.

No produto, o equivalente seria o alwaysLoad no `edit_project` em vez do `execute_dry_run`, e um dryRun limpo que já
aplica, ou um parâmetro `applyIfClean`.

## Resultado (Haiku, recorte r2 de 37 rodadas, mesmo recorte do #239)

| Passada | Acertos | US$ total | US$/acerto | req/rodada | ToolSearch/rodada |
|---|---|---|---|---|---|
| #239 (base) | 37/37 | 1,21 | 0,0328 | 22,7 | 1,19 |
| H2 | 37/37 | 1,10 (−9%) | 0,0298 | 21,2 | 0,35 |

A série longa (F) teve 0 afirmações falsas, aceite 16/16 e custou US$ 0,26. O dryRun ainda aparece (0,59 por rodada),
porque as instruções originais continuam pedindo dryRun. Juntar o H2 com o texto da V2 ("grave direto, sem dryRun")
ainda não foi medido.
