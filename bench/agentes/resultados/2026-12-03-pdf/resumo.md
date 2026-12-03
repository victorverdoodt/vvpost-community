# Resultados de 2026-12-03-pdf

Claude Code 2.1.335, modelo `claude-sonnet-5-5`, 10 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## conferir-pdf

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 1/5 | 5/5 | | |
| Nota de qualidade | 0,60 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 16,8 (10,0–31,0) | 11,4 (8,0–15,0) | -32% | -13,0 a 1,0 (inclui 0) |
| Turnos | 17,8 (11,0–32,0) | 12,4 (9,0–16,0) | -30% | -13,0 a 1,0 (inclui 0) |
| Tokens (entrada, cache e saída) | 323 mil (200 mil–663 mil) | 315 mil (242 mil–419 mil) | -2% | -189 mil a 129 mil (inclui 0) |
| Custo | US$ 0,13 (US$ 0,08–US$ 0,25) | US$ 0,19 (US$ 0,17–US$ 0,21) | +40% | US$ -0,01 a US$ 0,10 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,68 (US$ 0,42–US$ 1,38) | US$ 0,65 (US$ 0,50–US$ 0,87) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,062 | US$ 0,130 | | |
| … releitura do contexto (leitura de cache) | US$ 0,030 | US$ 0,028 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,041 | US$ 0,028 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 6,0 | | |
| Duração (s) | 38 (23–68) | 42 (30–55) | +10% | -13 a 18 (inclui 0) |
| Chamadas ao MCP | 0,0 | 7,0 | | |
| Erros de ferramenta (sem contar as negadas) | 1,4 | 0,4 | | |
| Comandos negados pela permissão | 7,0 | 0,4 | | |

Critérios reprovados: sem o VVPost, diagrama 2×, imagem 2×, pdf 4×, resposta 2×; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 1/5 | 5/5 | | |
| Nota de qualidade | 0,60 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 16,8 (10,0–31,0) | 11,4 (8,0–15,0) | -32% | -13,0 a 1,0 (inclui 0) |
| Turnos | 17,8 (11,0–32,0) | 12,4 (9,0–16,0) | -30% | -13,0 a 1,0 (inclui 0) |
| Tokens (entrada, cache e saída) | 323 mil (200 mil–663 mil) | 315 mil (242 mil–419 mil) | -2% | -189 mil a 129 mil (inclui 0) |
| Custo | US$ 0,13 (US$ 0,08–US$ 0,25) | US$ 0,19 (US$ 0,17–US$ 0,21) | +40% | US$ -0,01 a US$ 0,10 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,68 (US$ 0,42–US$ 1,38) | US$ 0,65 (US$ 0,50–US$ 0,87) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,062 | US$ 0,130 | | |
| … releitura do contexto (leitura de cache) | US$ 0,030 | US$ 0,028 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,041 | US$ 0,028 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 6,0 | | |
| Duração (s) | 38 (23–68) | 42 (30–55) | +10% | -13 a 18 (inclui 0) |
| Chamadas ao MCP | 0,0 | 7,0 | | |
| Erros de ferramenta (sem contar as negadas) | 1,4 | 0,4 | | |
| Comandos negados pela permissão | 7,0 | 0,4 | | |

Critérios reprovados: sem o VVPost, diagrama 2×, imagem 2×, pdf 4×, resposta 2×; com o VVPost, nenhum.
