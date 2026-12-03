# Resultados de 2026-12-03-reais-microblog-passo-unico

Claude Code 2.1.336, modelo `claude-sonnet-5-5`, 30 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## mb-consultar

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 8,0 (6,0–14,0) | 9,0 (8,0–11,0) | +13% | -2,2 a 3,4 (inclui 0) |
| Turnos | 9,0 (7,0–15,0) | 10,0 (9,0–12,0) | +11% | -2,2 a 3,4 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | +1,0 | |
| Tokens (entrada, cache e saída) | 158 mil (131 mil–251 mil) | 250 mil (227 mil–312 mil) | +58% | 40 mil a 139 mil |
| Custo | US$ 0,07 (US$ 0,06–US$ 0,10) | US$ 0,13 (US$ 0,11–US$ 0,15) | +78% | US$ 0,04 a US$ 0,07 |
| Custo sem cache (todo contexto como entrada) | US$ 0,33 (US$ 0,27–US$ 0,53) | US$ 0,52 (US$ 0,47–US$ 0,65) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,036 | US$ 0,077 | | |
| … releitura do contexto (leitura de cache) | US$ 0,015 | US$ 0,023 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,021 | US$ 0,027 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,0 | | |
| Duração (s) | 19 (14–30) | 25 (20–33) | +36% | -0 a 13 (inclui 0) |
| Chamadas ao MCP | 0,0 | 7,8 | | |
| Erros de ferramenta (sem contar as negadas) | 0,6 | 2,6 | | |
| Comandos negados pela permissão | 3,0 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## mb-renomear

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 4,2 (3,0–5,0) | 6,2 (5,0–8,0) | +48% | 0,8 a 3,2 |
| Turnos | 5,2 (4,0–6,0) | 7,2 (6,0–9,0) | +38% | 0,8 a 3,2 |
| Turnos a mais com o VVPost (meta: até 1) | | | +2,0 | |
| Tokens (entrada, cache e saída) | 85 mil (73 mil–112 mil) | 124 mil (105 mil–151 mil) | +46% | 18 mil a 60 mil |
| Custo | US$ 0,04 (US$ 0,04–US$ 0,05) | US$ 0,06 (US$ 0,05–US$ 0,07) | +42% | US$ 0,01 a US$ 0,02 |
| Custo sem cache (todo contexto como entrada) | US$ 0,18 (US$ 0,15–US$ 0,23) | US$ 0,26 (US$ 0,22–US$ 0,31) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,027 | US$ 0,039 | | |
| … releitura do contexto (leitura de cache) | US$ 0,008 | US$ 0,011 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,010 | US$ 0,012 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,0 | | |
| Duração (s) | 23 (20–24) | 26 (23–30) | +13% | 1 a 6 |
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
| Passos (chamadas de ferramenta) | 9,6 (4,0–16,0) | 17,0 (8,0–23,0) | +77% | 1,6 a 12,8 |
| Turnos | 10,6 (5,0–17,0) | 18,0 (9,0–24,0) | +70% | 1,6 a 12,8 |
| Turnos a mais com o VVPost (meta: até 1) | | | +7,4 | |
| Tokens (entrada, cache e saída) | 162 mil (110 mil–240 mil) | 280 mil (144 mil–502 mil) | +72% | 11 mil a 242 mil |
| Custo | US$ 0,11 (US$ 0,08–US$ 0,15) | US$ 0,15 (US$ 0,10–US$ 0,19) | +35% | US$ 0,00 a US$ 0,07 |
| Custo sem cache (todo contexto como entrada) | US$ 0,36 (US$ 0,24–US$ 0,53) | US$ 0,60 (US$ 0,31–US$ 1,05) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,053 | US$ 0,073 | | |
| … releitura do contexto (leitura de cache) | US$ 0,014 | US$ 0,026 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,042 | US$ 0,049 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,8 | | |
| Duração (s) | 44 (34–55) | 52 (35–85) | +18% | -8 a 26 (inclui 0) |
| Chamadas ao MCP | 0,0 | 1,4 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,2 | | |
| Comandos negados pela permissão | 0,8 | 1,4 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 15/15 | 15/15 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/15 | 0/15 | | |
| Passos (chamadas de ferramenta) | 7,3 (3,0–16,0) | 10,7 (5,0–23,0) | +48% | 0,3 a 6,9 |
| Turnos | 8,3 (4,0–17,0) | 11,7 (6,0–24,0) | +42% | 0,3 a 6,9 |
| Turnos a mais com o VVPost (meta: até 1) | | | +3,5 | |
| Tokens (entrada, cache e saída) | 135 mil (73 mil–251 mil) | 218 mil (105 mil–502 mil) | +61% | 31 mil a 145 mil |
| Custo | US$ 0,08 (US$ 0,04–US$ 0,15) | US$ 0,11 (US$ 0,05–US$ 0,19) | +50% | US$ 0,01 a US$ 0,06 |
| Custo sem cache (todo contexto como entrada) | US$ 0,29 (US$ 0,15–US$ 0,53) | US$ 0,46 (US$ 0,22–US$ 1,05) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,038 | US$ 0,063 | | |
| … releitura do contexto (leitura de cache) | US$ 0,012 | US$ 0,020 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,024 | US$ 0,030 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,3 | | |
| Duração (s) | 29 (14–55) | 34 (20–85) | +21% | -4 a 17 (inclui 0) |
| Chamadas ao MCP | 0,0 | 3,4 | | |
| Erros de ferramenta (sem contar as negadas) | 0,2 | 0,9 | | |
| Comandos negados pela permissão | 1,3 | 0,5 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.
