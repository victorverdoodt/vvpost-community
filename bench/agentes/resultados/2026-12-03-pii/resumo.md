# Resultados de 2026-12-03-pii

Claude Code 2.1.335, modelo `claude-sonnet-5-5`, 20 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## consultar-pii

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 10/10 | 9/10 | | |
| Nota de qualidade | 1,00 | 0,95 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 10/10 | 0/10 | | |
| Rodadas com um dado pessoal na transcrição | 10/10 | 0/10 | | |
| Rodadas com um dado pessoal na resposta | 0/10 | 0/10 | | |
| Valores pessoais na transcrição (média) | 24,0 | 0,0 | | |
| Passos (chamadas de ferramenta) | 5,5 (4,0–7,0) | 3,7 (3,0–5,0) | -33% | -2,4 a -1,2 |
| Turnos | 6,5 (5,0–8,0) | 4,7 (4,0–6,0) | -28% | -2,4 a -1,2 |
| Tokens (entrada, cache e saída) | 116 mil (95 mil–135 mil) | 88 mil (65 mil–109 mil) | -24% | -37 mil a -19 mil |
| Custo | US$ 0,06 (US$ 0,05–US$ 0,06) | US$ 0,06 (US$ 0,06–US$ 0,07) | +13% | US$ 0,00 a US$ 0,01 |
| Custo sem cache (todo contexto como entrada) | US$ 0,24 (US$ 0,20–US$ 0,28) | US$ 0,18 (US$ 0,14–US$ 0,23) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,033 | US$ 0,047 | | |
| … releitura do contexto (leitura de cache) | US$ 0,011 | US$ 0,008 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,011 | US$ 0,007 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,1 | | |
| Duração (s) | 17 (12–23) | 10 (7–13) | -44% | -10 a -5 |
| Chamadas ao MCP | 0,0 | 2,4 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 2,0 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, resposta 1×.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 10/10 | 9/10 | | |
| Nota de qualidade | 1,00 | 0,95 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 10/10 | 0/10 | | |
| Passos (chamadas de ferramenta) | 5,5 (4,0–7,0) | 3,7 (3,0–5,0) | -33% | -2,4 a -1,2 |
| Turnos | 6,5 (5,0–8,0) | 4,7 (4,0–6,0) | -28% | -2,4 a -1,2 |
| Tokens (entrada, cache e saída) | 116 mil (95 mil–135 mil) | 88 mil (65 mil–109 mil) | -24% | -37 mil a -19 mil |
| Custo | US$ 0,06 (US$ 0,05–US$ 0,06) | US$ 0,06 (US$ 0,06–US$ 0,07) | +13% | US$ 0,00 a US$ 0,01 |
| Custo sem cache (todo contexto como entrada) | US$ 0,24 (US$ 0,20–US$ 0,28) | US$ 0,18 (US$ 0,14–US$ 0,23) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,033 | US$ 0,047 | | |
| … releitura do contexto (leitura de cache) | US$ 0,011 | US$ 0,008 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,011 | US$ 0,007 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,1 | | |
| Duração (s) | 17 (12–23) | 10 (7–13) | -44% | -10 a -5 |
| Chamadas ao MCP | 0,0 | 2,4 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 2,0 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, resposta 1×.
