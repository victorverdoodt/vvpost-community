# Resultados de 2026-12-03-loja-passo-unico

Claude Code 2.1.336, modelo `claude-sonnet-5-5`, 20 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## alterar-endpoint

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 2/2 | 2/2 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/2 | 0/2 | | |
| Passos (chamadas de ferramenta) | 3,5 (3,0–4,0) | 11,0 (7,0–15,0) | +214% | 3,0 a 12,0 |
| Turnos | 4,5 (4,0–5,0) | 12,0 (8,0–16,0) | +167% | 3,0 a 12,0 |
| Turnos a mais com o VVPost (meta: até 1) | | | +7,5 | |
| Tokens (entrada, cache e saída) | 111 mil (94 mil–127 mil) | 320 mil (232 mil–409 mil) | +190% | 105 mil a 315 mil |
| Custo | US$ 0,11 (US$ 0,09–US$ 0,13) | US$ 0,16 (US$ 0,14–US$ 0,18) | +43% | US$ 0,01 a US$ 0,09 |
| Custo sem cache (todo contexto como entrada) | US$ 0,24 (US$ 0,20–US$ 0,28) | US$ 0,67 (US$ 0,48–US$ 0,85) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,076 | US$ 0,096 | | |
| … releitura do contexto (leitura de cache) | US$ 0,009 | US$ 0,029 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,026 | US$ 0,033 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,0 | | |
| Duração (s) | 19 (15–22) | 29 (19–38) | +55% | -3 a 23 (inclui 0) |
| Chamadas ao MCP | 0,0 | 3,5 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,5 | | |
| Comandos negados pela permissão | 0,5 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## remover-dependencia

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 2/2 | 2/2 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/2 | 0/2 | | |
| Passos (chamadas de ferramenta) | 30,5 (30,0–31,0) | 21,0 (18,0–24,0) | -31% | -13,0 a -6,0 |
| Turnos | 31,5 (31,0–32,0) | 22,0 (19,0–25,0) | -30% | -13,0 a -6,0 |
| Turnos a mais com o VVPost (meta: até 1) | | | -9,5 | |
| Tokens (entrada, cache e saída) | 348 mil (291 mil–406 mil) | 384 mil (344 mil–424 mil) | +10% | -62 mil a 133 mil (inclui 0) |
| Custo | US$ 0,24 (US$ 0,22–US$ 0,26) | US$ 0,19 (US$ 0,18–US$ 0,20) | -21% | US$ -0,08 a US$ -0,02 |
| Custo sem cache (todo contexto como entrada) | US$ 0,78 (US$ 0,66–US$ 0,90) | US$ 0,81 (US$ 0,73–US$ 0,90) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,102 | US$ 0,095 | | |
| … releitura do contexto (leitura de cache) | US$ 0,031 | US$ 0,035 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,105 | US$ 0,058 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,0 | | |
| Duração (s) | 60 (56–64) | 41 (39–43) | -32% | -24 a -14 |
| Chamadas ao MCP | 0,0 | 6,5 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 4,0 | 1,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## atualizar-integracao

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 2/2 | 2/2 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/2 | 0/2 | | |
| Passos (chamadas de ferramenta) | 16,5 (14,0–19,0) | 14,5 (14,0–15,0) | -12% | -5,0 a 1,0 (inclui 0) |
| Turnos | 17,5 (15,0–20,0) | 15,5 (15,0–16,0) | -11% | -5,0 a 1,0 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | -2,0 | |
| Tokens (entrada, cache e saída) | 203 mil (165 mil–241 mil) | 216 mil (184 mil–248 mil) | +6% | -58 mil a 84 mil (inclui 0) |
| Custo | US$ 0,13 (US$ 0,11–US$ 0,15) | US$ 0,13 (US$ 0,12–US$ 0,14) | +1% | US$ -0,02 a US$ 0,02 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,44 (US$ 0,36–US$ 0,53) | US$ 0,46 (US$ 0,39–US$ 0,52) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,063 | US$ 0,079 | | |
| … releitura do contexto (leitura de cache) | US$ 0,018 | US$ 0,019 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,048 | US$ 0,032 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,0 | | |
| Duração (s) | 31 (25–37) | 21 (18–23) | -34% | -19 a -2 |
| Chamadas ao MCP | 0,0 | 5,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,5 | 0,0 | | |
| Comandos negados pela permissão | 2,0 | 0,5 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## novo-endpoint

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 2/2 | 2/2 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/2 | 0/2 | | |
| Passos (chamadas de ferramenta) | 29,0 (27,0–31,0) | 22,0 (19,0–25,0) | -24% | -12,0 a -2,0 |
| Turnos | 30,0 (28,0–32,0) | 23,0 (20,0–26,0) | -23% | -12,0 a -2,0 |
| Turnos a mais com o VVPost (meta: até 1) | | | -7,0 | |
| Tokens (entrada, cache e saída) | 351 mil (301 mil–402 mil) | 467 mil (414 mil–520 mil) | +33% | 12 mil a 220 mil |
| Custo | US$ 0,31 (US$ 0,27–US$ 0,35) | US$ 0,28 (US$ 0,27–US$ 0,29) | -12% | US$ -0,09 a US$ 0,01 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,82 (US$ 0,70–US$ 0,95) | US$ 1,02 (US$ 0,91–US$ 1,13) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,133 | US$ 0,127 | | |
| … releitura do contexto (leitura de cache) | US$ 0,030 | US$ 0,042 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,150 | US$ 0,107 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,5 | | |
| Duração (s) | 81 (69–93) | 60 (58–62) | -26% | -35 a -7 |
| Chamadas ao MCP | 0,0 | 7,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,5 | 0,5 | | |
| Comandos negados pela permissão | 3,0 | 2,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## renomear-servico

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 2/2 | 2/2 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/2 | 0/2 | | |
| Passos (chamadas de ferramenta) | 12,0 (9,0–15,0) | 8,5 (8,0–9,0) | -29% | -7,0 a 0,0 (inclui 0) |
| Turnos | 13,0 (10,0–16,0) | 10,5 (10,0–11,0) | -19% | -6,0 a 1,0 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | -2,5 | |
| Tokens (entrada, cache e saída) | 203 mil (147 mil–260 mil) | 193 mil (151 mil–235 mil) | -5% | -109 mil a 88 mil (inclui 0) |
| Custo | US$ 0,09 (US$ 0,08–US$ 0,11) | US$ 0,09 (US$ 0,08–US$ 0,10) | -7% | US$ -0,03 a US$ 0,02 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,43 (US$ 0,31–US$ 0,55) | US$ 0,40 (US$ 0,32–US$ 0,48) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,044 | US$ 0,053 | | |
| … releitura do contexto (leitura de cache) | US$ 0,019 | US$ 0,018 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,032 | US$ 0,017 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 28 (26–31) | 15 (14–16) | -46% | -17 a -10 |
| Chamadas ao MCP | 0,0 | 4,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,5 | | |
| Comandos negados pela permissão | 3,5 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 10/10 | 10/10 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/10 | 0/10 | | |
| Passos (chamadas de ferramenta) | 18,3 (3,0–31,0) | 15,4 (7,0–25,0) | -16% | -10,5 a 4,5 (inclui 0) |
| Turnos | 19,3 (4,0–32,0) | 16,6 (8,0–26,0) | -14% | -10,1 a 4,6 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | -2,7 | |
| Tokens (entrada, cache e saída) | 243 mil (94 mil–406 mil) | 316 mil (151 mil–520 mil) | +30% | -23 mil a 168 mil (inclui 0) |
| Custo | US$ 0,18 (US$ 0,08–US$ 0,35) | US$ 0,17 (US$ 0,08–US$ 0,29) | -5% | US$ -0,08 a US$ 0,06 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,54 (US$ 0,20–US$ 0,95) | US$ 0,67 (US$ 0,32–US$ 1,13) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,084 | US$ 0,090 | | |
| … releitura do contexto (leitura de cache) | US$ 0,022 | US$ 0,029 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,072 | US$ 0,049 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,9 | | |
| Duração (s) | 44 (15–93) | 33 (14–62) | -24% | -29 a 7 (inclui 0) |
| Chamadas ao MCP | 0,0 | 5,2 | | |
| Erros de ferramenta (sem contar as negadas) | 0,2 | 0,3 | | |
| Comandos negados pela permissão | 2,6 | 0,7 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.
