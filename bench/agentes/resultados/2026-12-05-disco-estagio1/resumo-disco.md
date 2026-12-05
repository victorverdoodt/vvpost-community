# Resultados de E:\Repos\vvpost\bench\agentes\resultados\2026-12-05-disco-estagio1

Claude Code 2.1.310, modelo `claude-sonnet-5-5`, 48 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## trocar-dependencia

| Métrica | Sem o VVPost | Com o VVPost (disco) | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 4/4 | 4/4 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/4 | 0/4 | | |
| Passos (chamadas de ferramenta) | 25,8 (24,0–28,0) | 51,0 (45,0–57,0) | +98% | 19,8 a 31,0 |
| Turnos | 26,8 (25,0–29,0) | 53,5 (47,0–60,0) | +100% | 20,8 a 33,0 |
| Turnos a mais com o VVPost | | | +26,8 | |
| Requisições ao modelo | 8,0 (7,0–9,0) | 39,8 (37,0–42,0) | +397% | 29,8 a 33,5 |
| Requisições a mais com o VVPost (meta: até 1) | | | +31,8 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 20.385 | 20.355 | -30 | |
| Escrita de cache na 1ª requisição (tokens) | 8.395 | 4.370 | | |
| Tokens (entrada, cache e saída) | 239 mil (190 mil–284 mil) | 2.116 mil (1.935 mil–2.329 mil) | +787% | 1.714 mil a 2.051 mil |
| Custo | US$ 0,19 (US$ 0,14–US$ 0,24) | US$ 0,63 (US$ 0,55–US$ 0,67) | +226% | US$ 0,38 a US$ 0,49 |
| Custo por rodada correta | US$ 0,19 | US$ 0,63 | | |
| Custo sem cache (todo contexto como entrada) | US$ 0,54 (US$ 0,43–US$ 0,63) | US$ 4,37 (US$ 3,99–US$ 4,80) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,097 | US$ 0,249 | | |
| … releitura do contexto (leitura de cache) | US$ 0,021 | US$ 0,204 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,074 | US$ 0,172 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 47 (39–51) | 187 (174–199) | +293% | 130 a 149 |
| Chamadas ao MCP | 0,0 | 0,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 0,8 | 7,5 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## coluna-migration

| Métrica | Sem o VVPost | Com o VVPost (disco) | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 4/4 | 4/4 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/4 | 0/4 | | |
| Passos (chamadas de ferramenta) | 22,8 (21,0–25,0) | 51,5 (41,0–59,0) | +126% | 21,5 a 34,5 |
| Turnos | 23,8 (22,0–26,0) | 54,0 (43,0–63,0) | +127% | 22,5 a 37,0 |
| Turnos a mais com o VVPost | | | +30,3 | |
| Requisições ao modelo | 10,0 (8,0–12,0) | 34,5 (26,0–46,0) | +245% | 17,5 a 32,0 |
| Requisições a mais com o VVPost (meta: até 1) | | | +24,5 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 20.241 | 20.211 | -30 | |
| Escrita de cache na 1ª requisição (tokens) | 4.256 | 4.226 | | |
| Tokens (entrada, cache e saída) | 297 mil (232 mil–370 mil) | 1.748 mil (1.155 mil–2.643 mil) | +489% | 972 mil a 2.047 mil |
| Custo | US$ 0,19 (US$ 0,16–US$ 0,23) | US$ 0,54 (US$ 0,43–US$ 0,69) | +175% | US$ 0,25 a US$ 0,44 |
| Custo por rodada correta | US$ 0,19 | US$ 0,54 | | |
| Custo sem cache (todo contexto como entrada) | US$ 0,66 (US$ 0,52–US$ 0,82) | US$ 3,62 (US$ 2,42–US$ 5,43) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,084 | US$ 0,214 | | |
| … releitura do contexto (leitura de cache) | US$ 0,027 | US$ 0,168 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,083 | US$ 0,153 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 56 (46–67) | 168 (140–226) | +200% | 83 a 149 |
| Chamadas ao MCP | 0,0 | 0,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 4,0 | | |
| Comandos negados pela permissão | 3,0 | 6,3 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## versao-2

| Métrica | Sem o VVPost | Com o VVPost (disco) | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 2/4 | 0/4 | | |
| Nota de qualidade | 0,85 | 0,65 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/4 | 0/4 | | |
| Passos (chamadas de ferramenta) | 42,3 (30,0–56,0) | 67,3 (58,0–82,0) | +59% | 11,8 a 39,8 |
| Turnos | 43,3 (31,0–57,0) | 71,3 (62,0–86,0) | +65% | 14,8 a 42,8 |
| Turnos a mais com o VVPost | | | +28,0 | |
| Requisições ao modelo | 16,8 (14,0–21,0) | 41,5 (30,0–60,0) | +148% | 15,3 a 36,8 |
| Requisições a mais com o VVPost (meta: até 1) | | | +24,8 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 20.924 | 20.919 | -5 | |
| Escrita de cache na 1ª requisição (tokens) | 4.939 | 4.934 | | |
| Tokens (entrada, cache e saída) | 719 mil (618 mil–915 mil) | 2.538 mil (1.643 mil–3.913 mil) | +253% | 1.119 mil a 2.711 mil |
| Custo | US$ 0,40 (US$ 0,34–US$ 0,46) | US$ 0,77 (US$ 0,63–US$ 0,98) | +91% | US$ 0,25 a US$ 0,51 |
| Custo por rodada correta | US$ 0,81 | — | | |
| Custo sem cache (todo contexto como entrada) | US$ 1,58 (US$ 1,41–US$ 1,95) | US$ 5,28 (US$ 3,48–US$ 8,04) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,167 | US$ 0,276 | | |
| … releitura do contexto (leitura de cache) | US$ 0,066 | US$ 0,244 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,172 | US$ 0,254 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 112 (92–124) | 258 (210–314) | +131% | 108 a 185 |
| Chamadas ao MCP | 0,0 | 0,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 1,3 | | |
| Comandos negados pela permissão | 4,8 | 17,3 | | |

Critérios reprovados: sem o VVPost, valido 1×, api 1×, aceite 1×; com o VVPost, testes 1×, docs 3×, aceite 3×.

## mudar-auth

| Métrica | Sem o VVPost | Com o VVPost (disco) | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 4/4 | 4/4 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 4/4 | 0/4 | | |
| Passos (chamadas de ferramenta) | 25,8 (19,0–39,0) | 66,5 (56,0–79,0) | +158% | 27,5 a 52,8 |
| Turnos | 26,8 (20,0–40,0) | 69,0 (58,0–83,0) | +158% | 28,8 a 55,0 |
| Turnos a mais com o VVPost | | | +42,3 | |
| Requisições ao modelo | 13,8 (9,0–19,0) | 39,5 (32,0–47,0) | +187% | 19,0 a 32,5 |
| Requisições a mais com o VVPost (meta: até 1) | | | +25,8 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 20.287 | 20.279 | -8 | |
| Escrita de cache na 1ª requisição (tokens) | 4.302 | 4.294 | | |
| Tokens (entrada, cache e saída) | 462 mil (288 mil–663 mil) | 2.029 mil (1.541 mil–2.792 mil) | +340% | 1.104 mil a 2.074 mil |
| Custo | US$ 0,24 (US$ 0,21–US$ 0,30) | US$ 0,63 (US$ 0,53–US$ 0,80) | +160% | US$ 0,28 a US$ 0,51 |
| Custo por rodada correta | US$ 0,24 | US$ 0,63 | | |
| Custo sem cache (todo contexto como entrada) | US$ 1,00 (US$ 0,64–US$ 1,42) | US$ 4,22 (US$ 3,23–US$ 5,77) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,102 | US$ 0,233 | | |
| … releitura do contexto (leitura de cache) | US$ 0,043 | US$ 0,195 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,098 | US$ 0,203 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 72 (57–88) | 222 (183–267) | +207% | 111 a 188 |
| Chamadas ao MCP | 0,0 | 0,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 2,3 | | |
| Comandos negados pela permissão | 3,5 | 8,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost (disco) | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 14/16 | 12/16 | | |
| Nota de qualidade | 0,96 | 0,91 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 4/16 | 0/16 | | |
| Passos (chamadas de ferramenta) | 29,1 (19,0–56,0) | 59,1 (41,0–82,0) | +103% | 22,1 a 36,9 |
| Turnos | 30,1 (20,0–57,0) | 61,9 (43,0–86,0) | +106% | 23,7 a 39,1 |
| Turnos a mais com o VVPost | | | +31,8 | |
| Requisições ao modelo | 12,1 (7,0–21,0) | 38,8 (26,0–60,0) | +220% | 22,4 a 31,1 |
| Requisições a mais com o VVPost (meta: até 1) | | | +26,7 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 20.459 | 20.441 | -18 | |
| Escrita de cache na 1ª requisição (tokens) | 5.473 | 4.456 | | |
| Tokens (entrada, cache e saída) | 429 mil (190 mil–915 mil) | 2.108 mil (1.155 mil–3.913 mil) | +391% | 1.362 mil a 2.029 mil |
| Custo | US$ 0,26 (US$ 0,14–US$ 0,46) | US$ 0,64 (US$ 0,43–US$ 0,98) | +148% | US$ 0,30 a US$ 0,46 |
| Custo por rodada correta | US$ 0,30 | US$ 0,86 | | |
| Custo sem cache (todo contexto como entrada) | US$ 0,94 (US$ 0,43–US$ 1,95) | US$ 4,37 (US$ 2,42–US$ 8,04) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,113 | US$ 0,243 | | |
| … releitura do contexto (leitura de cache) | US$ 0,039 | US$ 0,203 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,107 | US$ 0,196 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 72 (39–124) | 209 (140–314) | +190% | 110 a 164 |
| Chamadas ao MCP | 0,0 | 0,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 1,9 | | |
| Comandos negados pela permissão | 3,0 | 9,8 | | |

Critérios reprovados: sem o VVPost, valido 1×, api 1×, aceite 1×; com o VVPost, testes 1×, docs 3×, aceite 3×.
