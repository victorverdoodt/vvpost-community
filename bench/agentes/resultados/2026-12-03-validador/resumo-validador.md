# Resultados de 2026-12-03-validador

Claude Code 2.1.335, modelo `claude-sonnet-5-5`, 60 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## versao-2

| Métrica | Sem o VVPost, com validador de spec | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 7/10 | 6/10 | | |
| Nota de qualidade | 0,94 | 0,92 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/10 | 0/10 | | |
| Passos (chamadas de ferramenta) | 38,6 (30,0–52,0) | 27,0 (22,0–30,0) | -30% | -16,5 a -7,2 |
| Turnos | 40,0 (31,0–55,0) | 29,7 (25,0–33,0) | -26% | -15,5 a -5,7 |
| Tokens (entrada, cache e saída) | 884 mil (664 mil–1.416 mil) | 679 mil (494 mil–796 mil) | -23% | -364 mil a -74 mil |
| Custo | US$ 0,42 (US$ 0,36–US$ 0,52) | US$ 0,37 (US$ 0,32–US$ 0,41) | -13% | US$ -0,09 a US$ -0,02 |
| Custo sem cache (todo contexto como entrada) | US$ 1,91 (US$ 1,47–US$ 2,99) | US$ 1,47 (US$ 1,08–US$ 1,71) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,163 | US$ 0,171 | | |
| … releitura do contexto (leitura de cache) | US$ 0,083 | US$ 0,062 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,177 | US$ 0,136 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 5,3 | | |
| Duração (s) | 122 (98–153) | 91 (66–115) | -25% | -45 a -17 |
| Chamadas ao MCP | 0,0 | 6,4 | | |
| Erros de ferramenta (sem contar as negadas) | 0,1 | 0,2 | | |
| Comandos negados pela permissão | 8,1 | 2,7 | | |

Critérios reprovados: sem o VVPost, aceite 2×, docs 1×; com o VVPost, aceite 3×, docs 1×.

## mudar-auth

| Métrica | Sem o VVPost, com validador de spec | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 9/10 | 10/10 | | |
| Nota de qualidade | 0,98 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 9/10 | 0/10 | | |
| Passos (chamadas de ferramenta) | 28,7 (24,0–34,0) | 20,1 (15,0–28,0) | -30% | -11,7 a -5,0 |
| Turnos | 29,8 (25,0–35,0) | 22,1 (17,0–30,0) | -26% | -10,8 a -4,2 |
| Tokens (entrada, cache e saída) | 470 mil (370 mil–561 mil) | 405 mil (291 mil–572 mil) | -14% | -133 mil a 8 mil (inclui 0) |
| Custo | US$ 0,26 (US$ 0,21–US$ 0,29) | US$ 0,23 (US$ 0,18–US$ 0,32) | -11% | US$ -0,06 a US$ 0,00 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 1,03 (US$ 0,83–US$ 1,22) | US$ 0,87 (US$ 0,63–US$ 1,24) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,108 | US$ 0,113 | | |
| … releitura do contexto (leitura de cache) | US$ 0,043 | US$ 0,037 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,107 | US$ 0,080 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,8 | | |
| Duração (s) | 77 (63–106) | 55 (43–91) | -28% | -32 a -10 |
| Chamadas ao MCP | 0,0 | 3,8 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,6 | | |
| Comandos negados pela permissão | 5,9 | 1,7 | | |

Critérios reprovados: sem o VVPost, api 1×; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost, com validador de spec | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 16/20 | 16/20 | | |
| Nota de qualidade | 0,96 | 0,96 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 9/20 | 0/20 | | |
| Passos (chamadas de ferramenta) | 33,7 (24,0–52,0) | 23,6 (15,0–30,0) | -30% | -14,1 a -6,3 |
| Turnos | 34,9 (25,0–55,0) | 25,9 (17,0–33,0) | -26% | -13,2 a -5,1 |
| Tokens (entrada, cache e saída) | 677 mil (370 mil–1.416 mil) | 542 mil (291 mil–796 mil) | -20% | -270 mil a -5 mil |
| Custo | US$ 0,34 (US$ 0,21–US$ 0,52) | US$ 0,30 (US$ 0,18–US$ 0,41) | -12% | US$ -0,09 a US$ 0,01 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 1,47 (US$ 0,83–US$ 2,99) | US$ 1,17 (US$ 0,63–US$ 1,71) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,136 | US$ 0,142 | | |
| … releitura do contexto (leitura de cache) | US$ 0,063 | US$ 0,050 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,142 | US$ 0,108 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 3,6 | | |
| Duração (s) | 100 (63–153) | 73 (43–115) | -26% | -41 a -11 |
| Chamadas ao MCP | 0,0 | 5,1 | | |
| Erros de ferramenta (sem contar as negadas) | 0,1 | 0,4 | | |
| Comandos negados pela permissão | 7,0 | 2,2 | | |

Critérios reprovados: sem o VVPost, aceite 2×, docs 1×, api 1×; com o VVPost, aceite 3×, docs 1×.
