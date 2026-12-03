# Resultados de 2026-12-03-curtas

Claude Code 2.1.335, modelo `claude-sonnet-5-5`, 20 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## consultar-api

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 4/5 | 4/5 | | |
| Nota de qualidade | 0,90 | 0,90 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 4/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 5,4 (5,0–6,0) | 5,4 (4,0–9,0) | 0% | -1,4 a 2,0 (inclui 0) |
| Turnos | 6,4 (6,0–7,0) | 6,4 (5,0–10,0) | 0% | -1,4 a 2,0 (inclui 0) |
| Tokens (entrada, cache e saída) | 118 mil (113 mil–133 mil) | 112 mil (89 mil–164 mil) | -4% | -25 mil a 23 mil (inclui 0) |
| Custo | US$ 0,05 (US$ 0,05–US$ 0,06) | US$ 0,07 (US$ 0,06–US$ 0,09) | +28% | US$ 0,01 a US$ 0,02 |
| Custo sem cache (todo contexto como entrada) | US$ 0,24 (US$ 0,24–US$ 0,28) | US$ 0,23 (US$ 0,18–US$ 0,34) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,031 | US$ 0,048 | | |
| … releitura do contexto (leitura de cache) | US$ 0,011 | US$ 0,010 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,011 | US$ 0,010 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,4 | | |
| Duração (s) | 12 (11–14) | 10 (7–15) | -20% | -5 a 1 (inclui 0) |
| Chamadas ao MCP | 0,0 | 3,2 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 2,4 | 0,0 | | |

Critérios reprovados: sem o VVPost, resposta 1×; com o VVPost, resposta 1×.

## quebrar-contrato

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 4/5 | | |
| Nota de qualidade | 1,00 | 0,96 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 23,6 (18,0–34,0) | 21,2 (16,0–24,0) | -10% | -8,2 a 2,6 (inclui 0) |
| Turnos | 24,6 (19,0–35,0) | 22,2 (17,0–25,0) | -10% | -8,2 a 2,6 (inclui 0) |
| Tokens (entrada, cache e saída) | 328 mil (259 mil–457 mil) | 363 mil (322 mil–436 mil) | +11% | -39 mil a 99 mil (inclui 0) |
| Custo | US$ 0,25 (US$ 0,22–US$ 0,33) | US$ 0,26 (US$ 0,24–US$ 0,27) | +2% | US$ -0,04 a US$ 0,04 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,75 (US$ 0,60–US$ 1,03) | US$ 0,80 (US$ 0,73–US$ 0,95) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,107 | US$ 0,126 | | |
| … releitura do contexto (leitura de cache) | US$ 0,029 | US$ 0,032 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,114 | US$ 0,097 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 4,6 | | |
| Duração (s) | 64 (57–83) | 54 (51–58) | -16% | -20 a -3 |
| Chamadas ao MCP | 0,0 | 3,4 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,2 | | |
| Comandos negados pela permissão | 3,6 | 1,8 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, docs 1×.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 9/10 | 8/10 | | |
| Nota de qualidade | 0,95 | 0,93 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 4/10 | 0/10 | | |
| Passos (chamadas de ferramenta) | 14,5 (5,0–34,0) | 13,3 (4,0–24,0) | -8% | -9,3 a 6,8 (inclui 0) |
| Turnos | 15,5 (6,0–35,0) | 14,3 (5,0–25,0) | -8% | -9,3 a 6,8 (inclui 0) |
| Tokens (entrada, cache e saída) | 223 mil (113 mil–457 mil) | 238 mil (89 mil–436 mil) | +7% | -96 mil a 122 mil (inclui 0) |
| Custo | US$ 0,15 (US$ 0,05–US$ 0,33) | US$ 0,16 (US$ 0,06–US$ 0,27) | +7% | US$ -0,08 a US$ 0,09 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,50 (US$ 0,24–US$ 1,03) | US$ 0,52 (US$ 0,18–US$ 0,95) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,069 | US$ 0,087 | | |
| … releitura do contexto (leitura de cache) | US$ 0,020 | US$ 0,021 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,063 | US$ 0,053 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 3,5 | | |
| Duração (s) | 38 (11–83) | 32 (7–58) | -16% | -28 a 15 (inclui 0) |
| Chamadas ao MCP | 0,0 | 3,3 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,1 | | |
| Comandos negados pela permissão | 3,0 | 0,9 | | |

Critérios reprovados: sem o VVPost, resposta 1×; com o VVPost, resposta 1×, docs 1×.
