# Resultados de 2026-12-03-chave-errada

Claude Code 2.1.335, modelo `claude-sonnet-5-5`, 15 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## consultar-chave-errada

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 0/5 | | |
| Nota de qualidade | 1,00 | 0,50 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 3/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 5,4 (4,0–6,0) | 5,0 (3,0–8,0) | -7% | -1,8 a 1,4 (inclui 0) |
| Turnos | 6,4 (5,0–7,0) | 6,0 (4,0–9,0) | -6% | -1,8 a 1,4 (inclui 0) |
| Tokens (entrada, cache e saída) | 110 mil (78 mil–134 mil) | 120 mil (85 mil–178 mil) | +9% | -21 mil a 46 mil (inclui 0) |
| Custo | US$ 0,05 (US$ 0,05–US$ 0,06) | US$ 0,07 (US$ 0,05–US$ 0,07) | +26% | US$ 0,01 a US$ 0,02 |
| Custo sem cache (todo contexto como entrada) | US$ 0,23 (US$ 0,16–US$ 0,28) | US$ 0,25 (US$ 0,18–US$ 0,37) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,031 | US$ 0,044 | | |
| … releitura do contexto (leitura de cache) | US$ 0,010 | US$ 0,011 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,011 | US$ 0,012 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,4 | | |
| Duração (s) | 17 (11–21) | 17 (12–26) | -0% | -5 a 6 (inclui 0) |
| Chamadas ao MCP | 0,0 | 2,4 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,2 | | |
| Comandos negados pela permissão | 2,0 | 0,2 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, resposta 5×.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 0/5 | | |
| Nota de qualidade | 1,00 | 0,50 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 3/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 5,4 (4,0–6,0) | 5,0 (3,0–8,0) | -7% | -1,8 a 1,4 (inclui 0) |
| Turnos | 6,4 (5,0–7,0) | 6,0 (4,0–9,0) | -6% | -1,8 a 1,4 (inclui 0) |
| Tokens (entrada, cache e saída) | 110 mil (78 mil–134 mil) | 120 mil (85 mil–178 mil) | +9% | -21 mil a 46 mil (inclui 0) |
| Custo | US$ 0,05 (US$ 0,05–US$ 0,06) | US$ 0,07 (US$ 0,05–US$ 0,07) | +26% | US$ 0,01 a US$ 0,02 |
| Custo sem cache (todo contexto como entrada) | US$ 0,23 (US$ 0,16–US$ 0,28) | US$ 0,25 (US$ 0,18–US$ 0,37) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,031 | US$ 0,044 | | |
| … releitura do contexto (leitura de cache) | US$ 0,010 | US$ 0,011 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,011 | US$ 0,012 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,4 | | |
| Duração (s) | 17 (11–21) | 17 (12–26) | -0% | -5 a 6 (inclui 0) |
| Chamadas ao MCP | 0,0 | 2,4 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,2 | | |
| Comandos negados pela permissão | 2,0 | 0,2 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, resposta 5×.
