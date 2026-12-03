# Resultados de 2026-12-03-reais-microblog-custo-fixo

Claude Code 2.1.336, modelo `claude-sonnet-5-5`, 30 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`. As rodadas baseline de `2026-12-03-reais-microblog-passo-unico` vêm de outra pasta.

## mb-consultar

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 8,0 (6,0–14,0) | 7,0 (6,0–9,0) | -13% | -4,2 a 1,4 (inclui 0) |
| Turnos | 9,0 (7,0–15,0) | 8,0 (7,0–10,0) | -11% | -4,2 a 1,4 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | -1,0 | |
| Tokens (entrada, cache e saída) | 158 mil (131 mil–251 mil) | 184 mil (145 mil–211 mil) | +16% | -30 mil a 66 mil (inclui 0) |
| Custo | US$ 0,07 (US$ 0,06–US$ 0,10) | US$ 0,11 (US$ 0,07–US$ 0,17) | +49% | US$ 0,01 a US$ 0,07 |
| Custo sem cache (todo contexto como entrada) | US$ 0,33 (US$ 0,27–US$ 0,53) | US$ 0,38 (US$ 0,30–US$ 0,44) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,036 | US$ 0,068 | | |
| … releitura do contexto (leitura de cache) | US$ 0,015 | US$ 0,016 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,021 | US$ 0,021 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 19 (14–30) | 20 (14–27) | +8% | -5 a 7 (inclui 0) |
| Chamadas ao MCP | 0,0 | 7,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,6 | 1,4 | | |
| Comandos negados pela permissão | 3,0 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## mb-renomear

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 4,2 (3,0–5,0) | 6,0 (5,0–7,0) | +43% | 1,0 a 2,6 |
| Turnos | 5,2 (4,0–6,0) | 7,0 (6,0–8,0) | +35% | 1,0 a 2,6 |
| Turnos a mais com o VVPost (meta: até 1) | | | +1,8 | |
| Tokens (entrada, cache e saída) | 85 mil (73 mil–112 mil) | 106 mil (90 mil–128 mil) | +24% | 3 mil a 39 mil |
| Custo | US$ 0,04 (US$ 0,04–US$ 0,05) | US$ 0,06 (US$ 0,05–US$ 0,07) | +41% | US$ 0,01 a US$ 0,02 |
| Custo sem cache (todo contexto como entrada) | US$ 0,18 (US$ 0,15–US$ 0,23) | US$ 0,22 (US$ 0,19–US$ 0,27) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,027 | US$ 0,041 | | |
| … releitura do contexto (leitura de cache) | US$ 0,008 | US$ 0,009 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,010 | US$ 0,012 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,6 | | |
| Duração (s) | 23 (20–24) | 23 (22–25) | +1% | -1 a 2 (inclui 0) |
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
| Passos (chamadas de ferramenta) | 9,6 (4,0–16,0) | 12,4 (8,0–22,0) | +29% | -2,6 a 9,0 (inclui 0) |
| Turnos | 10,6 (5,0–17,0) | 13,4 (9,0–23,0) | +26% | -2,6 a 9,0 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | +2,8 | |
| Tokens (entrada, cache e saída) | 162 mil (110 mil–240 mil) | 211 mil (155 mil–312 mil) | +30% | -14 mil a 117 mil (inclui 0) |
| Custo | US$ 0,11 (US$ 0,08–US$ 0,15) | US$ 0,13 (US$ 0,10–US$ 0,17) | +21% | US$ -0,01 a US$ 0,06 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,36 (US$ 0,24–US$ 0,53) | US$ 0,45 (US$ 0,34–US$ 0,67) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,053 | US$ 0,075 | | |
| … releitura do contexto (leitura de cache) | US$ 0,014 | US$ 0,019 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,042 | US$ 0,039 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 44 (34–55) | 46 (35–56) | +4% | -8 a 12 (inclui 0) |
| Chamadas ao MCP | 0,0 | 2,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,2 | | |
| Comandos negados pela permissão | 0,8 | 0,8 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 15/15 | 15/15 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/15 | 0/15 | | |
| Passos (chamadas de ferramenta) | 7,3 (3,0–16,0) | 8,5 (5,0–22,0) | +17% | -1,4 a 3,9 (inclui 0) |
| Turnos | 8,3 (4,0–17,0) | 9,5 (6,0–23,0) | +15% | -1,4 a 3,9 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | +1,2 | |
| Tokens (entrada, cache e saída) | 135 mil (73 mil–251 mil) | 167 mil (90 mil–312 mil) | +23% | -7 mil a 68 mil (inclui 0) |
| Custo | US$ 0,08 (US$ 0,04–US$ 0,15) | US$ 0,10 (US$ 0,05–US$ 0,17) | +34% | US$ 0,00 a US$ 0,05 |
| Custo sem cache (todo contexto como entrada) | US$ 0,29 (US$ 0,15–US$ 0,53) | US$ 0,35 (US$ 0,19–US$ 0,67) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,038 | US$ 0,061 | | |
| … releitura do contexto (leitura de cache) | US$ 0,012 | US$ 0,015 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,024 | US$ 0,024 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,2 | | |
| Duração (s) | 29 (14–55) | 30 (14–56) | +4% | -8 a 10 (inclui 0) |
| Chamadas ao MCP | 0,0 | 3,3 | | |
| Erros de ferramenta (sem contar as negadas) | 0,2 | 0,5 | | |
| Comandos negados pela permissão | 1,3 | 0,3 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.
