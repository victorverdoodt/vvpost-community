# Resultados de 2026-12-03-python

Claude Code 2.1.335, modelo `claude-sonnet-5-5`, 50 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## alterar-endpoint

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 3,4 (3,0–4,0) | 18,6 (12,0–25,0) | +447% | 11,2 a 18,8 |
| Turnos | 4,4 (4,0–5,0) | 19,6 (13,0–26,0) | +345% | 11,2 a 18,8 |
| Tokens (entrada, cache e saída) | 103 mil (90 mil–125 mil) | 555 mil (240 mil–944 mil) | +437% | 257 mil a 667 mil |
| Custo | US$ 0,09 (US$ 0,08–US$ 0,10) | US$ 0,26 (US$ 0,19–US$ 0,41) | +193% | US$ 0,12 a US$ 0,25 |
| Custo sem cache (todo contexto como entrada) | US$ 0,22 (US$ 0,20–US$ 0,27) | US$ 1,17 (US$ 0,52–US$ 2,01) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,059 | US$ 0,134 | | |
| … releitura do contexto (leitura de cache) | US$ 0,009 | US$ 0,051 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,023 | US$ 0,078 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 4,0 | | |
| Duração (s) | 18 (14–24) | 57 (36–98) | +220% | 23 a 61 |
| Chamadas ao MCP | 0,0 | 8,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,4 | | |
| Comandos negados pela permissão | 0,0 | 1,6 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## remover-dependencia

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 4/5 | | |
| Nota de qualidade | 1,00 | 0,96 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 5,8 (4,0–9,0) | 18,4 (9,0–27,0) | +217% | 7,2 a 17,8 |
| Turnos | 6,8 (5,0–10,0) | 19,4 (10,0–28,0) | +185% | 7,2 a 17,8 |
| Tokens (entrada, cache e saída) | 144 mil (89 mil–253 mil) | 480 mil (207 mil–709 mil) | +234% | 177 mil a 481 mil |
| Custo | US$ 0,11 (US$ 0,09–US$ 0,15) | US$ 0,21 (US$ 0,14–US$ 0,27) | +102% | US$ 0,06 a US$ 0,15 |
| Custo sem cache (todo contexto como entrada) | US$ 0,32 (US$ 0,20–US$ 0,55) | US$ 1,01 (US$ 0,44–US$ 1,49) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,056 | US$ 0,105 | | |
| … releitura do contexto (leitura de cache) | US$ 0,013 | US$ 0,045 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,036 | US$ 0,063 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 3,2 | | |
| Duração (s) | 28 (20–37) | 52 (33–84) | +84% | 10 a 41 |
| Chamadas ao MCP | 0,0 | 7,6 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,4 | | |
| Comandos negados pela permissão | 0,2 | 0,6 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, docs 1×.

## novo-endpoint

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 8,6 (4,0–11,0) | 12,0 (11,0–13,0) | +40% | 1,4 a 6,0 |
| Turnos | 9,6 (5,0–12,0) | 13,0 (12,0–14,0) | +35% | 1,4 a 6,0 |
| Tokens (entrada, cache e saída) | 287 mil (132 mil–379 mil) | 287 mil (267 mil–313 mil) | -0% | -65 mil a 85 mil (inclui 0) |
| Custo | US$ 0,25 (US$ 0,16–US$ 0,33) | US$ 0,20 (US$ 0,19–US$ 0,21) | -18% | US$ -0,10 a US$ 0,01 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,66 (US$ 0,31–US$ 0,89) | US$ 0,62 (US$ 0,58–US$ 0,67) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,116 | US$ 0,116 | | |
| … releitura do contexto (leitura de cache) | US$ 0,025 | US$ 0,025 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,108 | US$ 0,062 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,2 | 4,6 | | |
| Duração (s) | 89 (34–164) | 43 (39–48) | -52% | -88 a -11 |
| Chamadas ao MCP | 0,0 | 6,2 | | |
| Erros de ferramenta (sem contar as negadas) | 0,2 | 0,0 | | |
| Comandos negados pela permissão | 1,6 | 0,4 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## consultar-api

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 5/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 5,4 (5,0–6,0) | 5,4 (4,0–6,0) | 0% | -0,8 a 0,8 (inclui 0) |
| Turnos | 6,4 (6,0–7,0) | 6,4 (5,0–7,0) | 0% | -0,8 a 0,8 (inclui 0) |
| Tokens (entrada, cache e saída) | 122 mil (111 mil–136 mil) | 123 mil (111 mil–139 mil) | +1% | -13 mil a 16 mil (inclui 0) |
| Custo | US$ 0,05 (US$ 0,05–US$ 0,06) | US$ 0,07 (US$ 0,06–US$ 0,07) | +31% | US$ 0,01 a US$ 0,02 |
| Custo sem cache (todo contexto como entrada) | US$ 0,25 (US$ 0,23–US$ 0,28) | US$ 0,25 (US$ 0,23–US$ 0,29) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,030 | US$ 0,049 | | |
| … releitura do contexto (leitura de cache) | US$ 0,011 | US$ 0,011 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,010 | US$ 0,009 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,6 | | |
| Duração (s) | 15 (11–22) | 13 (8–20) | -12% | -7 a 3 (inclui 0) |
| Chamadas ao MCP | 0,0 | 3,8 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,2 | | |
| Comandos negados pela permissão | 2,2 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## atualizar-integracao

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 5,8 (4,0–8,0) | 7,8 (7,0–10,0) | +34% | 0,4 a 3,6 |
| Turnos | 6,8 (5,0–9,0) | 8,8 (8,0–11,0) | +29% | 0,4 a 3,6 |
| Tokens (entrada, cache e saída) | 106 mil (90 mil–117 mil) | 179 mil (169 mil–198 mil) | +69% | 61 mil a 86 mil |
| Custo | US$ 0,08 (US$ 0,07–US$ 0,09) | US$ 0,12 (US$ 0,12–US$ 0,13) | +42% | US$ 0,03 a US$ 0,04 |
| Custo sem cache (todo contexto como entrada) | US$ 0,23 (US$ 0,20–US$ 0,25) | US$ 0,38 (US$ 0,36–US$ 0,42) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,053 | US$ 0,078 | | |
| … releitura do contexto (leitura de cache) | US$ 0,009 | US$ 0,016 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,023 | US$ 0,026 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 3,6 | | |
| Duração (s) | 19 (15–24) | 22 (19–25) | +17% | -0 a 7 (inclui 0) |
| Chamadas ao MCP | 0,0 | 3,4 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 0,0 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 25/25 | 24/25 | | |
| Nota de qualidade | 1,00 | 0,99 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 5/25 | 0/25 | | |
| Passos (chamadas de ferramenta) | 5,8 (3,0–11,0) | 12,4 (4,0–27,0) | +114% | 3,9 a 9,6 |
| Turnos | 6,8 (4,0–12,0) | 13,4 (5,0–28,0) | +98% | 3,9 a 9,6 |
| Tokens (entrada, cache e saída) | 152 mil (89 mil–379 mil) | 325 mil (111 mil–944 mil) | +113% | 83 mil a 272 mil |
| Custo | US$ 0,12 (US$ 0,05–US$ 0,33) | US$ 0,17 (US$ 0,06–US$ 0,41) | +49% | US$ 0,01 a US$ 0,11 |
| Custo sem cache (todo contexto como entrada) | US$ 0,34 (US$ 0,20–US$ 0,89) | US$ 0,69 (US$ 0,23–US$ 2,01) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,063 | US$ 0,096 | | |
| … releitura do contexto (leitura de cache) | US$ 0,013 | US$ 0,030 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,040 | US$ 0,048 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 3,6 | | |
| Duração (s) | 34 (11–164) | 37 (8–98) | +11% | -16 a 19 (inclui 0) |
| Chamadas ao MCP | 0,0 | 5,8 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,2 | | |
| Comandos negados pela permissão | 0,8 | 0,5 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, docs 1×.
