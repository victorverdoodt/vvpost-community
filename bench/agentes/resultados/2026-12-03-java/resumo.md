# Resultados de 2026-12-03-java

Claude Code 2.1.335, modelo `claude-sonnet-5-5`, 50 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## alterar-endpoint

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 4/5 | | |
| Nota de qualidade | 1,00 | 0,96 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 27,6 (15,0–37,0) | 20,4 (14,0–29,0) | -26% | -14,6 a 0,6 (inclui 0) |
| Turnos | 28,6 (16,0–38,0) | 21,4 (15,0–30,0) | -25% | -14,6 a 0,6 (inclui 0) |
| Tokens (entrada, cache e saída) | 250 mil (193 mil–298 mil) | 481 mil (277 mil–827 mil) | +92% | 82 mil a 415 mil |
| Custo | US$ 0,19 (US$ 0,16–US$ 0,22) | US$ 0,24 (US$ 0,21–US$ 0,30) | +25% | US$ 0,01 a US$ 0,09 |
| Custo sem cache (todo contexto como entrada) | US$ 0,55 (US$ 0,44–US$ 0,66) | US$ 1,01 (US$ 0,60–US$ 1,72) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,102 | US$ 0,133 | | |
| … releitura do contexto (leitura de cache) | US$ 0,022 | US$ 0,044 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,068 | US$ 0,063 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 3,8 | | |
| Duração (s) | 49 (37–62) | 53 (45–63) | +8% | -5 a 13 (inclui 0) |
| Chamadas ao MCP | 0,0 | 5,8 | | |
| Erros de ferramenta (sem contar as negadas) | 0,2 | 0,0 | | |
| Comandos negados pela permissão | 1,6 | 2,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, api 1×.

## remover-dependencia

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 3/5 | 5/5 | | |
| Nota de qualidade | 0,92 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 30,2 (24,0–39,0) | 21,4 (20,0–24,0) | -29% | -14,8 a -3,2 |
| Turnos | 31,2 (25,0–40,0) | 22,4 (21,0–25,0) | -28% | -14,8 a -3,2 |
| Tokens (entrada, cache e saída) | 304 mil (202 mil–379 mil) | 350 mil (249 mil–470 mil) | +15% | -47 mil a 145 mil (inclui 0) |
| Custo | US$ 0,21 (US$ 0,15–US$ 0,26) | US$ 0,19 (US$ 0,17–US$ 0,22) | -7% | US$ -0,05 a US$ 0,02 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,68 (US$ 0,45–US$ 0,83) | US$ 0,75 (US$ 0,54–US$ 0,99) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,096 | US$ 0,103 | | |
| … releitura do contexto (leitura de cache) | US$ 0,027 | US$ 0,032 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,085 | US$ 0,059 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 3,8 | | |
| Duração (s) | 59 (42–78) | 53 (37–74) | -11% | -23 a 10 (inclui 0) |
| Chamadas ao MCP | 0,0 | 5,2 | | |
| Erros de ferramenta (sem contar as negadas) | 0,4 | 0,0 | | |
| Comandos negados pela permissão | 2,4 | 1,2 | | |

Critérios reprovados: sem o VVPost, docs 2×; com o VVPost, nenhum.

## consultar-api

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 5/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 5,6 (5,0–6,0) | 5,4 (4,0–8,0) | -4% | -1,4 a 1,2 (inclui 0) |
| Turnos | 6,6 (6,0–7,0) | 6,4 (5,0–9,0) | -3% | -1,4 a 1,2 (inclui 0) |
| Tokens (entrada, cache e saída) | 119 mil (112 mil–135 mil) | 124 mil (90 mil–190 mil) | +4% | -24 mil a 41 mil (inclui 0) |
| Custo | US$ 0,06 (US$ 0,05–US$ 0,06) | US$ 0,07 (US$ 0,06–US$ 0,10) | +28% | US$ 0,01 a US$ 0,03 |
| Custo sem cache (todo contexto como entrada) | US$ 0,25 (US$ 0,23–US$ 0,28) | US$ 0,26 (US$ 0,19–US$ 0,40) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,033 | US$ 0,048 | | |
| … releitura do contexto (leitura de cache) | US$ 0,011 | US$ 0,011 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,011 | US$ 0,012 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,0 | | |
| Duração (s) | 14 (10–18) | 14 (9–20) | +2% | -4 a 5 (inclui 0) |
| Chamadas ao MCP | 0,0 | 3,2 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 2,0 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## novo-endpoint

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 29,4 (28,0–31,0) | 24,6 (17,0–32,0) | -16% | -9,6 a 0,2 (inclui 0) |
| Turnos | 30,4 (29,0–32,0) | 25,6 (18,0–33,0) | -16% | -9,6 a 0,2 (inclui 0) |
| Tokens (entrada, cache e saída) | 421 mil (375 mil–528 mil) | 502 mil (296 mil–705 mil) | +19% | -51 mil a 211 mil (inclui 0) |
| Custo | US$ 0,33 (US$ 0,27–US$ 0,41) | US$ 0,32 (US$ 0,24–US$ 0,40) | -4% | US$ -0,08 a US$ 0,05 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,96 (US$ 0,83–US$ 1,21) | US$ 1,09 (US$ 0,66–US$ 1,53) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,149 | US$ 0,162 | | |
| … releitura do contexto (leitura de cache) | US$ 0,037 | US$ 0,045 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,145 | US$ 0,112 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 4,6 | | |
| Duração (s) | 90 (68–116) | 74 (52–109) | -18% | -37 a 7 (inclui 0) |
| Chamadas ao MCP | 0,0 | 7,8 | | |
| Erros de ferramenta (sem contar as negadas) | 0,2 | 0,2 | | |
| Comandos negados pela permissão | 3,6 | 1,6 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## atualizar-integracao

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 17,4 (16,0–19,0) | 17,0 (14,0–22,0) | -2% | -2,8 a 2,2 (inclui 0) |
| Turnos | 18,4 (17,0–20,0) | 18,0 (15,0–23,0) | -2% | -2,8 a 2,2 (inclui 0) |
| Tokens (entrada, cache e saída) | 194 mil (177 mil–237 mil) | 276 mil (242 mil–323 mil) | +42% | 48 mil a 114 mil |
| Custo | US$ 0,14 (US$ 0,13–US$ 0,16) | US$ 0,16 (US$ 0,15–US$ 0,17) | +14% | US$ 0,01 a US$ 0,03 |
| Custo sem cache (todo contexto como entrada) | US$ 0,43 (US$ 0,39–US$ 0,52) | US$ 0,59 (US$ 0,52–US$ 0,68) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,074 | US$ 0,093 | | |
| … releitura do contexto (leitura de cache) | US$ 0,017 | US$ 0,025 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,051 | US$ 0,044 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 3,8 | | |
| Duração (s) | 39 (34–43) | 38 (31–43) | -4% | -6 a 3 (inclui 0) |
| Chamadas ao MCP | 0,0 | 4,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 1,2 | 1,2 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 23/25 | 24/25 | | |
| Nota de qualidade | 0,98 | 0,99 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 5/25 | 0/25 | | |
| Passos (chamadas de ferramenta) | 22,0 (5,0–39,0) | 17,8 (4,0–32,0) | -19% | -9,5 a 0,5 (inclui 0) |
| Turnos | 23,0 (6,0–40,0) | 18,8 (5,0–33,0) | -19% | -9,5 a 0,5 (inclui 0) |
| Tokens (entrada, cache e saída) | 258 mil (112 mil–528 mil) | 346 mil (90 mil–827 mil) | +34% | 9 mil a 176 mil |
| Custo | US$ 0,19 (US$ 0,05–US$ 0,41) | US$ 0,20 (US$ 0,06–US$ 0,40) | +6% | US$ -0,04 a US$ 0,06 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,57 (US$ 0,23–US$ 1,21) | US$ 0,74 (US$ 0,19–US$ 1,72) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,091 | US$ 0,108 | | |
| … releitura do contexto (leitura de cache) | US$ 0,023 | US$ 0,031 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,072 | US$ 0,058 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 3,6 | | |
| Duração (s) | 50 (10–116) | 46 (9–109) | -8% | -17 a 9 (inclui 0) |
| Chamadas ao MCP | 0,0 | 5,2 | | |
| Erros de ferramenta (sem contar as negadas) | 0,2 | 0,0 | | |
| Comandos negados pela permissão | 2,2 | 1,2 | | |

Critérios reprovados: sem o VVPost, docs 2×; com o VVPost, api 1×.
