# Resultados de 2026-12-03-reais-microblog-passo-unico-3

Claude Code 2.1.336, modelo `claude-sonnet-5-5`, 30 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`. As rodadas baseline de `2026-12-03-reais-microblog-passo-unico` vêm de outra pasta.

## mb-consultar

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 8,0 (6,0–14,0) | 6,8 (6,0–8,0) | -15% | -4,4 a 0,8 (inclui 0) |
| Turnos | 9,0 (7,0–15,0) | 7,8 (7,0–9,0) | -13% | -4,4 a 0,8 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | -1,2 | |
| Tokens (entrada, cache e saída) | 158 mil (131 mil–251 mil) | 172 mil (153 mil–186 mil) | +9% | -35 mil a 47 mil (inclui 0) |
| Custo | US$ 0,07 (US$ 0,06–US$ 0,10) | US$ 0,11 (US$ 0,10–US$ 0,15) | +56% | US$ 0,02 a US$ 0,06 |
| Custo sem cache (todo contexto como entrada) | US$ 0,33 (US$ 0,27–US$ 0,53) | US$ 0,36 (US$ 0,32–US$ 0,39) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,036 | US$ 0,075 | | |
| … releitura do contexto (leitura de cache) | US$ 0,015 | US$ 0,015 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,021 | US$ 0,021 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 19 (14–30) | 18 (16–20) | -3% | -7 a 4 (inclui 0) |
| Chamadas ao MCP | 0,0 | 6,8 | | |
| Erros de ferramenta (sem contar as negadas) | 0,6 | 1,0 | | |
| Comandos negados pela permissão | 3,0 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## mb-renomear

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 4,2 (3,0–5,0) | 5,4 (4,0–7,0) | +29% | 0,2 a 2,4 |
| Turnos | 5,2 (4,0–6,0) | 6,4 (5,0–8,0) | +23% | 0,2 a 2,4 |
| Turnos a mais com o VVPost (meta: até 1) | | | +1,2 | |
| Tokens (entrada, cache e saída) | 85 mil (73 mil–112 mil) | 111 mil (93 mil–142 mil) | +30% | 6 mil a 47 mil |
| Custo | US$ 0,04 (US$ 0,04–US$ 0,05) | US$ 0,07 (US$ 0,06–US$ 0,12) | +67% | US$ 0,01 a US$ 0,06 |
| Custo sem cache (todo contexto como entrada) | US$ 0,18 (US$ 0,15–US$ 0,23) | US$ 0,23 (US$ 0,19–US$ 0,30) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,027 | US$ 0,053 | | |
| … releitura do contexto (leitura de cache) | US$ 0,008 | US$ 0,010 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,010 | US$ 0,011 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,6 | | |
| Duração (s) | 23 (20–24) | 25 (22–36) | +12% | -1 a 8 (inclui 0) |
| Chamadas ao MCP | 0,0 | 1,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 0,0 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## mb-filtro

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 9,6 (4,0–16,0) | 11,4 (7,0–17,0) | +19% | -2,6 a 6,2 (inclui 0) |
| Turnos | 10,6 (5,0–17,0) | 12,4 (8,0–18,0) | +17% | -2,6 a 6,2 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | +1,8 | |
| Tokens (entrada, cache e saída) | 162 mil (110 mil–240 mil) | 188 mil (156 mil–225 mil) | +16% | -19 mil a 67 mil (inclui 0) |
| Custo | US$ 0,11 (US$ 0,08–US$ 0,15) | US$ 0,11 (US$ 0,10–US$ 0,13) | +2% | US$ -0,02 a US$ 0,02 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,36 (US$ 0,24–US$ 0,53) | US$ 0,40 (US$ 0,33–US$ 0,48) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,053 | US$ 0,061 | | |
| … releitura do contexto (leitura de cache) | US$ 0,014 | US$ 0,017 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,042 | US$ 0,033 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 44 (34–55) | 39 (33–47) | -13% | -15 a 3 (inclui 0) |
| Chamadas ao MCP | 0,0 | 1,2 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,2 | | |
| Comandos negados pela permissão | 0,8 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 15/15 | 15/15 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/15 | 0/15 | | |
| Passos (chamadas de ferramenta) | 7,3 (3,0–16,0) | 7,9 (4,0–17,0) | +8% | -2,0 a 3,1 (inclui 0) |
| Turnos | 8,3 (4,0–17,0) | 8,9 (5,0–18,0) | +7% | -2,0 a 3,1 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | +0,6 | |
| Tokens (entrada, cache e saída) | 135 mil (73 mil–251 mil) | 157 mil (93 mil–225 mil) | +16% | -13 mil a 54 mil (inclui 0) |
| Custo | US$ 0,08 (US$ 0,04–US$ 0,15) | US$ 0,10 (US$ 0,06–US$ 0,15) | +32% | US$ 0,00 a US$ 0,04 |
| Custo sem cache (todo contexto como entrada) | US$ 0,29 (US$ 0,15–US$ 0,53) | US$ 0,33 (US$ 0,19–US$ 0,48) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,038 | US$ 0,063 | | |
| … releitura do contexto (leitura de cache) | US$ 0,012 | US$ 0,014 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,024 | US$ 0,022 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,2 | | |
| Duração (s) | 29 (14–55) | 27 (16–47) | -4% | -9 a 7 (inclui 0) |
| Chamadas ao MCP | 0,0 | 3,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,2 | 0,4 | | |
| Comandos negados pela permissão | 1,3 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.
