# Resultados de 2026-12-03-python-refeito

Claude Code 2.1.335, modelo `claude-sonnet-5-5`, 40 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## alterar-endpoint

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 3,2 (3,0–4,0) | 14,6 (12,0–19,0) | +356% | 9,2 a 13,8 |
| Turnos | 4,2 (4,0–5,0) | 15,6 (13,0–20,0) | +271% | 9,2 a 13,8 |
| Tokens (entrada, cache e saída) | 97 mil (90 mil–118 mil) | 391 mil (293 mil–517 mil) | +302% | 230 mil a 363 mil |
| Custo | US$ 0,09 (US$ 0,08–US$ 0,10) | US$ 0,19 (US$ 0,17–US$ 0,23) | +119% | US$ 0,09 a US$ 0,13 |
| Custo sem cache (todo contexto como entrada) | US$ 0,21 (US$ 0,20–US$ 0,26) | US$ 0,81 (US$ 0,62–US$ 1,07) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,058 | US$ 0,118 | | |
| … releitura do contexto (leitura de cache) | US$ 0,008 | US$ 0,036 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,023 | US$ 0,040 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 3,2 | | |
| Duração (s) | 16 (15–17) | 33 (29–35) | +103% | 15 a 18 |
| Chamadas ao MCP | 0,0 | 5,4 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 0,0 | 1,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## remover-dependencia

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 5,8 (5,0–7,0) | 14,4 (9,0–20,0) | +148% | 5,0 a 12,2 |
| Turnos | 6,8 (6,0–8,0) | 15,4 (10,0–21,0) | +126% | 5,0 a 12,2 |
| Tokens (entrada, cache e saída) | 143 mil (107 mil–165 mil) | 354 mil (205 mil–590 mil) | +148% | 114 mil a 338 mil |
| Custo | US$ 0,11 (US$ 0,09–US$ 0,13) | US$ 0,17 (US$ 0,14–US$ 0,22) | +60% | US$ 0,04 a US$ 0,09 |
| Custo sem cache (todo contexto como entrada) | US$ 0,32 (US$ 0,24–US$ 0,37) | US$ 0,74 (US$ 0,44–US$ 1,23) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,057 | US$ 0,096 | | |
| … releitura do contexto (leitura de cache) | US$ 0,012 | US$ 0,033 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,038 | US$ 0,045 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 3,4 | | |
| Duração (s) | 25 (20–31) | 33 (24–45) | +34% | 2 a 16 |
| Chamadas ao MCP | 0,0 | 5,6 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 0,2 | 0,4 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## atualizar-integracao

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 6,8 (3,0–9,0) | 7,6 (6,0–9,0) | +12% | -1,0 a 3,0 (inclui 0) |
| Turnos | 7,8 (4,0–10,0) | 8,6 (7,0–10,0) | +10% | -1,0 a 3,0 (inclui 0) |
| Tokens (entrada, cache e saída) | 111 mil (87 mil–140 mil) | 189 mil (166 mil–239 mil) | +70% | 52 mil a 107 mil |
| Custo | US$ 0,09 (US$ 0,08–US$ 0,10) | US$ 0,12 (US$ 0,11–US$ 0,14) | +44% | US$ 0,03 a US$ 0,05 |
| Custo sem cache (todo contexto como entrada) | US$ 0,24 (US$ 0,19–US$ 0,30) | US$ 0,40 (US$ 0,35–US$ 0,50) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,053 | US$ 0,080 | | |
| … releitura do contexto (leitura de cache) | US$ 0,010 | US$ 0,017 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,023 | US$ 0,027 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 3,0 | | |
| Duração (s) | 17 (16–19) | 20 (18–24) | +18% | 1 a 5 |
| Chamadas ao MCP | 0,0 | 3,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 0,0 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## novo-endpoint

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 22,2 (9,0–32,0) | 11,6 (10,0–13,0) | -48% | -19,2 a -2,0 |
| Turnos | 23,2 (10,0–33,0) | 12,6 (11,0–14,0) | -46% | -19,2 a -2,0 |
| Tokens (entrada, cache e saída) | 365 mil (228 mil–415 mil) | 278 mil (271 mil–302 mil) | -24% | -136 mil a -16 mil |
| Custo | US$ 0,30 (US$ 0,24–US$ 0,33) | US$ 0,20 (US$ 0,19–US$ 0,20) | -34% | US$ -0,12 a US$ -0,07 |
| Custo sem cache (todo contexto como entrada) | US$ 0,84 (US$ 0,55–US$ 0,95) | US$ 0,60 (US$ 0,59–US$ 0,65) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,126 | US$ 0,113 | | |
| … releitura do contexto (leitura de cache) | US$ 0,032 | US$ 0,024 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,140 | US$ 0,061 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 4,2 | | |
| Duração (s) | 73 (62–84) | 39 (35–43) | -47% | -42 a -28 |
| Chamadas ao MCP | 0,0 | 5,6 | | |
| Erros de ferramenta (sem contar as negadas) | 0,2 | 0,0 | | |
| Comandos negados pela permissão | 2,4 | 0,4 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 20/20 | 20/20 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/20 | 0/20 | | |
| Passos (chamadas de ferramenta) | 9,5 (3,0–32,0) | 12,1 (6,0–20,0) | +27% | -1,8 a 6,7 (inclui 0) |
| Turnos | 10,5 (4,0–33,0) | 13,1 (7,0–21,0) | +24% | -1,8 a 6,7 (inclui 0) |
| Tokens (entrada, cache e saída) | 179 mil (87 mil–415 mil) | 303 mil (166 mil–590 mil) | +69% | 61 mil a 198 mil |
| Custo | US$ 0,15 (US$ 0,08–US$ 0,33) | US$ 0,17 (US$ 0,11–US$ 0,23) | +19% | US$ -0,01 a US$ 0,07 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,40 (US$ 0,19–US$ 0,95) | US$ 0,64 (US$ 0,35–US$ 1,23) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,074 | US$ 0,102 | | |
| … releitura do contexto (leitura de cache) | US$ 0,016 | US$ 0,027 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,056 | US$ 0,043 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 3,5 | | |
| Duração (s) | 33 (15–84) | 31 (18–45) | -5% | -12 a 9 (inclui 0) |
| Chamadas ao MCP | 0,0 | 4,9 | | |
| Erros de ferramenta (sem contar as negadas) | 0,1 | 0,0 | | |
| Comandos negados pela permissão | 0,7 | 0,5 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.
