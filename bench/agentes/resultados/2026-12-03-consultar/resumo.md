# Resultados de 2026-12-03-consultar

Claude Code 2.1.335, modelo `claude-sonnet-5-5`, 10 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## consultar-api

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 5/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 5,4 (5,0–6,0) | 4,0 (3,0–6,0) | -26% | -2,4 a -0,2 |
| Turnos | 6,4 (6,0–7,0) | 5,0 (4,0–7,0) | -22% | -2,4 a -0,2 |
| Tokens (entrada, cache e saída) | 121 mil (110 mil–135 mil) | 92 mil (85 mil–114 mil) | -24% | -40 mil a -15 mil |
| Custo | US$ 0,05 (US$ 0,05–US$ 0,06) | US$ 0,06 (US$ 0,06–US$ 0,07) | +14% | US$ 0,00 a US$ 0,01 |
| Custo sem cache (todo contexto como entrada) | US$ 0,25 (US$ 0,23–US$ 0,28) | US$ 0,19 (US$ 0,18–US$ 0,24) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,031 | US$ 0,044 | | |
| … releitura do contexto (leitura de cache) | US$ 0,011 | US$ 0,008 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,011 | US$ 0,008 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,2 | | |
| Duração (s) | 11 (11–12) | 8 (7–10) | -26% | -4 a -2 |
| Chamadas ao MCP | 0,0 | 2,6 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 2,4 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 5/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 5,4 (5,0–6,0) | 4,0 (3,0–6,0) | -26% | -2,4 a -0,2 |
| Turnos | 6,4 (6,0–7,0) | 5,0 (4,0–7,0) | -22% | -2,4 a -0,2 |
| Tokens (entrada, cache e saída) | 121 mil (110 mil–135 mil) | 92 mil (85 mil–114 mil) | -24% | -40 mil a -15 mil |
| Custo | US$ 0,05 (US$ 0,05–US$ 0,06) | US$ 0,06 (US$ 0,06–US$ 0,07) | +14% | US$ 0,00 a US$ 0,01 |
| Custo sem cache (todo contexto como entrada) | US$ 0,25 (US$ 0,23–US$ 0,28) | US$ 0,19 (US$ 0,18–US$ 0,24) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,031 | US$ 0,044 | | |
| … releitura do contexto (leitura de cache) | US$ 0,011 | US$ 0,008 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,011 | US$ 0,008 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,2 | | |
| Duração (s) | 11 (11–12) | 8 (7–10) | -26% | -4 a -2 |
| Chamadas ao MCP | 0,0 | 2,6 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 2,4 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.
