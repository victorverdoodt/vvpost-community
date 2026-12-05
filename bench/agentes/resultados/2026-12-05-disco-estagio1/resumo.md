# Resultados de E:\Repos\vvpost\bench\agentes\resultados\2026-12-05-disco-estagio1

Claude Code 2.1.310, modelo `claude-sonnet-5-5`, 48 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## trocar-dependencia

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 4/4 | 4/4 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/4 | 0/4 | | |
| Passos (chamadas de ferramenta) | 25,8 (24,0–28,0) | 27,5 (20,0–31,0) | +7% | -3,5 a 5,3 (inclui 0) |
| Turnos | 26,8 (25,0–29,0) | 28,8 (21,0–32,0) | +7% | -3,5 a 5,8 (inclui 0) |
| Turnos a mais com o VVPost | | | +2,0 | |
| Requisições ao modelo | 8,0 (7,0–9,0) | 14,8 (11,0–17,0) | +84% | 4,0 a 9,0 |
| Requisições a mais com o VVPost (meta: até 1) | | | +6,8 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 20.385 | 24.931 | +4.546 | |
| Escrita de cache na 1ª requisição (tokens) | 8.395 | 10.833 | | |
| Tokens (entrada, cache e saída) | 239 mil (190 mil–284 mil) | 569 mil (410 mil–636 mil) | +139% | 218 mil a 411 mil |
| Custo | US$ 0,19 (US$ 0,14–US$ 0,24) | US$ 0,26 (US$ 0,21–US$ 0,32) | +37% | US$ 0,02 a US$ 0,12 |
| Custo por rodada correta | US$ 0,19 | US$ 0,26 | | |
| Custo sem cache (todo contexto como entrada) | US$ 0,54 (US$ 0,43–US$ 0,63) | US$ 1,20 (US$ 0,87–US$ 1,33) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,097 | US$ 0,130 | | |
| … releitura do contexto (leitura de cache) | US$ 0,021 | US$ 0,053 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,074 | US$ 0,079 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,0 | | |
| Duração (s) | 47 (39–51) | 64 (52–73) | +34% | 7 a 25 |
| Chamadas ao MCP | 0,0 | 6,5 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,5 | | |
| Comandos negados pela permissão | 0,8 | 1,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## coluna-migration

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 4/4 | 4/4 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/4 | 0/4 | | |
| Passos (chamadas de ferramenta) | 22,8 (21,0–25,0) | 16,3 (14,0–20,0) | -29% | -9,3 a -3,5 |
| Turnos | 23,8 (22,0–26,0) | 17,3 (15,0–21,0) | -27% | -9,3 a -3,5 |
| Turnos a mais com o VVPost | | | -6,5 | |
| Requisições ao modelo | 10,0 (8,0–12,0) | 10,5 (9,0–15,0) | +5% | -2,0 a 3,5 (inclui 0) |
| Requisições a mais com o VVPost (meta: até 1) | | | +0,5 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 20.241 | 24.785 | +4.544 | |
| Escrita de cache na 1ª requisição (tokens) | 4.256 | 5.989 | | |
| Tokens (entrada, cache e saída) | 297 mil (232 mil–370 mil) | 359 mil (306 mil–499 mil) | +21% | -20 mil a 162 mil (inclui 0) |
| Custo | US$ 0,19 (US$ 0,16–US$ 0,23) | US$ 0,16 (US$ 0,15–US$ 0,18) | -16% | US$ -0,06 a US$ -0,00 |
| Custo por rodada correta | US$ 0,19 | US$ 0,16 | | |
| Custo sem cache (todo contexto como entrada) | US$ 0,66 (US$ 0,52–US$ 0,82) | US$ 0,76 (US$ 0,65–US$ 1,04) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,084 | US$ 0,082 | | |
| … releitura do contexto (leitura de cache) | US$ 0,027 | US$ 0,033 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,083 | US$ 0,047 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,5 | | |
| Duração (s) | 56 (46–67) | 41 (38–48) | -26% | -24 a -5 |
| Chamadas ao MCP | 0,0 | 2,5 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 3,0 | 1,8 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## versao-2

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 2/4 | 4/4 | | |
| Nota de qualidade | 0,85 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/4 | 0/4 | | |
| Passos (chamadas de ferramenta) | 42,3 (30,0–56,0) | 33,0 (30,0–37,0) | -22% | -20,8 a 2,5 (inclui 0) |
| Turnos | 43,3 (31,0–57,0) | 35,0 (31,0–40,0) | -19% | -19,8 a 3,8 (inclui 0) |
| Turnos a mais com o VVPost | | | -8,3 | |
| Requisições ao modelo | 16,8 (14,0–21,0) | 17,5 (17,0–18,0) | +4% | -2,0 a 3,0 (inclui 0) |
| Requisições a mais com o VVPost (meta: até 1) | | | +0,8 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 20.924 | 25.494 | +4.570 | |
| Escrita de cache na 1ª requisição (tokens) | 4.939 | 6.698 | | |
| Tokens (entrada, cache e saída) | 719 mil (618 mil–915 mil) | 894 mil (846 mil–944 mil) | +24% | 38 mil a 278 mil |
| Custo | US$ 0,40 (US$ 0,34–US$ 0,46) | US$ 0,42 (US$ 0,37–US$ 0,47) | +4% | US$ -0,04 a US$ 0,08 (inclui 0) |
| Custo por rodada correta | US$ 0,81 | US$ 0,42 | | |
| Custo sem cache (todo contexto como entrada) | US$ 1,58 (US$ 1,41–US$ 1,95) | US$ 1,91 (US$ 1,79–US$ 2,04) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,167 | US$ 0,184 | | |
| … releitura do contexto (leitura de cache) | US$ 0,066 | US$ 0,083 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,172 | US$ 0,153 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,0 | | |
| Duração (s) | 112 (92–124) | 112 (102–125) | +0% | -13 a 17 (inclui 0) |
| Chamadas ao MCP | 0,0 | 9,3 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,5 | | |
| Comandos negados pela permissão | 4,8 | 2,5 | | |

Critérios reprovados: sem o VVPost, valido 1×, api 1×, aceite 1×; com o VVPost, nenhum.

## mudar-auth

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 4/4 | 4/4 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 4/4 | 0/4 | | |
| Passos (chamadas de ferramenta) | 25,8 (19,0–39,0) | 20,8 (18,0–23,0) | -19% | -13,8 a 1,5 (inclui 0) |
| Turnos | 26,8 (20,0–40,0) | 22,8 (20,0–25,0) | -15% | -12,8 a 2,5 (inclui 0) |
| Turnos a mais com o VVPost | | | -4,0 | |
| Requisições ao modelo | 13,8 (9,0–19,0) | 13,0 (12,0–14,0) | -5% | -4,5 a 2,8 (inclui 0) |
| Requisições a mais com o VVPost (meta: até 1) | | | -0,8 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 20.287 | 24.855 | +4.568 | |
| Escrita de cache na 1ª requisição (tokens) | 4.302 | 6.059 | | |
| Tokens (entrada, cache e saída) | 462 mil (288 mil–663 mil) | 482 mil (459 mil–515 mil) | +4% | -122 mil a 149 mil (inclui 0) |
| Custo | US$ 0,24 (US$ 0,21–US$ 0,30) | US$ 0,22 (US$ 0,21–US$ 0,23) | -10% | US$ -0,06 a US$ 0,01 (inclui 0) |
| Custo por rodada correta | US$ 0,24 | US$ 0,22 | | |
| Custo sem cache (todo contexto como entrada) | US$ 1,00 (US$ 0,64–US$ 1,42) | US$ 1,02 (US$ 0,98–US$ 1,09) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,102 | US$ 0,103 | | |
| … releitura do contexto (leitura de cache) | US$ 0,043 | US$ 0,045 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,098 | US$ 0,070 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,0 | | |
| Duração (s) | 72 (57–88) | 59 (56–66) | -18% | -24 a -1 |
| Chamadas ao MCP | 0,0 | 5,8 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,8 | | |
| Comandos negados pela permissão | 3,5 | 1,3 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 14/16 | 16/16 | | |
| Nota de qualidade | 0,96 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 4/16 | 0/16 | | |
| Passos (chamadas de ferramenta) | 29,1 (19,0–56,0) | 24,4 (14,0–37,0) | -16% | -11,1 a 1,3 (inclui 0) |
| Turnos | 30,1 (20,0–57,0) | 25,9 (15,0–40,0) | -14% | -10,6 a 2,0 (inclui 0) |
| Turnos a mais com o VVPost | | | -4,2 | |
| Requisições ao modelo | 12,1 (7,0–21,0) | 13,9 (9,0–18,0) | +15% | -0,8 a 4,4 (inclui 0) |
| Requisições a mais com o VVPost (meta: até 1) | | | +1,8 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 20.459 | 25.016 | +4.557 | |
| Escrita de cache na 1ª requisição (tokens) | 5.473 | 7.395 | | |
| Tokens (entrada, cache e saída) | 429 mil (190 mil–915 mil) | 576 mil (306 mil–944 mil) | +34% | -5 mil a 297 mil (inclui 0) |
| Custo | US$ 0,26 (US$ 0,14–US$ 0,46) | US$ 0,27 (US$ 0,15–US$ 0,47) | +3% | US$ -0,06 a US$ 0,08 (inclui 0) |
| Custo por rodada correta | US$ 0,30 | US$ 0,27 | | |
| Custo sem cache (todo contexto como entrada) | US$ 0,94 (US$ 0,43–US$ 1,95) | US$ 1,22 (US$ 0,65–US$ 2,04) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,113 | US$ 0,125 | | |
| … releitura do contexto (leitura de cache) | US$ 0,039 | US$ 0,054 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,107 | US$ 0,087 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,4 | | |
| Duração (s) | 72 (39–124) | 69 (38–125) | -4% | -21 a 17 (inclui 0) |
| Chamadas ao MCP | 0,0 | 6,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,4 | | |
| Comandos negados pela permissão | 3,0 | 1,6 | | |

Critérios reprovados: sem o VVPost, valido 1×, api 1×, aceite 1×; com o VVPost, nenhum.
