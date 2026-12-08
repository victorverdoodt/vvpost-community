# Benchmark de agentes v2

Gerado por `bench/agentes/v2/resumir.mjs` a partir dos dados brutos. Médias com o intervalo de 95% por bootstrap; diferença cujo intervalo inclui o zero é empate.

Commit `44de396e85` (VVPost 0.5.2-beta), Claude Code 2.1.310 (Claude Code), win32 com 28 CPUs. Começou em 2026-12-07T12:57:13.426Z.

Custo total US$ 21,96 (infraestrutura US$ 0,00), teto US$ 160. Nenhuma rodada ficou de fora pelo teto.

## Fase cheia (claude-haiku-5-5)

| Célula | Braço | Rodadas | Acerto | Custo (US$) | Requisições | Passos | Segundos | Chave exposta |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A-dotnet | sem | 20 | 100% (100% a 100%) | 0,021 (0,018 a 0,025) | 16,5 (14,3 a 19,0) | 33,7 (29,2 a 38,4) | 98 (83 a 116) | 0 |
| A-dotnet | com | 20 | 100% (100% a 100%) | 0,022 (0,020 a 0,025) | 15,3 (14,2 a 16,5) | 25,6 (22,7 a 28,6) | 97 (83 a 112) | 0 |
| A-java | sem | 20 | 100% (100% a 100%) | 0,022 (0,019 a 0,025) | 16,7 (14,9 a 18,7) | 34,8 (31,1 a 38,7) | 100 (86 a 113) | 0 |
| A-java | com | 20 | 100% (100% a 100%) | 0,024 (0,022 a 0,027) | 18,4 (16,9 a 20,1) | 27,8 (25,0 a 30,5) | 105 (92 a 118) | 0 |
| A-loja | sem | 70 | 89% (80% a 94%) | 0,024 (0,021 a 0,026) | 17,3 (15,8 a 18,9) | 31,9 (29,1 a 34,5) | 103 (91 a 116) | 6 |
| A-loja | com | 70 | 94% (89% a 99%) | 0,020 (0,019 a 0,022) | 14,8 (13,8 a 15,9) | 21,8 (19,7 a 23,9) | 87 (80 a 95) | 0 |
| A-microblog | sem | 10 | 100% (100% a 100%) | 0,019 (0,012 a 0,027) | 17,0 (11,0 a 23,2) | 22,3 (15,1 a 29,5) | 132 (86 a 180) | 0 |
| A-microblog | com | 10 | 100% (100% a 100%) | 0,021 (0,015 a 0,026) | 16,9 (13,7 a 20,2) | 23,4 (18,4 a 28,4) | 139 (102 a 177) | 0 |
| A-python | sem | 20 | 100% (100% a 100%) | 0,018 (0,016 a 0,020) | 13,2 (12,0 a 14,7) | 30,4 (26,7 a 34,2) | 65 (58 a 74) | 0 |
| A-python | com | 20 | 100% (100% a 100%) | 0,022 (0,020 a 0,026) | 16,5 (14,6 a 19,1) | 23,4 (20,0 a 27,0) | 84 (73 a 96) | 0 |
| A-realworld | com | 54 | 100% (100% a 100%) | 0,023 (0,019 a 0,027) | 17,9 (15,3 a 20,8) | 24,5 (20,0 a 29,0) | 143 (115 a 172) | 0 |
| A-realworld | sem | 54 | 98% (94% a 100%) | 0,018 (0,015 a 0,021) | 17,1 (14,9 a 19,4) | 23,9 (19,9 a 27,9) | 143 (116 a 169) | 15 |
| A-validador | validador | 10 | 100% (100% a 100%) | 0,023 (0,020 a 0,025) | 19,0 (16,5 a 21,5) | 33,6 (30,5 a 37,0) | 85 (76 a 94) | 0 |
| B-cofre | cofre | 20 | 50% (30% a 70%) | 0,005 (0,004 a 0,005) | 7,1 (6,0 a 8,1) | 6,7 (5,5 a 7,8) | 21 (17 a 24) | 11 |
| B-loja | sem | 20 | 50% (30% a 70%) | 0,005 (0,004 a 0,005) | 7,3 (5,9 a 8,6) | 6,9 (5,4 a 8,3) | 22 (18 a 26) | 18 |
| B-loja | com | 20 | 100% (100% a 100%) | 0,004 (0,003 a 0,004) | 3,8 (3,1 a 4,4) | 3,1 (2,4 a 3,8) | 11 (9 a 13) | 0 |
| C-loja | com | 12 | 100% (100% a 100%) | 0,005 (0,003 a 0,006) | 4,4 (3,3 a 5,8) | 3,6 (2,3 a 5,1) | 15 (10 a 19) | 0 |
| C-loja | sem | 12 | 100% (100% a 100%) | 0,006 (0,005 a 0,007) | 7,8 (6,8 a 8,7) | 7,3 (6,3 a 8,3) | 22 (19 a 27) | 11 |
| C-microblog | com | 4 | 100% (100% a 100%) | 0,008 (0,008 a 0,009) | 7,8 (7,0 a 8,5) | 9,0 (7,5 a 10,5) | 26 (24 a 27) | 0 |
| C-microblog | sem | 4 | 100% (100% a 100%) | 0,008 (0,007 a 0,010) | 10,5 (8,0 a 13,5) | 10,0 (7,0 a 13,5) | 32 (26 a 41) | 0 |
| D-loja | sem | 30 | 100% (100% a 100%) | 0,011 (0,010 a 0,012) | 10,3 (9,3 a 11,3) | 20,1 (17,7 a 22,7) | 46 (41 a 51) | 0 |
| D-loja | com | 30 | 100% (100% a 100%) | 0,013 (0,012 a 0,015) | 12,1 (10,8 a 13,7) | 18,3 (16,0 a 20,8) | 56 (49 a 62) | 0 |
| E-grandes | sem | 72 | 99% (96% a 100%) | 0,005 (0,005 a 0,006) | 7,0 (6,4 a 7,6) | 7,6 (6,7 a 8,6) | 21 (18 a 23) | 0 |
| E-grandes | com | 72 | 99% (96% a 100%) | 0,004 (0,003 a 0,004) | 3,6 (3,3 a 3,9) | 3,0 (2,6 a 3,5) | 21 (18 a 25) | 0 |
| E-grandes | ob | 72 | 99% (96% a 100%) | 0,004 (0,003 a 0,004) | 4,6 (4,0 a 5,2) | 4,2 (3,4 a 5,0) | 16 (13 a 18) | 0 |
| E-menor | sem | 24 | 100% (100% a 100%) | 0,006 (0,004 a 0,007) | 5,5 (4,5 a 6,5) | 5,4 (4,1 a 6,8) | 17 (14 a 20) | 0 |
| E-menor | com | 24 | 100% (100% a 100%) | 0,004 (0,003 a 0,004) | 3,7 (3,1 a 4,3) | 3,2 (2,4 a 4,3) | 13 (11 a 15) | 0 |
| E-sintetico | sem | 30 | 100% (100% a 100%) | 0,008 (0,006 a 0,010) | 7,8 (6,3 a 9,3) | 18,0 (11,0 a 26,4) | 33 (23 a 44) | 0 |
| E-sintetico | com | 30 | 100% (100% a 100%) | 0,010 (0,008 a 0,013) | 9,9 (7,9 a 11,9) | 13,9 (10,7 a 17,1) | 40 (29 a 51) | 0 |
| F-serie | sem | 3 | 100% (100% a 100%) | 0,219 (0,207 a 0,230) | 180,0 (169,0 a 189,0) | 344,3 (333,0 a 357,0) | 838 (808 a 864) | 0 |
| F-serie | com | 3 | 100% (100% a 100%) | 0,254 (0,245 a 0,267) | 203,0 (193,0 a 215,0) | 299,7 (290,0 a 309,0) | 1.007 (975 a 1.041) | 0 |

| Célula | Comparação | Acerto | Custo | Requisições | Infra refeitas |
| --- | --- | --- | --- | --- | --- |
| A-dotnet | sem → com | empate (0 p.p. a 0 p.p.) | empate (US$ -0,004 a US$ 0,005) | empate (-3,9 a 1,3) | 0 |
| A-java | sem → com | empate (0 p.p. a 0 p.p.) | empate (US$ -0,001 a US$ 0,007) | empate (-0,6 a 4,1) | 0 |
| A-loja | sem → com | empate (-3 p.p. a 16 p.p.) | US$ -0,003 (US$ -0,007 a US$ -0,000) | -2,5 (-4,5 a -0,7) | 0 |
| A-microblog | sem → com | empate (0 p.p. a 0 p.p.) | empate (US$ -0,009 a US$ 0,011) | empate (-6,8 a 6,6) | 0 |
| A-python | sem → com | empate (0 p.p. a 0 p.p.) | +US$ 0,005 (US$ 0,001 a US$ 0,009) | +3,3 (0,8 a 6,1) | 0 |
| A-realworld | sem → com | empate (0 p.p. a 6 p.p.) | empate (US$ -0,001 a US$ 0,010) | empate (-3,0 a 4,4) | 0 |
| A-validador | sem → validador | empate (0 p.p. a 0 p.p.) | empate (US$ -0,001 a US$ 0,006) | +3,6 (0,5 a 6,8) | 0 |
| A-validador | validador → com | empate (0 p.p. a 0 p.p.) | empate (US$ -0,001 a US$ 0,006) | empate (-3,7 a 1,9) | 0 |
| B-cofre | sem → cofre | empate (-30 p.p. a 30 p.p.) | empate (US$ -0,001 a US$ 0,001) | empate (-1,8 a 1,4) | 0 |
| B-cofre | cofre → com | +50 p.p. (30 p.p. a 70 p.p.) | US$ -0,001 (US$ -0,002 a US$ -0,000) | -3,3 (-4,5 a -2,0) | 0 |
| B-loja | sem → com | +50 p.p. (30 p.p. a 70 p.p.) | US$ -0,001 (US$ -0,002 a US$ -0,000) | -3,5 (-4,9 a -1,9) | 0 |
| C-loja | sem → com | empate (0 p.p. a 0 p.p.) | empate (US$ -0,003 a US$ 0,001) | -3,3 (-4,8 a -1,8) | 0 |
| C-microblog | sem → com | empate (0 p.p. a 0 p.p.) | empate (US$ -0,002 a US$ 0,002) | empate (-6,0 a 0,0) | 0 |
| D-loja | sem → com | empate (0 p.p. a 0 p.p.) | +US$ 0,002 (US$ 0,000 a US$ 0,005) | +1,8 (0,1 a 3,7) | 0 |
| E-grandes | sem → com | empate (-4 p.p. a 4 p.p.) | US$ -0,001 (US$ -0,002 a US$ -0,001) | -3,4 (-4,2 a -2,7) | 0 |
| E-menor | sem → com | empate (0 p.p. a 0 p.p.) | US$ -0,002 (US$ -0,003 a US$ -0,000) | -1,8 (-3,0 a -0,7) | 0 |
| E-sintetico | sem → com | empate (0 p.p. a 0 p.p.) | empate (US$ -0,001 a US$ 0,006) | empate (-0,6 a 4,6) | 0 |
| F-serie | sem → com | empate (0 p.p. a 0 p.p.) | +US$ 0,035 (US$ 0,020 a US$ 0,050) | +23,0 (9,0 a 37,0) | 0 |

