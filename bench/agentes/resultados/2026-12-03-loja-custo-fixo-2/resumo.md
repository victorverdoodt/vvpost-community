# Resultados de 2026-12-03-loja-custo-fixo-2

Claude Code 2.1.336, modelo `claude-sonnet-5-5`, 20 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`. As rodadas baseline de `2026-12-03-loja-passo-unico` vêm de outra pasta.

## renomear-servico

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 2/2 | 2/2 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/2 | 0/2 | | |
| Passos (chamadas de ferramenta) | 12,0 (9,0–15,0) | 8,0 (8,0–8,0) | -33% | -7,0 a -1,0 |
| Turnos | 13,0 (10,0–16,0) | 10,0 (10,0–10,0) | -23% | -6,0 a 0,0 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | -3,0 | |
| Tokens (entrada, cache e saída) | 203 mil (147 mil–260 mil) | 153 mil (152 mil–154 mil) | -25% | -108 mil a 8 mil (inclui 0) |
| Custo | US$ 0,09 (US$ 0,08–US$ 0,11) | US$ 0,08 (US$ 0,08–US$ 0,08) | -12% | US$ -0,03 a US$ 0,00 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,43 (US$ 0,31–US$ 0,55) | US$ 0,32 (US$ 0,32–US$ 0,32) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,044 | US$ 0,053 | | |
| … releitura do contexto (leitura de cache) | US$ 0,019 | US$ 0,014 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,032 | US$ 0,016 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,0 | | |
| Duração (s) | 28 (26–31) | 14 (13–15) | -51% | -18 a -11 |
| Chamadas ao MCP | 0,0 | 2,5 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 3,5 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## alterar-endpoint

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 2/2 | 1/2 | | |
| Nota de qualidade | 1,00 | 0,80 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/2 | 0/2 | | |
| Passos (chamadas de ferramenta) | 3,5 (3,0–4,0) | 16,5 (10,0–23,0) | +371% | 6,0 a 20,0 |
| Turnos | 4,5 (4,0–5,0) | 17,5 (11,0–24,0) | +289% | 6,0 a 20,0 |
| Turnos a mais com o VVPost (meta: até 1) | | | +13,0 | |
| Tokens (entrada, cache e saída) | 111 mil (94 mil–127 mil) | 395 mil (243 mil–547 mil) | +258% | 116 mil a 453 mil |
| Custo | US$ 0,11 (US$ 0,09–US$ 0,13) | US$ 0,16 (US$ 0,13–US$ 0,19) | +43% | US$ -0,00 a US$ 0,10 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,24 (US$ 0,20–US$ 0,28) | US$ 0,82 (US$ 0,50–US$ 1,13) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,076 | US$ 0,089 | | |
| … releitura do contexto (leitura de cache) | US$ 0,009 | US$ 0,037 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,026 | US$ 0,032 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,5 | | |
| Duração (s) | 19 (15–22) | 28 (19–37) | +52% | -3 a 22 (inclui 0) |
| Chamadas ao MCP | 0,0 | 7,5 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 1,5 | | |
| Comandos negados pela permissão | 0,5 | 1,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, api 1×, docs 1×.

## atualizar-integracao

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 2/2 | 2/2 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/2 | 0/2 | | |
| Passos (chamadas de ferramenta) | 16,5 (14,0–19,0) | 18,5 (18,0–19,0) | +12% | -1,0 a 5,0 (inclui 0) |
| Turnos | 17,5 (15,0–20,0) | 19,5 (19,0–20,0) | +11% | -1,0 a 5,0 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | +2,0 | |
| Tokens (entrada, cache e saída) | 203 mil (165 mil–241 mil) | 266 mil (244 mil–289 mil) | +31% | 2 mil a 125 mil |
| Custo | US$ 0,13 (US$ 0,11–US$ 0,15) | US$ 0,14 (US$ 0,13–US$ 0,15) | +11% | US$ -0,01 a US$ 0,04 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,44 (US$ 0,36–US$ 0,53) | US$ 0,56 (US$ 0,52–US$ 0,61) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,063 | US$ 0,084 | | |
| … releitura do contexto (leitura de cache) | US$ 0,018 | US$ 0,024 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,048 | US$ 0,035 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,5 | | |
| Duração (s) | 31 (25–37) | 24 (23–24) | -24% | -14 a -1 |
| Chamadas ao MCP | 0,0 | 6,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,5 | 0,0 | | |
| Comandos negados pela permissão | 2,0 | 1,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## remover-dependencia

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 2/2 | 2/2 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/2 | 0/2 | | |
| Passos (chamadas de ferramenta) | 30,5 (30,0–31,0) | 25,5 (20,0–31,0) | -16% | -11,0 a 1,0 (inclui 0) |
| Turnos | 31,5 (31,0–32,0) | 26,5 (21,0–32,0) | -16% | -11,0 a 1,0 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | -5,0 | |
| Tokens (entrada, cache e saída) | 348 mil (291 mil–406 mil) | 461 mil (256 mil–666 mil) | +32% | -151 mil a 375 mil (inclui 0) |
| Custo | US$ 0,24 (US$ 0,22–US$ 0,26) | US$ 0,21 (US$ 0,17–US$ 0,25) | -12% | US$ -0,09 a US$ 0,03 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,78 (US$ 0,66–US$ 0,90) | US$ 0,97 (US$ 0,55–US$ 1,39) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,102 | US$ 0,104 | | |
| … releitura do contexto (leitura de cache) | US$ 0,031 | US$ 0,043 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,105 | US$ 0,063 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,5 | | |
| Duração (s) | 60 (56–64) | 39 (29–48) | -35% | -34 a -8 |
| Chamadas ao MCP | 0,0 | 10,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 3,0 | | |
| Comandos negados pela permissão | 4,0 | 1,5 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## novo-endpoint

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 2/2 | 2/2 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/2 | 0/2 | | |
| Passos (chamadas de ferramenta) | 29,0 (27,0–31,0) | 24,0 (21,0–27,0) | -17% | -10,0 a 0,0 (inclui 0) |
| Turnos | 30,0 (28,0–32,0) | 25,0 (22,0–28,0) | -17% | -10,0 a 0,0 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | -5,0 | |
| Tokens (entrada, cache e saída) | 351 mil (301 mil–402 mil) | 437 mil (366 mil–507 mil) | +24% | -36 mil a 206 mil (inclui 0) |
| Custo | US$ 0,31 (US$ 0,27–US$ 0,35) | US$ 0,26 (US$ 0,24–US$ 0,28) | -17% | US$ -0,11 a US$ 0,00 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,82 (US$ 0,70–US$ 0,95) | US$ 0,95 (US$ 0,81–US$ 1,09) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,133 | US$ 0,125 | | |
| … releitura do contexto (leitura de cache) | US$ 0,030 | US$ 0,040 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,150 | US$ 0,095 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,5 | | |
| Duração (s) | 81 (69–93) | 53 (51–55) | -35% | -42 a -15 |
| Chamadas ao MCP | 0,0 | 9,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,5 | 0,5 | | |
| Comandos negados pela permissão | 3,0 | 2,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 10/10 | 9/10 | | |
| Nota de qualidade | 1,00 | 0,96 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/10 | 0/10 | | |
| Passos (chamadas de ferramenta) | 18,3 (3,0–31,0) | 18,5 (8,0–31,0) | +1% | -7,7 a 8,5 (inclui 0) |
| Turnos | 19,3 (4,0–32,0) | 19,7 (10,0–32,0) | +2% | -7,4 a 8,6 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | +0,4 | |
| Tokens (entrada, cache e saída) | 243 mil (94 mil–406 mil) | 342 mil (152 mil–666 mil) | +41% | -18 mil a 225 mil (inclui 0) |
| Custo | US$ 0,18 (US$ 0,08–US$ 0,35) | US$ 0,17 (US$ 0,08–US$ 0,28) | -3% | US$ -0,08 a US$ 0,06 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,54 (US$ 0,20–US$ 0,95) | US$ 0,72 (US$ 0,32–US$ 1,39) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,084 | US$ 0,091 | | |
| … releitura do contexto (leitura de cache) | US$ 0,022 | US$ 0,031 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,072 | US$ 0,048 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,0 | | |
| Duração (s) | 44 (15–93) | 32 (13–55) | -28% | -30 a 5 (inclui 0) |
| Chamadas ao MCP | 0,0 | 7,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,2 | 1,0 | | |
| Comandos negados pela permissão | 2,6 | 1,1 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, api 1×, docs 1×.
