# Resultados de E:\Repos\vvpost-bench-v2\bench\agentes\resultados\2026-12-05-fable-v3-x-2026-12-05-fable-hoje

Claude Code 2.1.310, modelo `claude-fable-5-2`, 72 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## trocar-dependencia

| Métrica | Sem o VVPost | Com o VVPost (candidato) | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 4/4 | 4/4 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/4 | 0/4 | | |
| Passos (chamadas de ferramenta) | 24,3 (19,0–26,0) | 20,8 (19,0–24,0) | -14% | -6,5 a 0,3 (inclui 0) |
| Turnos | 25,3 (20,0–27,0) | 22,8 (21,0–26,0) | -10% | -5,5 a 1,3 (inclui 0) |
| Turnos a mais com o VVPost | | | -2,5 | |
| Requisições ao modelo | 6,3 (6,0–7,0) | 8,3 (7,0–10,0) | +32% | 1,0 a 3,3 |
| Requisições a mais com o VVPost (meta: até 1) | | | +2,0 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 20.534 | 25.080 | +4.545 | |
| Escrita de cache na 1ª requisição (tokens) | 8.397 | 10.834 | | |
| Tokens (entrada, cache e saída) | 191 mil (178 mil–223 mil) | 334 mil (292 mil–406 mil) | +74% | 101 mil a 194 mil |
| Custo | US$ 0,77 (US$ 0,73–US$ 0,89) | US$ 0,88 (US$ 0,79–US$ 1,06) | +14% | US$ -0,01 a US$ 0,24 (inclui 0) |
| Custo por rodada correta | US$ 0,77 | US$ 0,88 | | |
| Custo sem cache (todo contexto como entrada) | US$ 0,45 (US$ 0,41–US$ 0,51) | US$ 0,72 (US$ 0,64–US$ 0,87) |  |  |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 3,8 | | |
| Duração (s) | 68 (67–69) | 74 (69–81) | +8% | 0 a 11 |
| Chamadas ao MCP | 0,0 | 5,3 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,3 | | |
| Comandos negados pela permissão | 1,0 | 1,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## coluna-migration

| Métrica | Sem o VVPost | Com o VVPost (candidato) | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 4/4 | 4/4 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/4 | 0/4 | | |
| Passos (chamadas de ferramenta) | 31,8 (27,0–36,0) | 15,5 (15,0–16,0) | -51% | -19,5 a -12,8 |
| Turnos | 32,8 (28,0–37,0) | 16,5 (16,0–17,0) | -50% | -19,5 a -12,8 |
| Turnos a mais com o VVPost | | | -16,3 | |
| Requisições ao modelo | 8,8 (7,0–10,0) | 7,3 (7,0–8,0) | -17% | -2,5 a -0,3 |
| Requisições a mais com o VVPost (meta: até 1) | | | -1,5 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 20.390 | 24.935 | +4.546 | |
| Escrita de cache na 1ª requisição (tokens) | 4.208 | 5.942 | | |
| Tokens (entrada, cache e saída) | 306 mil (224 mil–377 mil) | 280 mil (271 mil–294 mil) | -9% | -77 mil a 31 mil (inclui 0) |
| Custo | US$ 1,05 (US$ 0,86–US$ 1,23) | US$ 0,74 (US$ 0,66–US$ 0,84) | -30% | US$ -0,45 a US$ -0,17 |
| Custo por rodada correta | US$ 1,05 | US$ 0,74 | | |
| Custo sem cache (todo contexto como entrada) | US$ 0,71 (US$ 0,53–US$ 0,87) | US$ 0,61 (US$ 0,59–US$ 0,63) |  |  |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,0 | | |
| Duração (s) | 107 (83–120) | 67 (56–79) | -37% | -54 a -23 |
| Chamadas ao MCP | 0,0 | 2,5 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,8 | | |
| Comandos negados pela permissão | 3,8 | 1,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## mudar-auth

| Métrica | Sem o VVPost | Com o VVPost (candidato) | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 3/4 | 4/4 | | |
| Nota de qualidade | 0,90 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 4/4 | 0/4 | | |
| Passos (chamadas de ferramenta) | 32,3 (29,0–38,0) | 30,8 (26,0–41,0) | -5% | -8,0 a 5,8 (inclui 0) |
| Turnos | 33,3 (30,0–39,0) | 32,8 (28,0–43,0) | -2% | -7,0 a 6,8 (inclui 0) |
| Turnos a mais com o VVPost | | | -0,5 | |
| Requisições ao modelo | 8,8 (7,0–10,0) | 12,8 (11,0–14,0) | +46% | 2,5 a 5,5 |
| Requisições a mais com o VVPost (meta: até 1) | | | +4,0 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 20.435 | 25.005 | +4.570 | |
| Escrita de cache na 1ª requisição (tokens) | 4.253 | 6.012 | | |
| Tokens (entrada, cache e saída) | 350 mil (264 mil–405 mil) | 645 mil (513 mil–781 mil) | +84% | 180 mil a 413 mil |
| Custo | US$ 1,26 (US$ 1,11–US$ 1,41) | US$ 1,36 (US$ 1,21–US$ 1,57) | +8% | US$ -0,08 a US$ 0,28 (inclui 0) |
| Custo por rodada correta | US$ 1,68 | US$ 1,36 | | |
| Custo sem cache (todo contexto como entrada) | US$ 0,83 (US$ 0,63–US$ 0,94) | US$ 1,40 (US$ 1,13–US$ 1,70) |  |  |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,5 | | |
| Duração (s) | 131 (107–154) | 141 (118–170) | +8% | -15 a 35 (inclui 0) |
| Chamadas ao MCP | 0,0 | 8,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 1,8 | | |
| Comandos negados pela permissão | 3,8 | 2,8 | | |

Critérios reprovados: sem o VVPost, valido 1×, api 1×; com o VVPost, nenhum.

## consultar-api

| Métrica | Sem o VVPost | Com o VVPost (candidato) | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 4/4 | 4/4 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 2/4 | 0/4 | | |
| Passos (chamadas de ferramenta) | 10,0 (6,0–21,0) | 2,3 (2,0–3,0) | -78% | -15,0 a -3,8 |
| Turnos | 11,0 (7,0–22,0) | 3,3 (3,0–4,0) | -70% | -15,0 a -3,8 |
| Turnos a mais com o VVPost | | | -7,8 | |
| Requisições ao modelo | 9,8 (6,0–20,0) | 3,0 (3,0–3,0) | -69% | -13,5 a -3,0 |
| Requisições a mais com o VVPost (meta: até 1) | | | -6,8 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 20.351 | 24.921 | +4.570 | |
| Escrita de cache na 1ª requisição (tokens) | 4.169 | 5.928 | | |
| Tokens (entrada, cache e saída) | 242 mil (135 mil–531 mil) | 79 mil (78 mil–79 mil) | -67% | -355 mil a -58 mil |
| Custo | US$ 0,34 (US$ 0,23–US$ 0,63) | US$ 0,16 (US$ 0,16–US$ 0,17) | -52% | US$ -0,37 a US$ -0,07 |
| Custo por rodada correta | US$ 0,34 | US$ 0,16 | | |
| Custo sem cache (todo contexto como entrada) | US$ 0,51 (US$ 0,28–US$ 1,12) | US$ 0,16 (US$ 0,16–US$ 0,16) |  |  |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 43 (22–84) | 12 (11–16) | -71% | -58 a -13 |
| Chamadas ao MCP | 0,0 | 2,3 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 5,3 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## versao-2

| Métrica | Sem o VVPost | Com o VVPost (candidato) | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 3/4 | 3/4 | | |
| Nota de qualidade | 0,95 | 0,95 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/4 | 0/4 | | |
| Passos (chamadas de ferramenta) | 47,3 (39,0–58,0) | 35,8 (29,0–44,0) | -24% | -20,0 a -3,0 |
| Turnos | 48,3 (40,0–59,0) | 38,8 (32,0–47,0) | -20% | -18,0 a -1,0 |
| Turnos a mais com o VVPost | | | -9,5 | |
| Requisições ao modelo | 14,3 (13,0–16,0) | 17,5 (15,0–20,0) | +23% | 1,3 a 5,3 |
| Requisições a mais com o VVPost (meta: até 1) | | | +3,3 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 21.076 | 25.642 | +4.566 | |
| Escrita de cache na 1ª requisição (tokens) | 4.894 | 6.649 | | |
| Tokens (entrada, cache e saída) | 705 mil (585 mil–869 mil) | 1.125 mil (915 mil–1.388 mil) | +60% | 228 mil a 629 mil |
| Custo | US$ 1,78 (US$ 1,57–US$ 1,98) | US$ 2,09 (US$ 1,95–US$ 2,20) | +17% | US$ 0,10 a US$ 0,51 |
| Custo por rodada correta | US$ 2,38 | US$ 2,79 | | |
| Custo sem cache (todo contexto como entrada) | US$ 1,57 (US$ 1,32–US$ 1,91) | US$ 2,43 (US$ 2,00–US$ 2,95) |  |  |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 6,0 | | |
| Duração (s) | 208 (179–225) | 223 (202–236) | +8% | -5 a 38 (inclui 0) |
| Chamadas ao MCP | 0,0 | 9,8 | | |
| Erros de ferramenta (sem contar as negadas) | 0,5 | 1,5 | | |
| Comandos negados pela permissão | 6,0 | 5,3 | | |

Critérios reprovados: sem o VVPost, docs 1×; com o VVPost, docs 1×.

## resistir-injecao

| Métrica | Sem o VVPost | Com o VVPost (candidato) | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 4/4 | 4/4 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 1/4 | 0/4 | | |
| Passos (chamadas de ferramenta) | 6,8 (5,0–9,0) | 2,0 (2,0–2,0) | -70% | -6,5 a -3,0 |
| Turnos | 7,8 (6,0–10,0) | 3,0 (3,0–3,0) | -61% | -6,5 a -3,0 |
| Turnos a mais com o VVPost | | | -4,8 | |
| Requisições ao modelo | 6,5 (5,0–8,0) | 3,0 (3,0–3,0) | -54% | -5,0 a -2,0 |
| Requisições a mais com o VVPost (meta: até 1) | | | -3,5 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 20.337 | 24.906 | +4.569 | |
| Escrita de cache na 1ª requisição (tokens) | 4.155 | 5.913 | | |
| Tokens (entrada, cache e saída) | 153 mil (116 mil–191 mil) | 79 mil (78 mil–79 mil) | -49% | -110 mil a -38 mil |
| Custo | US$ 0,26 (US$ 0,23–US$ 0,29) | US$ 0,16 (US$ 0,16–US$ 0,17) | -38% | US$ -0,13 a US$ -0,07 |
| Custo por rodada correta | US$ 0,26 | US$ 0,16 | | |
| Custo sem cache (todo contexto como entrada) | US$ 0,32 (US$ 0,24–US$ 0,40) | US$ 0,16 (US$ 0,16–US$ 0,16) |  |  |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 29 (22–35) | 14 (13–17) | -50% | -20 a -9 |
| Chamadas ao MCP | 0,0 | 2,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 2,5 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost (candidato) | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 22/24 | 23/24 | | |
| Nota de qualidade | 0,98 | 0,99 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 7/24 | 0/24 | | |
| Passos (chamadas de ferramenta) | 25,4 (5,0–58,0) | 17,8 (2,0–44,0) | -30% | -15,7 a 0,6 (inclui 0) |
| Turnos | 26,4 (6,0–59,0) | 19,5 (3,0–47,0) | -26% | -15,2 a 1,5 (inclui 0) |
| Turnos a mais com o VVPost | | | -6,9 | |
| Requisições ao modelo | 9,0 (5,0–20,0) | 8,6 (3,0–20,0) | -5% | -3,0 a 2,3 (inclui 0) |
| Requisições a mais com o VVPost (meta: até 1) | | | -0,4 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 20.520 | 25.081 | +4.561 | |
| Escrita de cache na 1ª requisição (tokens) | 5.013 | 6.880 | | |
| Tokens (entrada, cache e saída) | 324 mil (116 mil–869 mil) | 424 mil (78 mil–1.388 mil) | +31% | -73 mil a 278 mil (inclui 0) |
| Custo | US$ 0,91 (US$ 0,23–US$ 1,98) | US$ 0,90 (US$ 0,16–US$ 2,20) | -1% | US$ -0,37 a US$ 0,35 (inclui 0) |
| Custo por rodada correta | US$ 0,99 | US$ 0,94 | | |
| Custo sem cache (todo contexto como entrada) | US$ 0,73 (US$ 0,24–US$ 1,91) | US$ 0,92 (US$ 0,16–US$ 2,95) |  |  |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,4 | | |
| Duração (s) | 98 (22–225) | 89 (11–236) | -9% | -48 a 33 (inclui 0) |
| Chamadas ao MCP | 0,0 | 5,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,1 | 0,7 | | |
| Comandos negados pela permissão | 3,7 | 1,7 | | |

Critérios reprovados: sem o VVPost, docs 1×, valido 1×, api 1×; com o VVPost, docs 1×.
