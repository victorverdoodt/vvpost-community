# Resultados de 2026-12-03-stack-dotnet

Claude Code 2.1.335, modelo `claude-sonnet-5-5`, 50 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## alterar-endpoint

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 21,0 (13,0–28,0) | 18,0 (11,0–25,0) | -14% | -9,0 a 3,2 (inclui 0) |
| Turnos | 22,0 (14,0–29,0) | 19,0 (12,0–26,0) | -14% | -9,0 a 3,2 (inclui 0) |
| Tokens (entrada, cache e saída) | 232 mil (185 mil–267 mil) | 484 mil (305 mil–636 mil) | +108% | 121 mil a 379 mil |
| Custo | US$ 0,17 (US$ 0,15–US$ 0,19) | US$ 0,24 (US$ 0,18–US$ 0,32) | +44% | US$ 0,03 a US$ 0,12 |
| Custo sem cache (todo contexto como entrada) | US$ 0,51 (US$ 0,42–US$ 0,58) | US$ 1,03 (US$ 0,66–US$ 1,34) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,094 | US$ 0,127 | | |
| … releitura do contexto (leitura de cache) | US$ 0,020 | US$ 0,045 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,054 | US$ 0,072 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 4,0 | | |
| Duração (s) | 40 (30–52) | 55 (36–83) | +36% | 1 a 31 |
| Chamadas ao MCP | 0,0 | 6,8 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,4 | | |
| Comandos negados pela permissão | 1,2 | 1,4 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## remover-dependencia

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 4/5 | 5/5 | | |
| Nota de qualidade | 0,96 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 28,6 (24,0–34,0) | 19,0 (14,0–24,0) | -34% | -14,6 a -4,6 |
| Turnos | 29,6 (25,0–35,0) | 20,0 (15,0–25,0) | -32% | -14,6 a -4,6 |
| Tokens (entrada, cache e saída) | 283 mil (214 mil–326 mil) | 425 mil (292 mil–568 mil) | +50% | 35 mil a 254 mil |
| Custo | US$ 0,20 (US$ 0,18–US$ 0,23) | US$ 0,20 (US$ 0,16–US$ 0,24) | -1% | US$ -0,04 a US$ 0,03 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,64 (US$ 0,49–US$ 0,73) | US$ 0,90 (US$ 0,62–US$ 1,19) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,092 | US$ 0,104 | | |
| … releitura do contexto (leitura de cache) | US$ 0,025 | US$ 0,039 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,087 | US$ 0,059 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 3,4 | | |
| Duração (s) | 59 (51–65) | 49 (41–59) | -17% | -17 a -3 |
| Chamadas ao MCP | 0,0 | 6,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 2,4 | 1,0 | | |

Critérios reprovados: sem o VVPost, docs 1×; com o VVPost, nenhum.

## novo-endpoint

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 26,8 (22,0–31,0) | 23,8 (21,0–31,0) | -11% | -7,2 a 1,8 (inclui 0) |
| Turnos | 27,8 (23,0–32,0) | 24,8 (22,0–32,0) | -11% | -7,2 a 1,8 (inclui 0) |
| Tokens (entrada, cache e saída) | 317 mil (255 mil–381 mil) | 487 mil (382 mil–582 mil) | +53% | 94 mil a 242 mil |
| Custo | US$ 0,31 (US$ 0,28–US$ 0,38) | US$ 0,31 (US$ 0,27–US$ 0,37) | +1% | US$ -0,05 a US$ 0,05 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,75 (US$ 0,60–US$ 0,91) | US$ 1,06 (US$ 0,84–US$ 1,26) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,145 | US$ 0,158 | | |
| … releitura do contexto (leitura de cache) | US$ 0,027 | US$ 0,044 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,140 | US$ 0,112 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 4,4 | | |
| Duração (s) | 82 (64–103) | 72 (55–95) | -12% | -28 a 9 (inclui 0) |
| Chamadas ao MCP | 0,0 | 7,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,4 | 0,2 | | |
| Comandos negados pela permissão | 2,4 | 2,4 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## consultar-api

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 4/5 | 5/5 | | |
| Nota de qualidade | 0,90 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 5/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 5,4 (5,0–6,0) | 6,0 (5,0–7,0) | +11% | -0,2 a 1,4 (inclui 0) |
| Turnos | 6,4 (6,0–7,0) | 7,0 (6,0–8,0) | +9% | -0,2 a 1,4 (inclui 0) |
| Tokens (entrada, cache e saída) | 119 mil (113 mil–134 mil) | 127 mil (109 mil–139 mil) | +7% | -6 mil a 22 mil (inclui 0) |
| Custo | US$ 0,05 (US$ 0,05–US$ 0,06) | US$ 0,07 (US$ 0,06–US$ 0,07) | +27% | US$ 0,01 a US$ 0,02 |
| Custo sem cache (todo contexto como entrada) | US$ 0,25 (US$ 0,24–US$ 0,28) | US$ 0,26 (US$ 0,22–US$ 0,29) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,033 | US$ 0,047 | | |
| … releitura do contexto (leitura de cache) | US$ 0,011 | US$ 0,011 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,010 | US$ 0,010 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,2 | | |
| Duração (s) | 20 (11–33) | 20 (15–28) | +2% | -9 a 9 (inclui 0) |
| Chamadas ao MCP | 0,0 | 3,8 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,2 | | |
| Comandos negados pela permissão | 2,0 | 0,0 | | |

Critérios reprovados: sem o VVPost, resposta 1×; com o VVPost, nenhum.

## atualizar-integracao

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 18,4 (5,0–30,0) | 14,2 (12,0–16,0) | -23% | -11,0 a 3,4 (inclui 0) |
| Turnos | 19,4 (6,0–31,0) | 15,2 (13,0–17,0) | -22% | -11,0 a 3,4 (inclui 0) |
| Tokens (entrada, cache e saída) | 241 mil (116 mil–406 mil) | 234 mil (212 mil–272 mil) | -3% | -98 mil a 77 mil (inclui 0) |
| Custo | US$ 0,16 (US$ 0,11–US$ 0,24) | US$ 0,15 (US$ 0,15–US$ 0,16) | -7% | US$ -0,05 a US$ 0,03 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,53 (US$ 0,26–US$ 0,89) | US$ 0,50 (US$ 0,46–US$ 0,58) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,080 | US$ 0,090 | | |
| … releitura do contexto (leitura de cache) | US$ 0,021 | US$ 0,021 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,062 | US$ 0,042 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 3,0 | | |
| Duração (s) | 49 (26–73) | 34 (30–37) | -31% | -29 a -2 |
| Chamadas ao MCP | 0,0 | 3,2 | | |
| Erros de ferramenta (sem contar as negadas) | 0,4 | 0,0 | | |
| Comandos negados pela permissão | 2,4 | 1,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 23/25 | 25/25 | | |
| Nota de qualidade | 0,97 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 5/25 | 0/25 | | |
| Passos (chamadas de ferramenta) | 20,0 (5,0–34,0) | 16,2 (5,0–31,0) | -19% | -8,1 a 1,1 (inclui 0) |
| Turnos | 21,0 (6,0–35,0) | 17,2 (6,0–32,0) | -18% | -8,1 a 1,1 (inclui 0) |
| Tokens (entrada, cache e saída) | 238 mil (113 mil–406 mil) | 351 mil (109 mil–636 mil) | +47% | 40 mil a 187 mil |
| Custo | US$ 0,18 (US$ 0,05–US$ 0,38) | US$ 0,20 (US$ 0,06–US$ 0,37) | +9% | US$ -0,03 a US$ 0,07 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,53 (US$ 0,24–US$ 0,91) | US$ 0,75 (US$ 0,22–US$ 1,34) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,089 | US$ 0,105 | | |
| … releitura do contexto (leitura de cache) | US$ 0,021 | US$ 0,032 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,071 | US$ 0,059 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 3,4 | | |
| Duração (s) | 50 (11–103) | 46 (15–95) | -8% | -16 a 8 (inclui 0) |
| Chamadas ao MCP | 0,0 | 5,4 | | |
| Erros de ferramenta (sem contar as negadas) | 0,2 | 0,2 | | |
| Comandos negados pela permissão | 2,1 | 1,2 | | |

Critérios reprovados: sem o VVPost, docs 1×, resposta 1×; com o VVPost, nenhum.
