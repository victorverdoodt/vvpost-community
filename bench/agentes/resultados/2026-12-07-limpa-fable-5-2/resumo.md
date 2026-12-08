# Benchmark de agentes v2

Gerado por `bench/agentes/v2/resumir.mjs` a partir dos dados brutos. Médias com o intervalo de 95% por bootstrap; diferença cujo intervalo inclui o zero é empate.

Commit `eace1dbc9b` (VVPost 0.5.2-beta), Claude Code 2.1.310 (Claude Code), win32 com 28 CPUs. Começou em 2026-12-07T23:43:34.145Z.

Custo total US$ 28,57 (infraestrutura US$ 0,00), teto US$ 35. Nenhuma rodada ficou de fora pelo teto.

## Fase opus (claude-fable-5-2)

| Célula | Braço | Rodadas | Acerto | Custo (US$) | Requisições | Passos | Segundos | Chave exposta |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A-loja | com | 14 | 100% (100% a 100%) | 0,782 (0,609 a 0,972) | 8,4 (7,1 a 9,8) | 18,5 (15,1 a 21,6) | 86 (69 a 103) | 0 |
| A-loja | sem | 14 | 100% (100% a 100%) | 1,004 (0,819 a 1,197) | 8,7 (7,6 a 10,0) | 25,8 (21,0 a 31,1) | 113 (89 a 139) | 2 |
| B-loja | sem | 4 | 50% (0% a 100%) | 0,257 (0,202 a 0,312) | 4,8 (2,5 a 7,8) | 5,0 (2,0 a 8,0) | 31 (17 a 44) | 1 |
| B-loja | com | 4 | 100% (100% a 100%) | 0,274 (0,217 a 0,365) | 3,5 (2,5 a 4,5) | 3,3 (1,8 a 4,5) | 15 (12 a 18) | 0 |
| C-loja | com | 3 | 100% (100% a 100%) | 0,234 (0,221 a 0,257) | 4,3 (4,0 a 5,0) | 4,3 (4,0 a 5,0) | 15 (13 a 18) | 0 |
| C-loja | sem | 3 | 100% (100% a 100%) | 0,245 (0,201 a 0,284) | 5,3 (4,0 a 6,0) | 5,7 (4,0 a 7,0) | 32 (24 a 37) | 0 |

| Célula | Comparação | Acerto | Custo | Requisições | Infra refeitas |
| --- | --- | --- | --- | --- | --- |
| A-loja | sem → com | empate (0 p.p. a 0 p.p.) | empate (US$ -0,498 a US$ 0,054) | empate (-2,1 a 1,4) | 0 |
| B-loja | sem → com | empate (0 p.p. a 100 p.p.) | empate (US$ -0,074 a US$ 0,117) | empate (-4,3 a 1,3) | 0 |
| C-loja | sem → com | empate (0 p.p. a 0 p.p.) | empate (US$ -0,051 a US$ 0,033) | empate (-2,0 a 0,3) | 0 |

