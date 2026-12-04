# Resultados de E:\Repos\vvpost\_bench-2026-12-04\bench\agentes\resultados\2026-12-04-refeito-backend

Claude Code 2.1.310, modelo `claude-sonnet-5-5`, 60 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## consumidor-fila

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 14,8 (14,0–17,0) | 18,6 (15,0–21,0) | +26% | 1,6 a 6,0 |
| Turnos | 15,8 (15,0–18,0) | 19,6 (16,0–22,0) | +24% | 1,6 a 6,0 |
| Turnos a mais com o VVPost (meta: até 1) | | | +3,8 | |
| Tokens (entrada, cache e saída) | 189 mil (155 mil–215 mil) | 374 mil (276 mil–504 mil) | +98% | 120 mil a 260 mil |
| Custo | US$ 0,12 (US$ 0,12–US$ 0,13) | US$ 0,15 (US$ 0,13–US$ 0,17) | +27% | US$ 0,02 a US$ 0,05 |
| Custo sem cache (todo contexto como entrada) | US$ 0,41 (US$ 0,35–US$ 0,47) | US$ 0,78 (US$ 0,58–US$ 1,04) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,061 | US$ 0,077 | | |
| … releitura do contexto (leitura de cache) | US$ 0,017 | US$ 0,035 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,044 | US$ 0,042 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,6 | | |
| Duração (s) | 35 (33–38) | 41 (35–45) | +16% | 2 a 10 |
| Chamadas ao MCP | 0,0 | 5,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 1,2 | | |
| Comandos negados pela permissão | 1,2 | 1,2 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## coluna-migration

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 21,8 (19,0–23,0) | 18,4 (16,0–20,0) | -16% | -5,2 a -1,6 |
| Turnos | 22,8 (20,0–24,0) | 19,4 (17,0–21,0) | -15% | -5,2 a -1,6 |
| Turnos a mais com o VVPost (meta: até 1) | | | -3,4 | |
| Tokens (entrada, cache e saída) | 273 mil (236 mil–311 mil) | 401 mil (362 mil–469 mil) | +47% | 86 mil a 173 mil |
| Custo | US$ 0,18 (US$ 0,17–US$ 0,20) | US$ 0,17 (US$ 0,15–US$ 0,19) | -6% | US$ -0,03 a US$ 0,00 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,61 (US$ 0,53–US$ 0,69) | US$ 0,84 (US$ 0,77–US$ 0,98) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,084 | US$ 0,089 | | |
| … releitura do contexto (leitura de cache) | US$ 0,024 | US$ 0,037 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,076 | US$ 0,048 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,8 | | |
| Duração (s) | 52 (48–56) | 45 (37–50) | -12% | -11 a -2 |
| Chamadas ao MCP | 0,0 | 4,2 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,4 | | |
| Comandos negados pela permissão | 1,8 | 1,8 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## regra-permissao

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 9,8 (4,0–14,0) | 11,4 (11,0–12,0) | +16% | -1,0 a 4,8 (inclui 0) |
| Turnos | 10,8 (5,0–15,0) | 12,4 (12,0–13,0) | +15% | -1,0 a 4,8 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | +1,6 | |
| Tokens (entrada, cache e saída) | 121 mil (93 mil–144 mil) | 196 mil (166 mil–228 mil) | +62% | 50 mil a 100 mil |
| Custo | US$ 0,07 (US$ 0,06–US$ 0,09) | US$ 0,09 (US$ 0,08–US$ 0,09) | +22% | US$ 0,01 a US$ 0,03 |
| Custo sem cache (todo contexto como entrada) | US$ 0,26 (US$ 0,20–US$ 0,31) | US$ 0,41 (US$ 0,35–US$ 0,47) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,039 | US$ 0,051 | | |
| … releitura do contexto (leitura de cache) | US$ 0,011 | US$ 0,018 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,021 | US$ 0,018 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,0 | | |
| Duração (s) | 21 (19–25) | 23 (21–25) | +9% | -1 a 4 (inclui 0) |
| Chamadas ao MCP | 0,0 | 3,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 0,0 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## job-agendado

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 15,8 (15,0–17,0) | 18,4 (16,0–22,0) | +16% | 0,6 a 4,8 |
| Turnos | 16,8 (16,0–18,0) | 19,4 (17,0–23,0) | +15% | 0,6 a 4,8 |
| Turnos a mais com o VVPost (meta: até 1) | | | +2,6 | |
| Tokens (entrada, cache e saída) | 209 mil (158 mil–251 mil) | 324 mil (231 mil–382 mil) | +55% | 57 mil a 168 mil |
| Custo | US$ 0,14 (US$ 0,13–US$ 0,17) | US$ 0,16 (US$ 0,14–US$ 0,19) | +13% | US$ 0,00 a US$ 0,04 |
| Custo sem cache (todo contexto como entrada) | US$ 0,47 (US$ 0,36–US$ 0,56) | US$ 0,69 (US$ 0,50–US$ 0,81) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,065 | US$ 0,081 | | |
| … releitura do contexto (leitura de cache) | US$ 0,019 | US$ 0,030 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,059 | US$ 0,051 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,8 | | |
| Duração (s) | 44 (41–48) | 45 (38–59) | +3% | -5 a 9 (inclui 0) |
| Chamadas ao MCP | 0,0 | 3,4 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 1,2 | 1,2 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## variavel-config

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 10,8 (8,0–15,0) | 14,2 (10,0–18,0) | +31% | -0,2 a 7,0 (inclui 0) |
| Turnos | 11,8 (9,0–16,0) | 15,2 (11,0–19,0) | +29% | -0,2 a 7,0 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | +3,4 | |
| Tokens (entrada, cache e saída) | 209 mil (183 mil–261 mil) | 252 mil (194 mil–327 mil) | +21% | -4 mil a 92 mil (inclui 0) |
| Custo | US$ 0,08 (US$ 0,07–US$ 0,10) | US$ 0,10 (US$ 0,08–US$ 0,12) | +17% | US$ -0,00 a US$ 0,03 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,44 (US$ 0,38–US$ 0,55) | US$ 0,52 (US$ 0,40–US$ 0,67) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,038 | US$ 0,050 | | |
| … releitura do contexto (leitura de cache) | US$ 0,020 | US$ 0,024 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,024 | US$ 0,021 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,2 | | |
| Duração (s) | 32 (28–38) | 33 (29–38) | +3% | -3 a 5 (inclui 0) |
| Chamadas ao MCP | 0,0 | 3,6 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,2 | | |
| Comandos negados pela permissão | 0,2 | 0,4 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## trocar-dependencia

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 24,6 (17,0–28,0) | 27,6 (20,0–33,0) | +12% | -2,2 a 8,4 (inclui 0) |
| Turnos | 25,6 (18,0–29,0) | 29,0 (22,0–34,0) | +13% | -1,4 a 8,6 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | +3,4 | |
| Tokens (entrada, cache e saída) | 212 mil (168 mil–283 mil) | 517 mil (339 mil–611 mil) | +144% | 206 mil a 388 mil |
| Custo | US$ 0,16 (US$ 0,14–US$ 0,20) | US$ 0,22 (US$ 0,18–US$ 0,25) | +37% | US$ 0,03 a US$ 0,09 |
| Custo sem cache (todo contexto como entrada) | US$ 0,48 (US$ 0,38–US$ 0,63) | US$ 1,09 (US$ 0,72–US$ 1,27) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,077 | US$ 0,110 | | |
| … releitura do contexto (leitura de cache) | US$ 0,019 | US$ 0,048 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,068 | US$ 0,066 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,2 | | |
| Duração (s) | 43 (35–56) | 57 (50–64) | +33% | 5 a 23 |
| Chamadas ao MCP | 0,0 | 8,4 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 1,2 | | |
| Comandos negados pela permissão | 0,8 | 0,8 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 30/30 | 30/30 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/30 | 0/30 | | |
| Passos (chamadas de ferramenta) | 16,3 (4,0–28,0) | 18,1 (10,0–33,0) | +11% | -1,1 a 4,8 (inclui 0) |
| Turnos | 17,3 (5,0–29,0) | 19,2 (11,0–34,0) | +11% | -1,1 a 4,9 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | +1,9 | |
| Tokens (entrada, cache e saída) | 202 mil (93 mil–311 mil) | 344 mil (166 mil–611 mil) | +70% | 97 mil a 193 mil |
| Custo | US$ 0,13 (US$ 0,06–US$ 0,20) | US$ 0,15 (US$ 0,08–US$ 0,25) | +17% | US$ -0,00 a US$ 0,04 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,44 (US$ 0,20–US$ 0,69) | US$ 0,72 (US$ 0,35–US$ 1,27) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,061 | US$ 0,076 | | |
| … releitura do contexto (leitura de cache) | US$ 0,018 | US$ 0,032 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,049 | US$ 0,041 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,9 | | |
| Duração (s) | 38 (19–56) | 41 (21–64) | +8% | -3 a 9 (inclui 0) |
| Chamadas ao MCP | 0,0 | 4,6 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,5 | | |
| Comandos negados pela permissão | 0,9 | 0,9 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.
