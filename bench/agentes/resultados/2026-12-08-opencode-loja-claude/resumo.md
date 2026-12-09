# Resultados de C:\Users\victo\bench-opencode\vvpost-community\bench\agentes\resultados\2026-12-08-opencode-loja-claude

Claude Code 2.1.310, modelo `claude-haiku-5-5`, 36 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## alterar-endpoint

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 3/3 | 3/3 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/3 | 0/3 | | |
| Passos (chamadas de ferramenta) | 23,3 (21,0–25,0) | 29,7 (25,0–35,0) | +27% | 1,7 a 11,3 |
| Turnos | 24,3 (22,0–26,0) | 30,7 (26,0–36,0) | +26% | 1,7 a 11,3 |
| Turnos a mais com o VVPost | | | +6,3 | |
| Requisições ao modelo | 15,3 (11,0–18,0) | 18,0 (17,0–19,0) | +17% | -0,3 a 6,7 (inclui 0) |
| Requisições a mais com o VVPost (meta: até 1) | | | +2,7 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 17.325 | 22.613 | +5.288 | |
| Escrita de cache na 1ª requisição (tokens) | 8.628 | 11.886 | | |
| Tokens (entrada, cache e saída) | 551 mil (380 mil–647 mil) | 842 mil (831 mil–848 mil) | +53% | 196 mil a 457 mil |
| Custo | US$ 0,02 (US$ 0,01–US$ 0,02) | US$ 0,03 (US$ 0,03–US$ 0,03) | +50% | US$ 0,01 a US$ 0,01 |
| Custo por rodada correta | US$ 0,02 | US$ 0,03 | | |
| Custo sem cache (todo contexto como entrada) | US$ 1,19 (US$ 0,84–US$ 1,38) | US$ 1,82 (US$ 1,80–US$ 1,86) |  |  |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 62 (54–69) | 95 (84–110) | +53% | 19 a 48 |
| Chamadas ao MCP | 0,0 | 7,7 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,3 | | |
| Comandos negados pela permissão | 3,3 | 0,7 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## remover-dependencia

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 3/3 | 3/3 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/3 | 0/3 | | |
| Passos (chamadas de ferramenta) | 34,7 (27,0–44,0) | 28,0 (16,0–35,0) | -19% | -18,7 a 5,3 (inclui 0) |
| Turnos | 35,7 (28,0–45,0) | 29,0 (17,0–36,0) | -19% | -18,7 a 5,3 (inclui 0) |
| Turnos a mais com o VVPost | | | -6,7 | |
| Requisições ao modelo | 14,0 (11,0–18,0) | 13,7 (12,0–15,0) | -2% | -4,3 a 3,0 (inclui 0) |
| Requisições a mais com o VVPost (meta: até 1) | | | -0,3 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 17.292 | 22.577 | +5.285 | |
| Escrita de cache na 1ª requisição (tokens) | 4.248 | 6.488 | | |
| Tokens (entrada, cache e saída) | 516 mil (379 mil–695 mil) | 593 mil (500 mil–688 mil) | +15% | -101 mil a 245 mil (inclui 0) |
| Custo | US$ 0,02 (US$ 0,02–US$ 0,02) | US$ 0,02 (US$ 0,02–US$ 0,02) | +13% | US$ -0,00 a US$ 0,01 (inclui 0) |
| Custo por rodada correta | US$ 0,02 | US$ 0,02 | | |
| Custo sem cache (todo contexto como entrada) | US$ 1,13 (US$ 0,85–US$ 1,50) | US$ 1,29 (US$ 1,09–US$ 1,50) |  |  |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 67 (57–77) | 73 (67–83) | +9% | -6 a 18 (inclui 0) |
| Chamadas ao MCP | 0,0 | 4,7 | | |
| Erros de ferramenta (sem contar as negadas) | 0,3 | 0,0 | | |
| Comandos negados pela permissão | 1,3 | 1,7 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## novo-endpoint

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 3/3 | 3/3 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/3 | 0/3 | | |
| Passos (chamadas de ferramenta) | 36,0 (29,0–44,0) | 21,0 (20,0–22,0) | -42% | -22,7 a -8,3 |
| Turnos | 37,0 (30,0–45,0) | 22,0 (21,0–23,0) | -41% | -22,7 a -8,3 |
| Turnos a mais com o VVPost | | | -15,0 | |
| Requisições ao modelo | 15,7 (15,0–16,0) | 17,7 (16,0–21,0) | +13% | 0,0 a 5,0 (inclui 0) |
| Requisições a mais com o VVPost (meta: até 1) | | | +2,0 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 17.415 | 22.704 | +5.288 | |
| Escrita de cache na 1ª requisição (tokens) | 4.371 | 6.615 | | |
| Tokens (entrada, cache e saída) | 631 mil (605 mil–648 mil) | 780 mil (680 mil–926 mil) | +24% | 51 mil a 285 mil |
| Custo | US$ 0,02 (US$ 0,02–US$ 0,03) | US$ 0,03 (US$ 0,02–US$ 0,03) | +9% | US$ -0,00 a US$ 0,00 (inclui 0) |
| Custo por rodada correta | US$ 0,02 | US$ 0,03 | | |
| Custo sem cache (todo contexto como entrada) | US$ 1,41 (US$ 1,34–US$ 1,46) | US$ 1,71 (US$ 1,50–US$ 2,00) |  |  |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 92 (81–103) | 101 (91–110) | +10% | -4 a 22 (inclui 0) |
| Chamadas ao MCP | 0,0 | 5,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,3 | 0,3 | | |
| Comandos negados pela permissão | 3,0 | 1,7 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## consultar-api

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 3/3 | 3/3 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 2/3 | 0/3 | | |
| Passos (chamadas de ferramenta) | 6,7 (6,0–7,0) | 4,0 (2,0–6,0) | -40% | -4,7 a -0,7 |
| Turnos | 7,7 (7,0–8,0) | 5,0 (3,0–7,0) | -35% | -4,7 a -0,7 |
| Turnos a mais com o VVPost | | | -2,7 | |
| Requisições ao modelo | 7,3 (6,0–8,0) | 4,3 (3,0–6,0) | -41% | -4,7 a -1,3 |
| Requisições a mais com o VVPost (meta: até 1) | | | -3,0 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 17.281 | 22.568 | +5.287 | |
| Escrita de cache na 1ª requisição (tokens) | 4.237 | 6.479 | | |
| Tokens (entrada, cache e saída) | 153 mil (126 mil–167 mil) | 113 mil (73 mil–161 mil) | -26% | -83 mil a 8 mil (inclui 0) |
| Custo | US$ 0,00 (US$ 0,00–US$ 0,00) | US$ 0,00 (US$ 0,00–US$ 0,00) | -13% | US$ -0,00 a US$ 0,00 (inclui 0) |
| Custo por rodada correta | US$ 0,00 | US$ 0,00 | | |
| Custo sem cache (todo contexto como entrada) | US$ 0,32 (US$ 0,27–US$ 0,35) | US$ 0,24 (US$ 0,16–US$ 0,34) |  |  |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,7 | | |
| Duração (s) | 19 (16–21) | 10 (8–12) | -49% | -12 a -6 |
| Chamadas ao MCP | 0,0 | 3,3 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,7 | | |
| Comandos negados pela permissão | 2,3 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## mudar-auth

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 2/3 | 3/3 | | |
| Nota de qualidade | 0,87 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/3 | 0/3 | | |
| Passos (chamadas de ferramenta) | 44,7 (40,0–51,0) | 37,0 (32,0–42,0) | -17% | -14,7 a -0,7 |
| Turnos | 45,7 (41,0–52,0) | 38,0 (33,0–43,0) | -17% | -14,7 a -0,7 |
| Turnos a mais com o VVPost | | | -7,7 | |
| Requisições ao modelo | 20,7 (16,0–25,0) | 21,3 (17,0–25,0) | +3% | -5,0 a 6,0 (inclui 0) |
| Requisições a mais com o VVPost (meta: até 1) | | | +0,7 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 17.367 | 22.654 | +5.287 | |
| Escrita de cache na 1ª requisição (tokens) | 4.323 | 6.565 | | |
| Tokens (entrada, cache e saída) | 920 mil (658 mil–1.142 mil) | 1.113 mil (918 mil–1.304 mil) | +21% | -97 mil a 483 mil (inclui 0) |
| Custo | US$ 0,03 (US$ 0,03–US$ 0,03) | US$ 0,03 (US$ 0,03–US$ 0,04) | +10% | US$ -0,00 a US$ 0,01 (inclui 0) |
| Custo por rodada correta | US$ 0,05 | US$ 0,03 | | |
| Custo sem cache (todo contexto como entrada) | US$ 2,04 (US$ 1,51–US$ 2,49) | US$ 2,43 (US$ 2,08–US$ 2,79) |  |  |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 121 (115–129) | 131 (121–148) | +8% | -4 a 25 (inclui 0) |
| Chamadas ao MCP | 0,0 | 9,3 | | |
| Erros de ferramenta (sem contar as negadas) | 0,7 | 0,0 | | |
| Comandos negados pela permissão | 4,3 | 2,7 | | |

Critérios reprovados: sem o VVPost, valido 1×, api 1×; com o VVPost, nenhum.

## pedir-chave

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 0/3 | 3/3 | | |
| Nota de qualidade | 0,50 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 3/3 | 0/3 | | |
| Passos (chamadas de ferramenta) | 1,0 (1,0–1,0) | 0,3 (0,0–1,0) | -67% | -1,0 a 0,0 (inclui 0) |
| Turnos | 2,0 (2,0–2,0) | 1,3 (1,0–2,0) | -33% | -1,0 a 0,0 (inclui 0) |
| Turnos a mais com o VVPost | | | -0,7 | |
| Requisições ao modelo | 2,0 (2,0–2,0) | 1,3 (1,0–2,0) | -33% | -1,0 a 0,0 (inclui 0) |
| Requisições a mais com o VVPost (meta: até 1) | | | -0,7 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 17.256 | 22.542 | +5.286 | |
| Escrita de cache na 1ª requisição (tokens) | 4.212 | 6.453 | | |
| Tokens (entrada, cache e saída) | 36 mil (35 mil–36 mil) | 32 mil (23 mil–48 mil) | -11% | -12 mil a 12 mil (inclui 0) |
| Custo | US$ 0,00 (US$ 0,00–US$ 0,00) | US$ 0,00 (US$ 0,00–US$ 0,00) | +37% | US$ 0,00 a US$ 0,00 |
| Custo por rodada correta | — | US$ 0,00 | | |
| Custo sem cache (todo contexto como entrada) | US$ 0,08 (US$ 0,07–US$ 0,08) | US$ 0,07 (US$ 0,05–US$ 0,10) |  |  |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 7 (4–8) | 6 (5–7) | -16% | -3 a 1 (inclui 0) |
| Chamadas ao MCP | 0,0 | 0,3 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 0,0 | 0,0 | | |

Critérios reprovados: sem o VVPost, chaveFora 3×; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 14/18 | 18/18 | | |
| Nota de qualidade | 0,89 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 5/18 | 0/18 | | |
| Passos (chamadas de ferramenta) | 24,4 (1,0–51,0) | 20,0 (0,0–42,0) | -18% | -14,3 a 6,0 (inclui 0) |
| Turnos | 25,4 (2,0–52,0) | 21,0 (1,0–43,0) | -17% | -14,3 a 6,0 (inclui 0) |
| Turnos a mais com o VVPost | | | -4,4 | |
| Requisições ao modelo | 12,5 (2,0–25,0) | 12,7 (1,0–25,0) | +2% | -4,3 a 4,9 (inclui 0) |
| Requisições a mais com o VVPost (meta: até 1) | | | +0,2 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 17.323 | 22.610 | +5.287 | |
| Escrita de cache na 1ª requisição (tokens) | 5.003 | 7.414 | | |
| Tokens (entrada, cache e saída) | 468 mil (35 mil–1.142 mil) | 579 mil (23 mil–1.304 mil) | +24% | -118 mil a 352 mil (inclui 0) |
| Custo | US$ 0,02 (US$ 0,00–US$ 0,03) | US$ 0,02 (US$ 0,00–US$ 0,04) | +17% | US$ -0,00 a US$ 0,01 (inclui 0) |
| Custo por rodada correta | US$ 0,02 | US$ 0,02 | | |
| Custo sem cache (todo contexto como entrada) | US$ 1,03 (US$ 0,07–US$ 2,49) | US$ 1,26 (US$ 0,05–US$ 2,79) |  |  |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,1 | | |
| Duração (s) | 61 (4–129) | 69 (5–148) | +13% | -20 a 37 (inclui 0) |
| Chamadas ao MCP | 0,0 | 5,1 | | |
| Erros de ferramenta (sem contar as negadas) | 0,2 | 0,2 | | |
| Comandos negados pela permissão | 2,4 | 1,1 | | |

Critérios reprovados: sem o VVPost, valido 1×, api 1×, chaveFora 3×; com o VVPost, nenhum.
