# Resultados de 2026-12-03-reais-microblog-passo-unico-2

Claude Code 2.1.336, modelo `claude-sonnet-5-5`, 30 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`. As rodadas baseline de `2026-12-03-reais-microblog-passo-unico` vêm de outra pasta.

## mb-consultar

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 8,0 (6,0–14,0) | 10,2 (7,0–18,0) | +27% | -2,2 a 6,6 (inclui 0) |
| Turnos | 9,0 (7,0–15,0) | 11,2 (8,0–19,0) | +24% | -2,2 a 6,6 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | +2,2 | |
| Tokens (entrada, cache e saída) | 158 mil (131 mil–251 mil) | 238 mil (199 mil–317 mil) | +50% | 19 mil a 136 mil |
| Custo | US$ 0,07 (US$ 0,06–US$ 0,10) | US$ 0,13 (US$ 0,11–US$ 0,16) | +78% | US$ 0,03 a US$ 0,08 |
| Custo sem cache (todo contexto como entrada) | US$ 0,33 (US$ 0,27–US$ 0,53) | US$ 0,50 (US$ 0,41–US$ 0,67) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,036 | US$ 0,076 | | |
| … releitura do contexto (leitura de cache) | US$ 0,015 | US$ 0,022 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,021 | US$ 0,029 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,0 | | |
| Duração (s) | 19 (14–30) | 26 (20–38) | +39% | -1 a 15 (inclui 0) |
| Chamadas ao MCP | 0,0 | 7,6 | | |
| Erros de ferramenta (sem contar as negadas) | 0,6 | 2,8 | | |
| Comandos negados pela permissão | 3,0 | 0,2 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## mb-renomear

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 4,2 (3,0–5,0) | 6,4 (5,0–7,0) | +52% | 1,2 a 3,2 |
| Turnos | 5,2 (4,0–6,0) | 7,4 (6,0–8,0) | +42% | 1,2 a 3,2 |
| Turnos a mais com o VVPost (meta: até 1) | | | +2,2 | |
| Tokens (entrada, cache e saída) | 85 mil (73 mil–112 mil) | 107 mil (84 mil–130 mil) | +26% | 4 mil a 40 mil |
| Custo | US$ 0,04 (US$ 0,04–US$ 0,05) | US$ 0,06 (US$ 0,05–US$ 0,06) | +35% | US$ 0,01 a US$ 0,02 |
| Custo sem cache (todo contexto como entrada) | US$ 0,18 (US$ 0,15–US$ 0,23) | US$ 0,22 (US$ 0,18–US$ 0,27) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,027 | US$ 0,039 | | |
| … releitura do contexto (leitura de cache) | US$ 0,008 | US$ 0,010 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,010 | US$ 0,010 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,0 | | |
| Duração (s) | 23 (20–24) | 25 (22–34) | +9% | -1 a 7 (inclui 0) |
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
| Passos (chamadas de ferramenta) | 9,6 (4,0–16,0) | 14,2 (8,0–20,0) | +48% | -0,6 a 9,6 (inclui 0) |
| Turnos | 10,6 (5,0–17,0) | 15,2 (9,0–21,0) | +43% | -0,6 a 9,6 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | +4,6 | |
| Tokens (entrada, cache e saída) | 162 mil (110 mil–240 mil) | 202 mil (146 mil–259 mil) | +24% | -11 mil a 89 mil (inclui 0) |
| Custo | US$ 0,11 (US$ 0,08–US$ 0,15) | US$ 0,13 (US$ 0,10–US$ 0,16) | +16% | US$ -0,01 a US$ 0,04 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,36 (US$ 0,24–US$ 0,53) | US$ 0,44 (US$ 0,31–US$ 0,57) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,053 | US$ 0,065 | | |
| … releitura do contexto (leitura de cache) | US$ 0,014 | US$ 0,018 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,042 | US$ 0,044 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,0 | | |
| Duração (s) | 44 (34–55) | 44 (34–52) | -2% | -10 a 9 (inclui 0) |
| Chamadas ao MCP | 0,0 | 1,6 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 0,8 | 1,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 15/15 | 15/15 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/15 | 0/15 | | |
| Passos (chamadas de ferramenta) | 7,3 (3,0–16,0) | 10,3 (5,0–20,0) | +41% | -0,1 a 5,9 (inclui 0) |
| Turnos | 8,3 (4,0–17,0) | 11,3 (6,0–21,0) | +36% | -0,1 a 5,9 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | +3,0 | |
| Tokens (entrada, cache e saída) | 135 mil (73 mil–251 mil) | 182 mil (84 mil–317 mil) | +35% | 5 mil a 88 mil |
| Custo | US$ 0,08 (US$ 0,04–US$ 0,15) | US$ 0,10 (US$ 0,05–US$ 0,16) | +40% | US$ 0,01 a US$ 0,05 |
| Custo sem cache (todo contexto como entrada) | US$ 0,29 (US$ 0,15–US$ 0,53) | US$ 0,39 (US$ 0,18–US$ 0,67) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,038 | US$ 0,060 | | |
| … releitura do contexto (leitura de cache) | US$ 0,012 | US$ 0,016 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,024 | US$ 0,028 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,3 | | |
| Duração (s) | 29 (14–55) | 31 (20–52) | +10% | -6 a 11 (inclui 0) |
| Chamadas ao MCP | 0,0 | 3,4 | | |
| Erros de ferramenta (sem contar as negadas) | 0,2 | 0,9 | | |
| Comandos negados pela permissão | 1,3 | 0,4 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.
