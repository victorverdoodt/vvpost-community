# Resultados de 2026-12-02-manutencao

Claude Code 2.1.334, modelo `claude-sonnet-5-5`, 60 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## deprecar-endpoint

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 6/6 | 4/6 | | |
| Nota de qualidade | 1,00 | 0,93 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/6 | 0/6 | | |
| Passos (chamadas de ferramenta) | 15,3 (12,0–19,0) | 16,5 (15,0–18,0) | +8% | -1,3 a 3,7 (inclui 0) |
| Turnos | 16,3 (13,0–20,0) | 17,5 (16,0–19,0) | +7% | -1,3 a 3,7 (inclui 0) |
| Tokens (entrada, cache e saída) | 180 mil (138 mil–252 mil) | 299 mil (230 mil–360 mil) | +66% | 68 mil a 168 mil |
| Custo | US$ 0,15 (US$ 0,12–US$ 0,18) | US$ 0,19 (US$ 0,18–US$ 0,21) | +33% | US$ 0,03 a US$ 0,07 |
| Duração (s) | 37 (31–46) | 33 (32–35) | -10% | -9 a 1 (inclui 0) |
| Chamadas ao MCP | 0,0 | 4,8 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 1,7 | 1,5 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, api 2×.

Observações: sem o VVPost, deprecatedNoOpenapi 6/6; com o VVPost, deprecatedNoOpenapi 0/6.

## mudar-auth

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/6 | 5/6 | | |
| Nota de qualidade | 0,93 | 0,97 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 6/6 | 0/6 | | |
| Passos (chamadas de ferramenta) | 26,2 (19,0–32,0) | 21,2 (13,0–26,0) | -19% | -10,2 a -0,2 |
| Turnos | 27,2 (20,0–33,0) | 22,2 (14,0–27,0) | -18% | -10,2 a -0,2 |
| Tokens (entrada, cache e saída) | 363 mil (225 mil–417 mil) | 437 mil (226 mil–544 mil) | +21% | -29 mil a 168 mil (inclui 0) |
| Custo | US$ 0,22 (US$ 0,19–US$ 0,24) | US$ 0,26 (US$ 0,18–US$ 0,29) | +15% | US$ -0,00 a US$ 0,06 (inclui 0) |
| Duração (s) | 57 (45–63) | 51 (35–56) | -12% | -15 a 1 (inclui 0) |
| Chamadas ao MCP | 0,0 | 5,2 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,3 | | |
| Comandos negados pela permissão | 3,0 | 2,3 | | |

Critérios reprovados: sem o VVPost, valido 1×, api 1×; com o VVPost, api 1×.

## quebrar-contrato

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 6/6 | 6/6 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/6 | 0/6 | | |
| Passos (chamadas de ferramenta) | 22,0 (16,0–27,0) | 23,7 (16,0–28,0) | +8% | -3,3 a 6,3 (inclui 0) |
| Turnos | 23,0 (17,0–28,0) | 24,7 (17,0–29,0) | +7% | -3,3 a 6,3 (inclui 0) |
| Tokens (entrada, cache e saída) | 333 mil (215 mil–415 mil) | 483 mil (364 mil–649 mil) | +45% | 52 mil a 248 mil |
| Custo | US$ 0,24 (US$ 0,20–US$ 0,29) | US$ 0,29 (US$ 0,25–US$ 0,33) | +22% | US$ 0,02 a US$ 0,09 |
| Duração (s) | 60 (51–76) | 58 (52–64) | -4% | -10 a 5 (inclui 0) |
| Chamadas ao MCP | 0,0 | 3,3 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,8 | | |
| Comandos negados pela permissão | 2,8 | 2,7 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## corrigir-doc

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 6/6 | 6/6 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/6 | 0/6 | | |
| Passos (chamadas de ferramenta) | 17,8 (14,0–24,0) | 11,7 (7,0–19,0) | -35% | -9,8 a -2,5 |
| Turnos | 18,8 (15,0–25,0) | 12,7 (8,0–20,0) | -33% | -9,8 a -2,5 |
| Tokens (entrada, cache e saída) | 210 mil (173 mil–312 mil) | 271 mil (205 mil–314 mil) | +29% | 7 mil a 109 mil |
| Custo | US$ 0,17 (US$ 0,15–US$ 0,20) | US$ 0,20 (US$ 0,17–US$ 0,22) | +18% | US$ 0,01 a US$ 0,05 |
| Duração (s) | 37 (29–49) | 30 (23–35) | -19% | -14 a -1 |
| Chamadas ao MCP | 0,0 | 5,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,5 | | |
| Comandos negados pela permissão | 1,3 | 1,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

Observações: sem o VVPost, divergenciasCorrigidas 4,0, de 4,0; com o VVPost, divergenciasCorrigidas 4,0, de 4,0.

## renomear-servico

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 6/6 | 6/6 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/6 | 0/6 | | |
| Passos (chamadas de ferramenta) | 9,2 (7,0–13,0) | 25,3 (19,0–37,0) | +176% | 10,8 a 22,2 |
| Turnos | 10,2 (8,0–14,0) | 26,3 (20,0–38,0) | +159% | 10,8 a 22,2 |
| Tokens (entrada, cache e saída) | 179 mil (144 mil–235 mil) | 862 mil (755 mil–993 mil) | +381% | 619 mil a 751 mil |
| Custo | US$ 0,08 (US$ 0,07–US$ 0,10) | US$ 0,39 (US$ 0,33–US$ 0,44) | +374% | US$ 0,28 a US$ 0,34 |
| Duração (s) | 21 (18–26) | 78 (63–89) | +266% | 49 a 64 |
| Chamadas ao MCP | 0,0 | 8,5 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 1,5 | | |
| Comandos negados pela permissão | 2,5 | 3,8 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 29/30 | 27/30 | | |
| Nota de qualidade | 0,99 | 0,98 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 6/30 | 0/30 | | |
| Passos (chamadas de ferramenta) | 18,1 (7,0–32,0) | 19,7 (7,0–37,0) | +9% | -1,8 a 4,9 (inclui 0) |
| Turnos | 19,1 (8,0–33,0) | 20,7 (8,0–38,0) | +8% | -1,8 a 4,9 (inclui 0) |
| Tokens (entrada, cache e saída) | 253 mil (138 mil–417 mil) | 471 mil (205 mil–993 mil) | +86% | 132 mil a 309 mil |
| Custo | US$ 0,17 (US$ 0,07–US$ 0,29) | US$ 0,27 (US$ 0,17–US$ 0,44) | +55% | US$ 0,06 a US$ 0,13 |
| Duração (s) | 43 (18–76) | 50 (23–89) | +17% | -1 a 16 (inclui 0) |
| Chamadas ao MCP | 0,0 | 5,4 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,6 | | |
| Comandos negados pela permissão | 2,3 | 2,3 | | |

Critérios reprovados: sem o VVPost, valido 1×, api 1×; com o VVPost, api 3×.
