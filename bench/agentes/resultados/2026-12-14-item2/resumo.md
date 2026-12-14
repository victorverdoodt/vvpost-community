# Resultados de E:\Repos\vvpost-item2\bench\agentes\resultados\2026-12-14-item2

Claude Code 2.1.310, modelo `claude-sonnet-5-5`, 32 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## trocar-dependencia

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 4/4 | 4/4 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/4 | 0/4 | | |
| Passos (chamadas de ferramenta) | 17,3 (12,0–31,0) | 24,3 (21,0–26,0) | +41% | -2,0 a 13,0 (inclui 0) |
| Turnos | 18,3 (13,0–32,0) | 25,3 (22,0–27,0) | +38% | -2,0 a 13,0 (inclui 0) |
| Turnos a mais com o VVPost | | | +7,0 | |
| Requisições ao modelo | 8,3 (6,0–10,0) | 10,0 (9,0–12,0) | +21% | 0,0 a 3,8 (inclui 0) |
| Requisições a mais com o VVPost (meta: até 1) | | | +1,8 | |
| Contexto da 1ª requisição (prefixo fixo, tokens; meta: até +3.500) | 16.641 | 21.918 | +5.276 | |
| Recusas de escrita e `help` do VVPost por rodada (meta: até 0,1) | | 1,00 (1–1) | | |
| Escrita de cache na 1ª requisição (tokens) | 7.460 | 10.453 | | |
| Tokens (entrada, cache e saída) | 206 mil (133 mil–279 mil) | 321 mil (283 mil–397 mil) | +56% | 50 mil a 184 mil |
| Custo | US$ 0,18 (US$ 0,11–US$ 0,23) | US$ 0,20 (US$ 0,18–US$ 0,23) | +14% | US$ -0,03 a US$ 0,08 (inclui 0) |
| Custo por rodada correta | US$ 0,18 | US$ 0,20 | | |
| Custo sem cache (todo contexto como entrada) | US$ 0,47 (US$ 0,30–US$ 0,65) | US$ 0,70 (US$ 0,61–US$ 0,86) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,085 | US$ 0,109 | | |
| … releitura do contexto (leitura de cache) | US$ 0,018 | US$ 0,029 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,077 | US$ 0,067 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 49 (30–65) | 52 (45–65) | +6% | -12 a 18 (inclui 0) |
| Chamadas ao MCP | 0,0 | 4,3 | | |
| Erros de ferramenta (sem contar as negadas) | 0,5 | 0,0 | | |
| Comandos negados pela permissão | 2,0 | 1,5 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## coluna-migration

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 4/4 | 4/4 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/4 | 0/4 | | |
| Passos (chamadas de ferramenta) | 24,8 (23,0–27,0) | 12,5 (10,0–14,0) | -49% | -14,5 a -10,5 |
| Turnos | 25,8 (24,0–28,0) | 13,5 (11,0–15,0) | -48% | -14,5 a -10,5 |
| Turnos a mais com o VVPost | | | -12,3 | |
| Requisições ao modelo | 10,0 (9,0–12,0) | 9,5 (7,0–11,0) | -5% | -2,5 a 1,3 (inclui 0) |
| Requisições a mais com o VVPost (meta: até 1) | | | -0,5 | |
| Contexto da 1ª requisição (prefixo fixo, tokens; meta: até +3.500) | 16.496 | 21.775 | +5.279 | |
| Recusas de escrita e `help` do VVPost por rodada (meta: até 0,1) | | 0,25 (0–1) | | |
| Escrita de cache na 1ª requisição (tokens) | 4.255 | 6.489 | | |
| Tokens (entrada, cache e saída) | 269 mil (228 mil–346 mil) | 282 mil (204 mil–325 mil) | +5% | -58 mil a 69 mil (inclui 0) |
| Custo | US$ 0,21 (US$ 0,18–US$ 0,24) | US$ 0,15 (US$ 0,13–US$ 0,15) | -29% | US$ -0,09 a US$ -0,04 |
| Custo por rodada correta | US$ 0,21 | US$ 0,15 | | |
| Custo sem cache (todo contexto como entrada) | US$ 0,61 (US$ 0,53–US$ 0,78) | US$ 0,60 (US$ 0,44–US$ 0,69) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,090 | US$ 0,075 | | |
| … releitura do contexto (leitura de cache) | US$ 0,024 | US$ 0,026 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,092 | US$ 0,045 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 58 (48–71) | 42 (37–45) | -28% | -25 a -8 |
| Chamadas ao MCP | 0,0 | 2,3 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 3,3 | 1,8 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## mudar-auth

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 4/4 | 4/4 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 4/4 | 0/4 | | |
| Passos (chamadas de ferramenta) | 25,3 (16,0–34,0) | 20,0 (16,0–23,0) | -21% | -13,8 a 3,8 (inclui 0) |
| Turnos | 26,3 (17,0–35,0) | 22,0 (18,0–25,0) | -16% | -12,8 a 4,8 (inclui 0) |
| Turnos a mais com o VVPost | | | -4,3 | |
| Requisições ao modelo | 12,3 (9,0–15,0) | 12,3 (10,0–14,0) | 0% | -2,8 a 3,0 (inclui 0) |
| Requisições a mais com o VVPost (meta: até 1) | | | 0,0 | |
| Contexto da 1ª requisição (prefixo fixo, tokens; meta: até +3.500) | 16.544 | 21.844 | +5.301 | |
| Recusas de escrita e `help` do VVPost por rodada (meta: até 0,1) | | 0,75 (0–1) | | |
| Escrita de cache na 1ª requisição (tokens) | 4.303 | 6.558 | | |
| Tokens (entrada, cache e saída) | 386 mil (260 mil–477 mil) | 396 mil (304 mil–468 mil) | +3% | -103 mil a 133 mil (inclui 0) |
| Custo | US$ 0,25 (US$ 0,21–US$ 0,30) | US$ 0,21 (US$ 0,18–US$ 0,23) | -17% | US$ -0,08 a US$ 0,00 (inclui 0) |
| Custo por rodada correta | US$ 0,25 | US$ 0,21 | | |
| Custo sem cache (todo contexto como entrada) | US$ 0,86 (US$ 0,59–US$ 1,06) | US$ 0,85 (US$ 0,66–US$ 1,00) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,111 | US$ 0,098 | | |
| … releitura do contexto (leitura de cache) | US$ 0,035 | US$ 0,036 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,108 | US$ 0,077 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 70 (58–83) | 59 (53–63) | -16% | -24 a 2 (inclui 0) |
| Chamadas ao MCP | 0,0 | 4,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 3,0 | 2,5 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## versao-2

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 2/4 | 3/4 | | |
| Nota de qualidade | 0,80 | 0,95 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/4 | 0/4 | | |
| Passos (chamadas de ferramenta) | 35,3 (27,0–50,0) | 28,5 (22,0–34,0) | -19% | -17,5 a 2,0 (inclui 0) |
| Turnos | 36,3 (28,0–51,0) | 30,5 (23,0–35,0) | -16% | -16,8 a 3,0 (inclui 0) |
| Turnos a mais com o VVPost | | | -5,8 | |
| Requisições ao modelo | 15,8 (14,0–18,0) | 16,0 (13,0–20,0) | +2% | -2,5 a 3,3 (inclui 0) |
| Requisições a mais com o VVPost (meta: até 1) | | | +0,3 | |
| Contexto da 1ª requisição (prefixo fixo, tokens; meta: até +3.500) | 17.182 | 22.482 | +5.300 | |
| Recusas de escrita e `help` do VVPost por rodada (meta: até 0,1) | | 0,75 (0–2) | | |
| Escrita de cache na 1ª requisição (tokens) | 4.941 | 7.196 | | |
| Tokens (entrada, cache e saída) | 591 mil (526 mil–705 mil) | 696 mil (588 mil–902 mil) | +18% | -18 mil a 246 mil (inclui 0) |
| Custo | US$ 0,37 (US$ 0,32–US$ 0,45) | US$ 0,36 (US$ 0,33–US$ 0,42) | -3% | US$ -0,07 a US$ 0,04 (inclui 0) |
| Custo por rodada correta | US$ 0,74 | US$ 0,48 | | |
| Custo sem cache (todo contexto como entrada) | US$ 1,31 (US$ 1,16–US$ 1,52) | US$ 1,50 (US$ 1,28–US$ 1,93) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,157 | US$ 0,162 | | |
| … releitura do contexto (leitura de cache) | US$ 0,054 | US$ 0,064 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,158 | US$ 0,131 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 113 (94–157) | 99 (91–112) | -13% | -45 a 7 (inclui 0) |
| Chamadas ao MCP | 0,0 | 7,5 | | |
| Erros de ferramenta (sem contar as negadas) | 0,3 | 0,0 | | |
| Comandos negados pela permissão | 4,5 | 3,3 | | |

Critérios reprovados: sem o VVPost, aceite 1×, valido 1×, api 1×, docs 1×; com o VVPost, api 1×.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 14/16 | 15/16 | | |
| Nota de qualidade | 0,95 | 0,99 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 4/16 | 0/16 | | |
| Passos (chamadas de ferramenta) | 25,6 (12,0–50,0) | 21,3 (10,0–34,0) | -17% | -9,9 a 1,3 (inclui 0) |
| Turnos | 26,6 (13,0–51,0) | 22,8 (11,0–35,0) | -14% | -9,5 a 1,9 (inclui 0) |
| Turnos a mais com o VVPost | | | -3,8 | |
| Requisições ao modelo | 11,6 (6,0–18,0) | 11,9 (7,0–20,0) | +3% | -1,8 a 2,6 (inclui 0) |
| Requisições a mais com o VVPost (meta: até 1) | | | +0,4 | |
| Contexto da 1ª requisição (prefixo fixo, tokens; meta: até +3.500) | 16.716 | 22.005 | +5.289 | |
| Recusas de escrita e `help` do VVPost por rodada (meta: até 0,1) | | 0,69 (0–2) | | |
| Escrita de cache na 1ª requisição (tokens) | 5.240 | 7.674 | | |
| Tokens (entrada, cache e saída) | 363 mil (133 mil–705 mil) | 424 mil (204 mil–902 mil) | +17% | -55 mil a 181 mil (inclui 0) |
| Custo | US$ 0,25 (US$ 0,11–US$ 0,45) | US$ 0,23 (US$ 0,13–US$ 0,42) | -9% | US$ -0,08 a US$ 0,03 (inclui 0) |
| Custo por rodada correta | US$ 0,29 | US$ 0,25 | | |
| Custo sem cache (todo contexto como entrada) | US$ 0,81 (US$ 0,30–US$ 1,52) | US$ 0,91 (US$ 0,44–US$ 1,93) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,111 | US$ 0,111 | | |
| … releitura do contexto (leitura de cache) | US$ 0,032 | US$ 0,039 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,109 | US$ 0,080 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 73 (30–157) | 63 (37–112) | -13% | -29 a 7 (inclui 0) |
| Chamadas ao MCP | 0,0 | 4,5 | | |
| Erros de ferramenta (sem contar as negadas) | 0,2 | 0,0 | | |
| Comandos negados pela permissão | 3,2 | 2,3 | | |

Critérios reprovados: sem o VVPost, aceite 1×, valido 1×, api 1×, docs 1×; com o VVPost, api 1×.
