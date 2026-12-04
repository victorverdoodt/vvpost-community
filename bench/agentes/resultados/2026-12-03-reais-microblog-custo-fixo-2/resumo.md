# Resultados de 2026-12-03-reais-microblog-custo-fixo-2

Claude Code 2.1.336, modelo `claude-sonnet-5-5`, 30 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`. As rodadas baseline de `2026-12-03-reais-microblog-passo-unico` vêm de outra pasta.

## mb-consultar

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 8,0 (6,0–14,0) | 4,6 (3,0–7,0) | -43% | -6,6 a -0,6 |
| Turnos | 9,0 (7,0–15,0) | 5,6 (4,0–8,0) | -38% | -6,6 a -0,6 |
| Turnos a mais com o VVPost (meta: até 1) | | | -3,4 | |
| Tokens (entrada, cache e saída) | 158 mil (131 mil–251 mil) | 135 mil (98 mil–205 mil) | -15% | -84 mil a 32 mil (inclui 0) |
| Custo | US$ 0,07 (US$ 0,06–US$ 0,10) | US$ 0,08 (US$ 0,07–US$ 0,10) | +13% | US$ -0,01 a US$ 0,03 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,33 (US$ 0,27–US$ 0,53) | US$ 0,28 (US$ 0,20–US$ 0,43) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,036 | US$ 0,056 | | |
| … releitura do contexto (leitura de cache) | US$ 0,015 | US$ 0,012 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,021 | US$ 0,013 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 19 (14–30) | 24 (9–71) | +29% | -11 a 30 (inclui 0) |
| Chamadas ao MCP | 0,0 | 4,6 | | |
| Erros de ferramenta (sem contar as negadas) | 0,6 | 0,4 | | |
| Comandos negados pela permissão | 3,0 | 0,0 | | |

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
| Tokens (entrada, cache e saída) | 85 mil (73 mil–112 mil) | 122 mil (94 mil–168 mil) | +44% | 14 mil a 64 mil |
| Custo | US$ 0,04 (US$ 0,04–US$ 0,05) | US$ 0,06 (US$ 0,06–US$ 0,07) | +41% | US$ 0,01 a US$ 0,02 |
| Custo sem cache (todo contexto como entrada) | US$ 0,18 (US$ 0,15–US$ 0,23) | US$ 0,25 (US$ 0,20–US$ 0,35) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,027 | US$ 0,038 | | |
| … releitura do contexto (leitura de cache) | US$ 0,008 | US$ 0,011 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,010 | US$ 0,013 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 23 (20–24) | 27 (22–31) | +18% | 1 a 7 |
| Chamadas ao MCP | 0,0 | 1,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 0,0 | 0,2 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## mb-filtro

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 9,6 (4,0–16,0) | 9,4 (8,0–12,0) | -2% | -4,0 a 3,4 (inclui 0) |
| Turnos | 10,6 (5,0–17,0) | 10,4 (9,0–13,0) | -2% | -4,0 a 3,4 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | -0,2 | |
| Tokens (entrada, cache e saída) | 162 mil (110 mil–240 mil) | 169 mil (126 mil–242 mil) | +4% | -45 mil a 60 mil (inclui 0) |
| Custo | US$ 0,11 (US$ 0,08–US$ 0,15) | US$ 0,11 (US$ 0,09–US$ 0,12) | -3% | US$ -0,03 a US$ 0,02 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,36 (US$ 0,24–US$ 0,53) | US$ 0,36 (US$ 0,28–US$ 0,51) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,053 | US$ 0,059 | | |
| … releitura do contexto (leitura de cache) | US$ 0,014 | US$ 0,015 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,042 | US$ 0,032 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 44 (34–55) | 39 (32–52) | -13% | -15 a 4 (inclui 0) |
| Chamadas ao MCP | 0,0 | 1,2 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 0,8 | 0,2 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 15/15 | 15/15 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/15 | 0/15 | | |
| Passos (chamadas de ferramenta) | 7,3 (3,0–16,0) | 6,8 (3,0–12,0) | -6% | -2,7 a 1,7 (inclui 0) |
| Turnos | 8,3 (4,0–17,0) | 7,8 (4,0–13,0) | -6% | -2,7 a 1,7 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | -0,5 | |
| Tokens (entrada, cache e saída) | 135 mil (73 mil–251 mil) | 142 mil (94 mil–242 mil) | +5% | -27 mil a 39 mil (inclui 0) |
| Custo | US$ 0,08 (US$ 0,04–US$ 0,15) | US$ 0,08 (US$ 0,06–US$ 0,12) | +11% | US$ -0,01 a US$ 0,03 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,29 (US$ 0,15–US$ 0,53) | US$ 0,30 (US$ 0,20–US$ 0,51) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,038 | US$ 0,051 | | |
| … releitura do contexto (leitura de cache) | US$ 0,012 | US$ 0,013 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,024 | US$ 0,019 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 29 (14–55) | 30 (9–71) | +4% | -9 a 12 (inclui 0) |
| Chamadas ao MCP | 0,0 | 2,3 | | |
| Erros de ferramenta (sem contar as negadas) | 0,2 | 0,1 | | |
| Comandos negados pela permissão | 1,3 | 0,1 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.
