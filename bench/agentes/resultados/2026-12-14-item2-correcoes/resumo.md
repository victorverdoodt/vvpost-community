# Resultados de E:\Repos\vvpost-item2b\bench\agentes\resultados\2026-12-14-item2-correcoes

Claude Code 2.1.310, modelo `claude-sonnet-5-5`, 16 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`. As rodadas baseline de `E:\Repos\vvpost-item2b\bench\agentes\resultados\2026-12-14-item2` vêm de outra pasta.

## coluna-migration

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 4/4 | 4/4 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/4 | 0/4 | | |
| Passos (chamadas de ferramenta) | 24,8 (23,0–27,0) | 15,0 (14,0–17,0) | -39% | -11,8 a -8,0 |
| Turnos | 25,8 (24,0–28,0) | 16,0 (15,0–18,0) | -38% | -11,8 a -8,0 |
| Turnos a mais com o VVPost | | | -9,8 | |
| Requisições ao modelo | 10,0 (9,0–12,0) | 11,3 (10,0–12,0) | +13% | -0,3 a 2,5 (inclui 0) |
| Requisições a mais com o VVPost (meta: até 1) | | | +1,3 | |
| Contexto da 1ª requisição (prefixo fixo, tokens; meta: até +3.500) | 16.496 | 21.773 | +5.277 | |
| Recusas de escrita e `help` do VVPost por rodada (meta: até 0,1) | | 0,00 (0–0) | | |
| Escrita de cache na 1ª requisição (tokens) | 4.255 | 6.487 | | |
| Tokens (entrada, cache e saída) | 269 mil (228 mil–346 mil) | 344 mil (309 mil–376 mil) | +28% | 19 mil a 121 mil |
| Custo | US$ 0,21 (US$ 0,18–US$ 0,24) | US$ 0,17 (US$ 0,16–US$ 0,18) | -20% | US$ -0,07 a US$ -0,02 |
| Custo por rodada correta | US$ 0,21 | US$ 0,17 | | |
| Custo sem cache (todo contexto como entrada) | US$ 0,61 (US$ 0,53–US$ 0,78) | US$ 0,73 (US$ 0,66–US$ 0,80) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,090 | US$ 0,081 | | |
| … releitura do contexto (leitura de cache) | US$ 0,024 | US$ 0,032 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,092 | US$ 0,053 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 58 (48–71) | 51 (47–57) | -12% | -17 a 1 (inclui 0) |
| Chamadas ao MCP | 0,0 | 2,5 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 3,3 | 2,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## mudar-auth

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 4/4 | 3/4 | | |
| Nota de qualidade | 1,00 | 0,90 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 4/4 | 0/4 | | |
| Passos (chamadas de ferramenta) | 25,3 (16,0–34,0) | 17,0 (14,0–19,0) | -33% | -16,8 a 0,5 (inclui 0) |
| Turnos | 26,3 (17,0–35,0) | 19,0 (16,0–21,0) | -28% | -15,8 a 1,5 (inclui 0) |
| Turnos a mais com o VVPost | | | -7,3 | |
| Requisições ao modelo | 12,3 (9,0–15,0) | 10,5 (8,0–12,0) | -14% | -4,5 a 1,0 (inclui 0) |
| Requisições a mais com o VVPost (meta: até 1) | | | -1,8 | |
| Contexto da 1ª requisição (prefixo fixo, tokens; meta: até +3.500) | 16.544 | 21.842 | +5.298 | |
| Recusas de escrita e `help` do VVPost por rodada (meta: até 0,1) | | 0,00 (0–0) | | |
| Escrita de cache na 1ª requisição (tokens) | 4.303 | 6.556 | | |
| Tokens (entrada, cache e saída) | 386 mil (260 mil–477 mil) | 336 mil (248 mil–399 mil) | -13% | -154 mil a 56 mil (inclui 0) |
| Custo | US$ 0,25 (US$ 0,21–US$ 0,30) | US$ 0,21 (US$ 0,18–US$ 0,24) | -18% | US$ -0,09 a US$ 0,00 (inclui 0) |
| Custo por rodada correta | US$ 0,25 | US$ 0,28 | | |
| Custo sem cache (todo contexto como entrada) | US$ 0,86 (US$ 0,59–US$ 1,06) | US$ 0,73 (US$ 0,55–US$ 0,88) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,111 | US$ 0,099 | | |
| … releitura do contexto (leitura de cache) | US$ 0,035 | US$ 0,030 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,108 | US$ 0,079 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 70 (58–83) | 64 (52–80) | -8% | -23 a 10 (inclui 0) |
| Chamadas ao MCP | 0,0 | 3,3 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 3,0 | 2,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, valido 1×, api 1×.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 8/8 | 7/8 | | |
| Nota de qualidade | 1,00 | 0,95 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 4/8 | 0/8 | | |
| Passos (chamadas de ferramenta) | 25,0 (16,0–34,0) | 16,0 (14,0–19,0) | -36% | -13,3 a -4,6 |
| Turnos | 26,0 (17,0–35,0) | 17,5 (15,0–21,0) | -33% | -12,8 a -4,1 |
| Turnos a mais com o VVPost | | | -8,5 | |
| Requisições ao modelo | 11,1 (9,0–15,0) | 10,9 (8,0–12,0) | -2% | -2,0 a 1,5 (inclui 0) |
| Requisições a mais com o VVPost (meta: até 1) | | | -0,3 | |
| Contexto da 1ª requisição (prefixo fixo, tokens; meta: até +3.500) | 16.520 | 21.808 | +5.288 | |
| Recusas de escrita e `help` do VVPost por rodada (meta: até 0,1) | | 0,00 (0–0) | | |
| Escrita de cache na 1ª requisição (tokens) | 4.279 | 6.522 | | |
| Tokens (entrada, cache e saída) | 328 mil (228 mil–477 mil) | 340 mil (248 mil–399 mil) | +4% | -60 mil a 81 mil (inclui 0) |
| Custo | US$ 0,23 (US$ 0,18–US$ 0,30) | US$ 0,19 (US$ 0,16–US$ 0,24) | -19% | US$ -0,08 a US$ -0,01 |
| Custo por rodada correta | US$ 0,23 | US$ 0,21 | | |
| Custo sem cache (todo contexto como entrada) | US$ 0,73 (US$ 0,53–US$ 1,06) | US$ 0,73 (US$ 0,55–US$ 0,88) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,101 | US$ 0,090 | | |
| … releitura do contexto (leitura de cache) | US$ 0,029 | US$ 0,031 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,100 | US$ 0,066 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 64 (48–83) | 58 (47–80) | -10% | -18 a 5 (inclui 0) |
| Chamadas ao MCP | 0,0 | 2,9 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 3,1 | 2,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, valido 1×, api 1×.
