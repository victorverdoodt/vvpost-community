# Resultados de 2026-12-03-validador

Claude Code 2.1.335, modelo `claude-sonnet-5-5`, 60 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## versao-2

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/10 | 6/10 | | |
| Nota de qualidade | 0,74 | 0,92 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/10 | 0/10 | | |
| Passos (chamadas de ferramenta) | 35,5 (26,0–45,0) | 27,0 (22,0–30,0) | -24% | -12,6 a -4,7 |
| Turnos | 36,5 (27,0–46,0) | 29,7 (25,0–33,0) | -19% | -10,9 a -3,0 |
| Tokens (entrada, cache e saída) | 754 mil (520 mil–1.003 mil) | 679 mil (494 mil–796 mil) | -10% | -183 mil a 27 mil (inclui 0) |
| Custo | US$ 0,41 (US$ 0,36–US$ 0,52) | US$ 0,37 (US$ 0,32–US$ 0,41) | -10% | US$ -0,08 a US$ -0,01 |
| Custo sem cache (todo contexto como entrada) | US$ 1,65 (US$ 1,17–US$ 2,18) | US$ 1,47 (US$ 1,08–US$ 1,71) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,168 | US$ 0,171 | | |
| … releitura do contexto (leitura de cache) | US$ 0,069 | US$ 0,062 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,172 | US$ 0,136 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 5,3 | | |
| Duração (s) | 112 (98–134) | 91 (66–115) | -19% | -33 a -10 |
| Chamadas ao MCP | 0,0 | 6,4 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,2 | | |
| Comandos negados pela permissão | 6,1 | 2,7 | | |

Critérios reprovados: sem o VVPost, valido 4×, api 4×, docs 2×, aceite 3×; com o VVPost, aceite 3×, docs 1×.

## mudar-auth

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 8/10 | 10/10 | | |
| Nota de qualidade | 0,92 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 9/10 | 0/10 | | |
| Passos (chamadas de ferramenta) | 25,2 (17,0–33,0) | 20,1 (15,0–28,0) | -20% | -8,7 a -1,2 |
| Turnos | 26,2 (18,0–34,0) | 22,1 (17,0–30,0) | -16% | -7,7 a -0,2 |
| Tokens (entrada, cache e saída) | 345 mil (244 mil–524 mil) | 405 mil (291 mil–572 mil) | +17% | -20 mil a 146 mil (inclui 0) |
| Custo | US$ 0,25 (US$ 0,19–US$ 0,35) | US$ 0,23 (US$ 0,18–US$ 0,32) | -8% | US$ -0,06 a US$ 0,01 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,78 (US$ 0,57–US$ 1,17) | US$ 0,87 (US$ 0,63–US$ 1,24) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,108 | US$ 0,113 | | |
| … releitura do contexto (leitura de cache) | US$ 0,031 | US$ 0,037 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,112 | US$ 0,080 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,8 | | |
| Duração (s) | 70 (51–90) | 55 (43–91) | -21% | -24 a -3 |
| Chamadas ao MCP | 0,0 | 3,8 | | |
| Erros de ferramenta (sem contar as negadas) | 0,2 | 0,6 | | |
| Comandos negados pela permissão | 3,0 | 1,7 | | |

Critérios reprovados: sem o VVPost, valido 2×, api 2×; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 13/20 | 16/20 | | |
| Nota de qualidade | 0,83 | 0,96 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 9/20 | 0/20 | | |
| Passos (chamadas de ferramenta) | 30,4 (17,0–45,0) | 23,6 (15,0–30,0) | -22% | -10,6 a -2,9 |
| Turnos | 31,4 (18,0–46,0) | 25,9 (17,0–33,0) | -17% | -9,4 a -1,5 |
| Tokens (entrada, cache e saída) | 549 mil (244 mil–1.003 mil) | 542 mil (291 mil–796 mil) | -1% | -134 mil a 121 mil (inclui 0) |
| Custo | US$ 0,33 (US$ 0,19–US$ 0,52) | US$ 0,30 (US$ 0,18–US$ 0,41) | -9% | US$ -0,08 a US$ 0,02 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 1,21 (US$ 0,57–US$ 2,18) | US$ 1,17 (US$ 0,63–US$ 1,71) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,138 | US$ 0,142 | | |
| … releitura do contexto (leitura de cache) | US$ 0,050 | US$ 0,050 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,142 | US$ 0,108 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 3,6 | | |
| Duração (s) | 91 (51–134) | 73 (43–115) | -19% | -32 a -3 |
| Chamadas ao MCP | 0,0 | 5,1 | | |
| Erros de ferramenta (sem contar as negadas) | 0,1 | 0,4 | | |
| Comandos negados pela permissão | 4,6 | 2,2 | | |

Critérios reprovados: sem o VVPost, valido 6×, api 6×, docs 2×, aceite 3×; com o VVPost, aceite 3×, docs 1×.
