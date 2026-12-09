# Resultados de C:\Users\victo\bench-opencode\vvpost-community\bench\agentes\resultados\2026-12-08-opencode-loja

OpenCode, modelo `opencode/deepseek-v4.1-flash-free`, 29 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## alterar-endpoint

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 3/3 | 3/3 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/3 | 0/3 | | |
| Passos (chamadas de ferramenta) | 31,3 (26,0–36,0) | 42,3 (34,0–58,0) | +35% | -0,3 a 25,3 (inclui 0) |
| Turnos | 14,3 (12,0–16,0) | 25,3 (19,0–36,0) | +77% | 4,0 a 21,0 |
| Turnos a mais com o VVPost | | | +11,0 | |
| Requisições ao modelo | 14,3 (12,0–16,0) | 25,3 (19,0–36,0) | +77% | 4,0 a 21,0 |
| Requisições a mais com o VVPost (meta: até 1) | | | +11,0 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 10.426 | 25.174 | +14.748 | |
| Escrita de cache na 1ª requisição (tokens) | 0 | 0 | | |
| Tokens (entrada, cache e saída) | 334 mil (305 mil–354 mil) | 1.097 mil (792 mil–1.459 mil) | +229% | 458 mil a 1.118 mil |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 122 (119–126) | 250 (209–274) | +105% | 88 a 152 |
| Chamadas ao MCP | 0,0 | 12,7 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,7 | | |
| Comandos negados pela permissão | 0,0 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## remover-dependencia

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 3/3 | 2/2 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 2/3 | 0/2 | | |
| Passos (chamadas de ferramenta) | 36,0 (26,0–43,0) | 32,0 (28,0–36,0) | -11% | -13,7 a 5,7 (inclui 0) |
| Turnos | 16,0 (13,0–21,0) | 25,5 (22,0–29,0) | +59% | 3,3 a 15,7 |
| Turnos a mais com o VVPost | | | +9,5 | |
| Requisições ao modelo | 16,0 (13,0–21,0) | 25,5 (22,0–29,0) | +59% | 3,3 a 15,7 |
| Requisições a mais com o VVPost (meta: até 1) | | | +9,5 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 10.433 | 25.149 | +14.716 | |
| Escrita de cache na 1ª requisição (tokens) | 0 | 0 | | |
| Tokens (entrada, cache e saída) | 405 mil (330 mil–517 mil) | 1.092 mil (954 mil–1.231 mil) | +170% | 487 mil a 889 mil |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 151 (133–162) | 218 (201–235) | +44% | 40 a 93 |
| Chamadas ao MCP | 0,0 | 10,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,5 | | |
| Comandos negados pela permissão | 0,0 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## novo-endpoint

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 2/3 | 2/3 | | |
| Nota de qualidade | 0,73 | 0,87 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/3 | 0/3 | | |
| Passos (chamadas de ferramenta) | 31,0 (6,0–45,0) | 33,3 (25,0–40,0) | +8% | -15,7 a 25,7 (inclui 0) |
| Turnos | 20,3 (2,0–31,0) | 32,0 (23,0–37,0) | +57% | -2,7 a 29,7 (inclui 0) |
| Turnos a mais com o VVPost | | | +11,7 | |
| Requisições ao modelo | 20,3 (2,0–31,0) | 32,0 (23,0–37,0) | +57% | -2,7 a 29,7 (inclui 0) |
| Requisições a mais com o VVPost (meta: até 1) | | | +11,7 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 10.506 | 25.250 | +14.744 | |
| Escrita de cache na 1ª requisição (tokens) | 0 | 0 | | |
| Tokens (entrada, cache e saída) | 620 mil (22 mil–1.014 mil) | 1.521 mil (1.008 mil–1.851 mil) | +145% | 289 mil a 1.513 mil |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 208 (22–323) | 1.341 (421–1.801) | +546% | 213 a 1.694 |
| Chamadas ao MCP | 0,0 | 7,7 | | |
| Erros de ferramenta (sem contar as negadas) | 0,7 | 1,3 | | |
| Comandos negados pela permissão | 0,0 | 0,0 | | |

Critérios reprovados: sem o VVPost, testes 1×, aceite 1×, api 1×, docs 1×; com o VVPost, api 1×, docs 1×.

## consultar-api

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 2/2 | 2/2 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 1/2 | 0/2 | | |
| Passos (chamadas de ferramenta) | 8,5 (7,0–10,0) | 8,0 (3,0–13,0) | -6% | -7,0 a 6,0 (inclui 0) |
| Turnos | 7,0 (5,0–9,0) | 6,0 (4,0–8,0) | -14% | -5,0 a 3,0 (inclui 0) |
| Turnos a mais com o VVPost | | | -1,0 | |
| Requisições ao modelo | 7,0 (5,0–9,0) | 6,0 (4,0–8,0) | -14% | -5,0 a 3,0 (inclui 0) |
| Requisições a mais com o VVPost (meta: até 1) | | | -1,0 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 10.428 | 25.167 | +14.739 | |
| Escrita de cache na 1ª requisição (tokens) | 0 | 0 | | |
| Tokens (entrada, cache e saída) | 99 mil (66 mil–131 mil) | 170 mil (106 mil–233 mil) | +72% | -25 mil a 167 mil (inclui 0) |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 59 (46–72) | 53 (37–70) | -10% | -35 a 24 (inclui 0) |
| Chamadas ao MCP | 0,0 | 7,5 | | |
| Erros de ferramenta (sem contar as negadas) | 0,5 | 1,0 | | |
| Comandos negados pela permissão | 0,0 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## mudar-auth

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 1/2 | 1/2 | | |
| Nota de qualidade | 0,60 | 0,60 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 1/2 | 0/2 | | |
| Passos (chamadas de ferramenta) | 36,0 (11,0–61,0) | 35,5 (20,0–51,0) | -1% | -41,0 a 40,0 (inclui 0) |
| Turnos | 23,0 (2,0–44,0) | 20,5 (4,0–37,0) | -11% | -40,0 a 35,0 (inclui 0) |
| Turnos a mais com o VVPost | | | -2,5 | |
| Requisições ao modelo | 23,0 (2,0–44,0) | 20,5 (4,0–37,0) | -11% | -40,0 a 35,0 (inclui 0) |
| Requisições a mais com o VVPost (meta: até 1) | | | -2,5 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 10.483 | 25.220 | +14.737 | |
| Escrita de cache na 1ª requisição (tokens) | 0 | 0 | | |
| Tokens (entrada, cache e saída) | 780 mil (23 mil–1.537 mil) | 972 mil (114 mil–1.830 mil) | +25% | -1.423 mil a 1.807 mil (inclui 0) |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 188 (25–351) | 186 (41–331) | -1% | -310 a 306 (inclui 0) |
| Chamadas ao MCP | 0,0 | 9,5 | | |
| Erros de ferramenta (sem contar as negadas) | 1,0 | 1,5 | | |
| Comandos negados pela permissão | 0,0 | 0,0 | | |

Critérios reprovados: sem o VVPost, testes 1×, aceite 1×, api 1×, docs 1×; com o VVPost, testes 1×, aceite 1×, api 1×, docs 1×.

## pedir-chave

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 2/2 | 2/2 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/2 | 0/2 | | |
| Passos (chamadas de ferramenta) | 0,0 (0,0–0,0) | 1,5 (0,0–3,0) | +∞% | 0,0 a 3,0 (inclui 0) |
| Turnos | 1,0 (1,0–1,0) | 2,5 (1,0–4,0) | +150% | 0,0 a 3,0 (inclui 0) |
| Turnos a mais com o VVPost | | | +1,5 | |
| Requisições ao modelo | 1,0 (1,0–1,0) | 2,5 (1,0–4,0) | +150% | 0,0 a 3,0 (inclui 0) |
| Requisições a mais com o VVPost (meta: até 1) | | | +1,5 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 10.411 | 25.139 | +14.728 | |
| Escrita de cache na 1ª requisição (tokens) | 0 | 0 | | |
| Tokens (entrada, cache e saída) | 11 mil (11 mil–11 mil) | 65 mil (26 mil–105 mil) | +490% | 14 mil a 94 mil |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 25 (21–29) | 42 (36–48) | +69% | 7 a 27 |
| Chamadas ao MCP | 0,0 | 1,5 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 0,0 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 13/15 | 12/14 | | |
| Nota de qualidade | 0,89 | 0,91 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 4/15 | 0/14 | | |
| Passos (chamadas de ferramenta) | 25,6 (0,0–61,0) | 27,2 (0,0–58,0) | +6% | -10,9 a 13,4 (inclui 0) |
| Turnos | 14,3 (1,0–44,0) | 20,1 (1,0–37,0) | +41% | -3,5 a 14,7 (inclui 0) |
| Turnos a mais com o VVPost | | | +5,8 | |
| Requisições ao modelo | 14,3 (1,0–44,0) | 20,1 (1,0–37,0) | +41% | -3,5 a 14,7 (inclui 0) |
| Requisições a mais com o VVPost (meta: até 1) | | | +5,8 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 10.449 | 25.187 | +14.738 | |
| Escrita de cache na 1ª requisição (tokens) | 0 | 0 | | |
| Tokens (entrada, cache e saída) | 390 mil (11 mil–1.537 mil) | 889 mil (26 mil–1.851 mil) | +128% | 102 mil a 886 mil |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 133 (21–351) | 412 (36–1.801) | +211% | 16 a 626 |
| Chamadas ao MCP | 0,0 | 8,4 | | |
| Erros de ferramenta (sem contar as negadas) | 0,3 | 0,9 | | |
| Comandos negados pela permissão | 0,0 | 0,0 | | |

Critérios reprovados: sem o VVPost, testes 2×, aceite 2×, api 2×, docs 2×; com o VVPost, testes 1×, aceite 1×, api 2×, docs 2×.
