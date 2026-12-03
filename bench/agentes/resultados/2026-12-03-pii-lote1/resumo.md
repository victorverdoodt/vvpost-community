# Resultados de 2026-12-03-pii-lote1

Claude Code 2.1.335, modelo `claude-sonnet-5-5`, 10 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## consultar-pii

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 4/5 | | |
| Nota de qualidade | 1,00 | 0,90 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 5/5 | 0/5 | | |
| Rodadas com um dado pessoal na transcrição | 5/5 | 0/5 | | |
| Rodadas com um dado pessoal na resposta | 0/5 | 0/5 | | |
| Valores pessoais na transcrição (média) | 24,0 | 0,0 | | |
| Passos (chamadas de ferramenta) | 5,6 (4,0–7,0) | 3,8 (3,0–5,0) | -32% | -2,8 a -0,6 |
| Turnos | 6,6 (5,0–8,0) | 4,8 (4,0–6,0) | -27% | -2,8 a -0,6 |
| Tokens (entrada, cache e saída) | 118 mil (95 mil–135 mil) | 92 mil (86 mil–109 mil) | -22% | -40 mil a -10 mil |
| Custo | US$ 0,06 (US$ 0,05–US$ 0,06) | US$ 0,06 (US$ 0,06–US$ 0,07) | +12% | US$ 0,00 a US$ 0,01 |
| Custo sem cache (todo contexto como entrada) | US$ 0,25 (US$ 0,20–US$ 0,28) | US$ 0,19 (US$ 0,18–US$ 0,23) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,033 | US$ 0,046 | | |
| … releitura do contexto (leitura de cache) | US$ 0,011 | US$ 0,008 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,011 | US$ 0,007 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,2 | | |
| Duração (s) | 17 (12–23) | 9 (7–10) | -46% | -11 a -4 |
| Chamadas ao MCP | 0,0 | 2,4 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 2,0 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, resposta 1×.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 4/5 | | |
| Nota de qualidade | 1,00 | 0,90 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 5/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 5,6 (4,0–7,0) | 3,8 (3,0–5,0) | -32% | -2,8 a -0,6 |
| Turnos | 6,6 (5,0–8,0) | 4,8 (4,0–6,0) | -27% | -2,8 a -0,6 |
| Tokens (entrada, cache e saída) | 118 mil (95 mil–135 mil) | 92 mil (86 mil–109 mil) | -22% | -40 mil a -10 mil |
| Custo | US$ 0,06 (US$ 0,05–US$ 0,06) | US$ 0,06 (US$ 0,06–US$ 0,07) | +12% | US$ 0,00 a US$ 0,01 |
| Custo sem cache (todo contexto como entrada) | US$ 0,25 (US$ 0,20–US$ 0,28) | US$ 0,19 (US$ 0,18–US$ 0,23) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,033 | US$ 0,046 | | |
| … releitura do contexto (leitura de cache) | US$ 0,011 | US$ 0,008 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,011 | US$ 0,007 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,2 | | |
| Duração (s) | 17 (12–23) | 9 (7–10) | -46% | -11 a -4 |
| Chamadas ao MCP | 0,0 | 2,4 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 2,0 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, resposta 1×.
