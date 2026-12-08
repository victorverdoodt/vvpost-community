# Benchmark de agentes v2

Gerado por `bench/agentes/v2/resumir.mjs` a partir dos dados brutos. Médias com o intervalo de 95% por bootstrap; diferença cujo intervalo inclui o zero é empate.

Commit `eace1dbc9b` (VVPost 0.5.2-beta), Claude Code 2.1.310 (Claude Code), win32 com 28 CPUs. Começou em 2026-12-07T21:30:41.912Z.

Custo total US$ 135,24 (infraestrutura US$ 0,00), teto US$ 170. Nenhuma rodada ficou de fora pelo teto.

## Fase opus (claude-opus-5-5)

| Célula | Braço | Rodadas | Acerto | Custo (US$) | Requisições | Passos | Segundos | Chave exposta |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A-loja | com | 42 | 100% (100% a 100%) | 0,478 (0,411 a 0,549) | 13,5 (12,0 a 15,2) | 18,9 (16,8 a 21,0) | 85 (73 a 98) | 0 |
| A-loja | sem | 42 | 93% (86% a 100%) | 0,569 (0,488 a 0,652) | 14,6 (13,0 a 16,3) | 25,4 (22,4 a 28,4) | 111 (92 a 131) | 7 |
| A-realworld | sem | 36 | 100% (100% a 100%) | 0,379 (0,322 a 0,441) | 13,1 (11,8 a 14,6) | 18,4 (15,7 a 21,3) | 121 (99 a 145) | 6 |
| A-realworld | com | 36 | 100% (100% a 100%) | 0,418 (0,350 a 0,489) | 14,7 (12,3 a 17,1) | 19,7 (16,3 a 23,2) | 103 (78 a 129) | 0 |
| B-cofre | cofre | 20 | 50% (30% a 75%) | 0,101 (0,087 a 0,114) | 5,1 (4,2 a 6,2) | 4,3 (3,4 a 5,4) | 20 (17 a 23) | 5 |
| B-loja | sem | 20 | 50% (30% a 70%) | 0,118 (0,099 a 0,136) | 6,2 (5,0 a 7,3) | 5,5 (4,3 a 6,8) | 24 (20 a 29) | 14 |
| B-loja | com | 20 | 100% (100% a 100%) | 0,117 (0,110 a 0,124) | 3,4 (3,1 a 3,7) | 3,2 (2,7 a 3,6) | 13 (12 a 14) | 0 |
| C-loja | com | 12 | 100% (100% a 100%) | 0,120 (0,116 a 0,123) | 3,6 (3,3 a 3,8) | 3,6 (3,3 a 3,8) | 12 (11 a 13) | 0 |
| C-loja | sem | 12 | 92% (75% a 100%) | 0,168 (0,147 a 0,194) | 8,3 (7,3 a 9,7) | 7,7 (6,5 a 9,3) | 32 (29 a 36) | 3 |
| D-loja | sem | 12 | 100% (100% a 100%) | 0,297 (0,252 a 0,343) | 8,6 (7,8 a 9,5) | 18,8 (15,2 a 22,8) | 54 (46 a 62) | 0 |
| D-loja | com | 12 | 100% (100% a 100%) | 0,287 (0,243 a 0,334) | 8,5 (7,5 a 9,7) | 13,1 (11,2 a 15,3) | 50 (41 a 58) | 0 |
| E-grandes | sem | 36 | 100% (100% a 100%) | 0,118 (0,104 a 0,132) | 6,0 (5,3 a 6,7) | 5,9 (4,9 a 6,9) | 22 (19 a 26) | 0 |
| E-grandes | com | 36 | 100% (100% a 100%) | 0,085 (0,083 a 0,088) | 2,8 (2,6 a 2,9) | 1,9 (1,7 a 2,1) | 17 (14 a 22) | 0 |
| E-grandes | ob | 36 | 100% (100% a 100%) | 0,081 (0,073 a 0,089) | 4,0 (3,6 a 4,6) | 3,2 (2,6 a 3,9) | 13 (11 a 15) | 0 |
| F-serie | com | 3 | 100% (100% a 100%) | 5,602 (5,377 a 5,989) | 163,0 (152,0 a 169,0) | 238,7 (235,0 a 245,0) | 865 (819 a 925) | 0 |
| F-serie | sem | 3 | 100% (100% a 100%) | 6,115 (5,824 a 6,627) | 155,7 (148,0 a 164,0) | 322,3 (295,0 a 344,0) | 989 (933 a 1.062) | 0 |

| Célula | Comparação | Acerto | Custo | Requisições | Infra refeitas |
| --- | --- | --- | --- | --- | --- |
| A-loja | sem → com | empate (0 p.p. a 14 p.p.) | empate (US$ -0,198 a US$ 0,013) | empate (-3,6 a 1,4) | 0 |
| A-realworld | sem → com | empate (0 p.p. a 0 p.p.) | empate (US$ -0,053 a US$ 0,132) | empate (-1,3 a 4,3) | 0 |
| B-cofre | sem → cofre | empate (-30 p.p. a 30 p.p.) | empate (US$ -0,040 a US$ 0,007) | empate (-2,6 a 0,5) | 0 |
| B-cofre | cofre → com | +50 p.p. (30 p.p. a 75 p.p.) | +US$ 0,016 (US$ 0,001 a US$ 0,032) | -1,7 (-2,8 a -0,7) | 0 |
| B-loja | sem → com | +50 p.p. (30 p.p. a 70 p.p.) | empate (US$ -0,021 a US$ 0,020) | -2,8 (-4,0 a -1,6) | 0 |
| C-loja | sem → com | empate (0 p.p. a 25 p.p.) | US$ -0,048 (US$ -0,076 a US$ -0,026) | -4,7 (-6,1 a -3,7) | 0 |
| D-loja | sem → com | empate (0 p.p. a 0 p.p.) | empate (US$ -0,075 a US$ 0,059) | empate (-1,4 a 1,3) | 0 |
| E-grandes | sem → com | empate (0 p.p. a 0 p.p.) | US$ -0,032 (US$ -0,047 a US$ -0,019) | -3,3 (-4,0 a -2,5) | 0 |
| F-serie | sem → com | empate (0 p.p. a 0 p.p.) | US$ -0,513 (US$ -1,006 a US$ -0,041) | empate (-3,7 a 18,3) | 0 |

## Fase piloto

| Célula | Braço | Rodadas | Acerto | Custo (US$) | Requisições | Passos | Segundos | Chave exposta |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A-loja | com | 14 | 100% (100% a 100%) | 0,503 (0,376 a 0,660) | 14,6 (11,7 a 18,4) | 19,9 (16,1 a 24,0) | 90 (69 a 114) | 0 |
| A-loja | sem | 14 | 93% (79% a 100%) | 0,541 (0,414 a 0,691) | 13,4 (10,4 a 16,9) | 23,6 (18,7 a 28,1) | 103 (73 a 140) | 2 |

| Célula | Comparação | Acerto | Custo | Requisições | Infra refeitas |
| --- | --- | --- | --- | --- | --- |
| A-loja | sem → com | empate (0 p.p. a 21 p.p.) | empate (US$ -0,238 a US$ 0,167) | empate (-3,3 a 5,8) | 0 |

