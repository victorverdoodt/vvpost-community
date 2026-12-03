# Resultados de 2026-12-03-sync-code

Claude Code 2.1.335, modelo `claude-sonnet-5-5`, 20 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## alterar-endpoint

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 2/2 | 1/2 | | |
| Nota de qualidade | 1,00 | 0,90 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/2 | 0/2 | | |
| Passos (chamadas de ferramenta) | 5,5 (5,0–6,0) | 16,5 (12,0–21,0) | +200% | 6,0 a 16,0 |
| Turnos | 6,5 (6,0–7,0) | 17,5 (13,0–22,0) | +169% | 6,0 a 16,0 |
| Turnos a mais com o VVPost (meta: até 1) | | | +11,0 | |
| Tokens (entrada, cache e saída) | 167 mil (146 mil–188 mil) | 413 mil (356 mil–470 mil) | +147% | 168 mil a 324 mil |
| Custo | US$ 0,12 (US$ 0,11–US$ 0,13) | US$ 0,19 (US$ 0,17–US$ 0,20) | +62% | US$ 0,05 a US$ 0,10 |
| Custo sem cache (todo contexto como entrada) | US$ 0,36 (US$ 0,32–US$ 0,40) | US$ 0,86 (US$ 0,74–US$ 0,98) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,068 | US$ 0,111 | | |
| … releitura do contexto (leitura de cache) | US$ 0,015 | US$ 0,038 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,034 | US$ 0,040 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 3,0 | | |
| Duração (s) | 25 (22–28) | 34 (29–39) | +39% | 2 a 17 |
| Chamadas ao MCP | 0,0 | 7,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 1,0 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, api 1×.

## remover-dependencia

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 2/2 | 2/2 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/2 | 0/2 | | |
| Passos (chamadas de ferramenta) | 31,0 (29,0–33,0) | 18,5 (18,0–19,0) | -40% | -15,0 a -10,0 |
| Turnos | 32,0 (30,0–34,0) | 19,5 (19,0–20,0) | -39% | -15,0 a -10,0 |
| Turnos a mais com o VVPost (meta: até 1) | | | -12,5 | |
| Tokens (entrada, cache e saída) | 412 mil (383 mil–442 mil) | 284 mil (244 mil–324 mil) | -31% | -198 mil a -59 mil |
| Custo | US$ 0,26 (US$ 0,24–US$ 0,27) | US$ 0,17 (US$ 0,16–US$ 0,18) | -34% | US$ -0,11 a US$ -0,06 |
| Custo sem cache (todo contexto como entrada) | US$ 0,91 (US$ 0,85–US$ 0,98) | US$ 0,61 (US$ 0,53–US$ 0,69) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,108 | US$ 0,096 | | |
| … releitura do contexto (leitura de cache) | US$ 0,037 | US$ 0,025 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,112 | US$ 0,049 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 4,0 | | |
| Duração (s) | 68 (68–68) | 32 (31–33) | -53% | -37 a -35 |
| Chamadas ao MCP | 0,0 | 4,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 3,5 | 1,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## atualizar-integracao

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 2/2 | 2/2 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/2 | 0/2 | | |
| Passos (chamadas de ferramenta) | 16,0 (15,0–17,0) | 13,5 (12,0–15,0) | -16% | -5,0 a 0,0 (inclui 0) |
| Turnos | 17,0 (16,0–18,0) | 14,5 (13,0–16,0) | -15% | -5,0 a 0,0 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | -2,5 | |
| Tokens (entrada, cache e saída) | 169 mil (116 mil–222 mil) | 205 mil (165 mil–245 mil) | +21% | -57 mil a 129 mil (inclui 0) |
| Custo | US$ 0,12 (US$ 0,11–US$ 0,13) | US$ 0,13 (US$ 0,13–US$ 0,14) | +11% | US$ 0,00 a US$ 0,02 |
| Custo sem cache (todo contexto como entrada) | US$ 0,37 (US$ 0,26–US$ 0,48) | US$ 0,44 (US$ 0,36–US$ 0,52) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,063 | US$ 0,077 | | |
| … releitura do contexto (leitura de cache) | US$ 0,015 | US$ 0,018 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,042 | US$ 0,038 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,0 | | |
| Duração (s) | 29 (25–32) | 25 (23–26) | -13% | -8 a 1 (inclui 0) |
| Chamadas ao MCP | 0,0 | 4,5 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,5 | | |
| Comandos negados pela permissão | 1,0 | 1,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## novo-endpoint

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 2/2 | 2/2 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/2 | 0/2 | | |
| Passos (chamadas de ferramenta) | 24,5 (24,0–25,0) | 22,5 (22,0–23,0) | -8% | -3,0 a -1,0 |
| Turnos | 25,5 (25,0–26,0) | 23,5 (23,0–24,0) | -8% | -3,0 a -1,0 |
| Turnos a mais com o VVPost (meta: até 1) | | | -2,0 | |
| Tokens (entrada, cache e saída) | 282 mil (271 mil–293 mil) | 463 mil (437 mil–490 mil) | +64% | 143 mil a 219 mil |
| Custo | US$ 0,26 (US$ 0,25–US$ 0,27) | US$ 0,27 (US$ 0,26–US$ 0,27) | +1% | US$ -0,01 a US$ 0,02 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,66 (US$ 0,63–US$ 0,69) | US$ 1,00 (US$ 0,95–US$ 1,06) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,122 | US$ 0,128 | | |
| … releitura do contexto (leitura de cache) | US$ 0,024 | US$ 0,042 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,117 | US$ 0,096 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 4,0 | | |
| Duração (s) | 64 (59–69) | 56 (55–56) | -13% | -14 a -3 |
| Chamadas ao MCP | 0,0 | 6,5 | | |
| Erros de ferramenta (sem contar as negadas) | 0,5 | 0,0 | | |
| Comandos negados pela permissão | 2,0 | 2,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## renomear-servico

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 2/2 | 2/2 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/2 | 0/2 | | |
| Passos (chamadas de ferramenta) | 8,5 (8,0–9,0) | 6,5 (6,0–7,0) | -24% | -3,0 a -1,0 |
| Turnos | 9,5 (9,0–10,0) | 8,5 (8,0–9,0) | -11% | -2,0 a 0,0 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | -1,0 | |
| Tokens (entrada, cache e saída) | 170 mil (147 mil–194 mil) | 146 mil (135 mil–158 mil) | -14% | -59 mil a 11 mil (inclui 0) |
| Custo | US$ 0,08 (US$ 0,08–US$ 0,09) | US$ 0,07 (US$ 0,07–US$ 0,07) | -13% | US$ -0,02 a US$ -0,00 |
| Custo sem cache (todo contexto como entrada) | US$ 0,36 (US$ 0,31–US$ 0,41) | US$ 0,30 (US$ 0,28–US$ 0,33) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,043 | US$ 0,046 | | |
| … releitura do contexto (leitura de cache) | US$ 0,016 | US$ 0,013 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,026 | US$ 0,014 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 21 (20–23) | 14 (13–15) | -35% | -10 a -5 |
| Chamadas ao MCP | 0,0 | 2,5 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 2,0 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 10/10 | 9/10 | | |
| Nota de qualidade | 1,00 | 0,98 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/10 | 0/10 | | |
| Passos (chamadas de ferramenta) | 17,1 (5,0–33,0) | 15,5 (6,0–23,0) | -9% | -8,7 a 5,2 (inclui 0) |
| Turnos | 18,1 (6,0–34,0) | 16,7 (8,0–24,0) | -8% | -8,4 a 5,3 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | -1,4 | |
| Tokens (entrada, cache e saída) | 240 mil (116 mil–442 mil) | 302 mil (135 mil–490 mil) | +26% | -37 mil a 162 mil (inclui 0) |
| Custo | US$ 0,17 (US$ 0,08–US$ 0,27) | US$ 0,17 (US$ 0,07–US$ 0,27) | -1% | US$ -0,07 a US$ 0,06 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,53 (US$ 0,26–US$ 0,98) | US$ 0,64 (US$ 0,28–US$ 1,06) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,081 | US$ 0,092 | | |
| … releitura do contexto (leitura de cache) | US$ 0,021 | US$ 0,027 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,066 | US$ 0,047 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,4 | | |
| Duração (s) | 41 (20–69) | 32 (13–56) | -22% | -25 a 6 (inclui 0) |
| Chamadas ao MCP | 0,0 | 4,9 | | |
| Erros de ferramenta (sem contar as negadas) | 0,1 | 0,1 | | |
| Comandos negados pela permissão | 1,9 | 0,8 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, api 1×.
