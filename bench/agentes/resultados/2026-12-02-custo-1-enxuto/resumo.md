# Resultados de 2026-12-02-custo-1-enxuto

Claude Code 2.1.334, modelo `claude-sonnet-5-5`, 36 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`. As rodadas baseline de `2026-12-02-manutencao`; baseline de `2026-10-26-mcp-atual` vêm de outra pasta.

## consultar-api

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 6/6 | 6/6 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 6/6 | 0/6 | | |
| Passos (chamadas de ferramenta) | 5,8 (5,0–7,0) | 11,7 (9,0–16,0) | +100% | 4,2 a 7,7 |
| Turnos | 6,8 (6,0–8,0) | 12,7 (10,0–17,0) | +85% | 4,2 a 7,7 |
| Tokens (entrada, cache e saída) | 113 mil (109 mil–127 mil) | 294 mil (238 mil–379 mil) | +159% | 146 mil a 218 mil |
| Custo | US$ 0,05 (US$ 0,05–US$ 0,06) | US$ 0,11 (US$ 0,10–US$ 0,13) | +110% | US$ 0,05 a US$ 0,07 |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,032 | US$ 0,067 | | |
| … releitura do contexto (leitura de cache) | US$ 0,010 | US$ 0,028 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,011 | US$ 0,018 | | |
| Duração (s) | 19 (12–32) | 18 (15–24) | -5% | -8 a 5 (inclui 0) |
| Chamadas ao MCP | 0,0 | 9,3 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 5,0 | | |
| Comandos negados pela permissão | 2,0 | 0,2 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## deprecar-endpoint

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 6/6 | 6/6 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/6 | 0/6 | | |
| Passos (chamadas de ferramenta) | 15,3 (12,0–19,0) | 18,3 (16,0–20,0) | +20% | 0,3 a 5,5 |
| Turnos | 16,3 (13,0–20,0) | 20,3 (18,0–22,0) | +24% | 1,3 a 6,5 |
| Tokens (entrada, cache e saída) | 180 mil (138 mil–252 mil) | 338 mil (256 mil–440 mil) | +88% | 92 mil a 224 mil |
| Custo | US$ 0,15 (US$ 0,12–US$ 0,18) | US$ 0,19 (US$ 0,17–US$ 0,21) | +32% | US$ 0,02 a US$ 0,07 |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,066 | US$ 0,107 | | |
| … releitura do contexto (leitura de cache) | US$ 0,016 | US$ 0,031 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,064 | US$ 0,054 | | |
| Duração (s) | 37 (31–46) | 35 (33–39) | -5% | -7 a 3 (inclui 0) |
| Chamadas ao MCP | 0,0 | 5,7 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,8 | | |
| Comandos negados pela permissão | 1,7 | 1,2 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

Observações: sem o VVPost, deprecatedNoOpenapi 6/6; com o VVPost, deprecatedNoOpenapi 6/6.

## mudar-auth

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/6 | 2/6 | | |
| Nota de qualidade | 0,93 | 0,87 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 6/6 | 0/6 | | |
| Passos (chamadas de ferramenta) | 26,2 (19,0–32,0) | 18,3 (16,0–22,0) | -30% | -11,3 a -4,0 |
| Turnos | 27,2 (20,0–33,0) | 19,3 (17,0–23,0) | -29% | -11,3 a -4,0 |
| Tokens (entrada, cache e saída) | 363 mil (225 mil–417 mil) | 375 mil (312 mil–505 mil) | +3% | -55 mil a 94 mil (inclui 0) |
| Custo | US$ 0,22 (US$ 0,19–US$ 0,24) | US$ 0,21 (US$ 0,19–US$ 0,23) | -8% | US$ -0,03 a US$ 0,00 (inclui 0) |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,098 | US$ 0,109 | | |
| … releitura do contexto (leitura de cache) | US$ 0,033 | US$ 0,034 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,094 | US$ 0,065 | | |
| Duração (s) | 57 (45–63) | 41 (37–46) | -28% | -21 a -10 |
| Chamadas ao MCP | 0,0 | 4,5 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,5 | | |
| Comandos negados pela permissão | 3,0 | 1,5 | | |

Critérios reprovados: sem o VVPost, valido 1×, api 1×; com o VVPost, api 4×.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 17/18 | 14/18 | | |
| Nota de qualidade | 0,98 | 0,96 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 12/18 | 0/18 | | |
| Passos (chamadas de ferramenta) | 15,8 (5,0–32,0) | 16,1 (9,0–22,0) | +2% | -4,1 a 4,5 (inclui 0) |
| Turnos | 16,8 (6,0–33,0) | 17,4 (10,0–23,0) | +4% | -3,8 a 4,9 (inclui 0) |
| Tokens (entrada, cache e saída) | 219 mil (109 mil–417 mil) | 336 mil (238 mil–505 mil) | +54% | 55 mil a 176 mil |
| Custo | US$ 0,14 (US$ 0,05–US$ 0,24) | US$ 0,17 (US$ 0,10–US$ 0,23) | +21% | US$ -0,01 a US$ 0,07 (inclui 0) |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,065 | US$ 0,094 | | |
| … releitura do contexto (leitura de cache) | US$ 0,020 | US$ 0,031 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,056 | US$ 0,046 | | |
| Duração (s) | 38 (12–63) | 32 (15–46) | -17% | -15 a 3 (inclui 0) |
| Chamadas ao MCP | 0,0 | 6,5 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 2,1 | | |
| Comandos negados pela permissão | 2,2 | 0,9 | | |

Critérios reprovados: sem o VVPost, valido 1×, api 1×; com o VVPost, api 4×.
