# Resultados de 2026-12-03-reais-microblog-queryparams

Claude Code 2.1.335, modelo `claude-sonnet-5-5`, 30 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## mb-consultar

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 2/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 9,6 (5,0–12,0) | 8,6 (8,0–9,0) | -10% | -3,0 a 1,4 (inclui 0) |
| Turnos | 10,6 (6,0–13,0) | 9,6 (9,0–10,0) | -9% | -3,0 a 1,4 (inclui 0) |
| Tokens (entrada, cache e saída) | 189 mil (118 mil–241 mil) | 194 mil (175 mil–240 mil) | +3% | -36 mil a 53 mil (inclui 0) |
| Custo | US$ 0,09 (US$ 0,06–US$ 0,12) | US$ 0,11 (US$ 0,11–US$ 0,12) | +26% | US$ 0,01 a US$ 0,04 |
| Custo sem cache (todo contexto como entrada) | US$ 0,40 (US$ 0,25–US$ 0,50) | US$ 0,41 (US$ 0,37–US$ 0,50) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,046 | US$ 0,072 | | |
| … releitura do contexto (leitura de cache) | US$ 0,017 | US$ 0,017 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,026 | US$ 0,023 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,0 | | |
| Duração (s) | 27 (17–37) | 23 (18–30) | -14% | -11 a 3 (inclui 0) |
| Chamadas ao MCP | 0,0 | 5,8 | | |
| Erros de ferramenta (sem contar as negadas) | 0,6 | 0,6 | | |
| Comandos negados pela permissão | 3,4 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## mb-renomear

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 4,4 (3,0–5,0) | 11,0 (8,0–16,0) | +150% | 4,2 a 9,4 |
| Turnos | 5,4 (4,0–6,0) | 12,0 (9,0–17,0) | +122% | 4,2 a 9,4 |
| Tokens (entrada, cache e saída) | 85 mil (73 mil–94 mil) | 207 mil (148 mil–332 mil) | +143% | 70 mil a 188 mil |
| Custo | US$ 0,05 (US$ 0,04–US$ 0,05) | US$ 0,10 (US$ 0,09–US$ 0,13) | +122% | US$ 0,04 a US$ 0,07 |
| Custo sem cache (todo contexto como entrada) | US$ 0,18 (US$ 0,15–US$ 0,20) | US$ 0,43 (US$ 0,31–US$ 0,68) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,027 | US$ 0,063 | | |
| … releitura do contexto (leitura de cache) | US$ 0,008 | US$ 0,019 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,011 | US$ 0,019 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,8 | | |
| Duração (s) | 20 (17–24) | 34 (24–44) | +67% | 6 a 20 |
| Chamadas ao MCP | 0,0 | 3,4 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 0,0 | 0,2 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## mb-filtro

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 11,6 (6,0–14,0) | 20,2 (10,0–26,0) | +74% | 2,2 a 14,0 |
| Turnos | 12,6 (7,0–15,0) | 21,2 (11,0–27,0) | +68% | 2,2 a 14,0 |
| Tokens (entrada, cache e saída) | 197 mil (132 mil–255 mil) | 393 mil (188 mil–531 mil) | +99% | 75 mil a 302 mil |
| Custo | US$ 0,13 (US$ 0,11–US$ 0,16) | US$ 0,19 (US$ 0,12–US$ 0,24) | +48% | US$ 0,02 a US$ 0,10 |
| Custo sem cache (todo contexto como entrada) | US$ 0,44 (US$ 0,30–US$ 0,57) | US$ 0,84 (US$ 0,40–US$ 1,12) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,059 | US$ 0,093 | | |
| … releitura do contexto (leitura de cache) | US$ 0,018 | US$ 0,036 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,052 | US$ 0,061 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 3,0 | | |
| Duração (s) | 46 (40–61) | 62 (34–76) | +33% | -1 a 29 (inclui 0) |
| Chamadas ao MCP | 0,0 | 2,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,4 | 1,0 | | |
| Comandos negados pela permissão | 1,4 | 1,6 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 15/15 | 15/15 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 2/15 | 0/15 | | |
| Passos (chamadas de ferramenta) | 8,5 (3,0–14,0) | 13,3 (8,0–26,0) | +55% | 1,1 a 8,7 |
| Turnos | 9,5 (4,0–15,0) | 14,3 (9,0–27,0) | +50% | 1,1 a 8,7 |
| Tokens (entrada, cache e saída) | 157 mil (73 mil–255 mil) | 265 mil (148 mil–531 mil) | +69% | 42 mil a 182 mil |
| Custo | US$ 0,09 (US$ 0,04–US$ 0,16) | US$ 0,14 (US$ 0,09–US$ 0,24) | +53% | US$ 0,02 a US$ 0,08 |
| Custo sem cache (todo contexto como entrada) | US$ 0,34 (US$ 0,15–US$ 0,57) | US$ 0,56 (US$ 0,31–US$ 1,12) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,044 | US$ 0,076 | | |
| … releitura do contexto (leitura de cache) | US$ 0,014 | US$ 0,024 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,030 | US$ 0,035 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,6 | | |
| Duração (s) | 31 (17–61) | 39 (18–76) | +27% | -3 a 22 (inclui 0) |
| Chamadas ao MCP | 0,0 | 3,7 | | |
| Erros de ferramenta (sem contar as negadas) | 0,3 | 0,5 | | |
| Comandos negados pela permissão | 1,6 | 0,6 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.
