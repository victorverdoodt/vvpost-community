# Resultados de 2026-12-03-c4

Claude Code 2.1.335, modelo `claude-sonnet-5-5`, 10 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## c4-pagamento

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 3/5 | | |
| Nota de qualidade | 1,00 | 0,92 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 27,0 (17,0–33,0) | 18,4 (14,0–23,0) | -32% | -13,8 a -2,8 |
| Turnos | 28,0 (18,0–34,0) | 19,4 (15,0–24,0) | -31% | -13,8 a -2,8 |
| Tokens (entrada, cache e saída) | 354 mil (239 mil–400 mil) | 479 mil (349 mil–641 mil) | +35% | 16 mil a 237 mil |
| Custo | US$ 0,30 (US$ 0,24–US$ 0,33) | US$ 0,32 (US$ 0,25–US$ 0,40) | +6% | US$ -0,03 a US$ 0,07 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,81 (US$ 0,55–US$ 0,92) | US$ 1,05 (US$ 0,78–US$ 1,41) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,138 | US$ 0,157 | | |
| … releitura do contexto (leitura de cache) | US$ 0,031 | US$ 0,043 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,135 | US$ 0,120 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 5,6 | | |
| Duração (s) | 71 (51–79) | 67 (50–88) | -5% | -17 a 11 (inclui 0) |
| Chamadas ao MCP | 0,0 | 7,6 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,4 | | |
| Comandos negados pela permissão | 2,6 | 1,6 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, docs 2×.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 3/5 | | |
| Nota de qualidade | 1,00 | 0,92 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 27,0 (17,0–33,0) | 18,4 (14,0–23,0) | -32% | -13,8 a -2,8 |
| Turnos | 28,0 (18,0–34,0) | 19,4 (15,0–24,0) | -31% | -13,8 a -2,8 |
| Tokens (entrada, cache e saída) | 354 mil (239 mil–400 mil) | 479 mil (349 mil–641 mil) | +35% | 16 mil a 237 mil |
| Custo | US$ 0,30 (US$ 0,24–US$ 0,33) | US$ 0,32 (US$ 0,25–US$ 0,40) | +6% | US$ -0,03 a US$ 0,07 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,81 (US$ 0,55–US$ 0,92) | US$ 1,05 (US$ 0,78–US$ 1,41) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,138 | US$ 0,157 | | |
| … releitura do contexto (leitura de cache) | US$ 0,031 | US$ 0,043 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,135 | US$ 0,120 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 5,6 | | |
| Duração (s) | 71 (51–79) | 67 (50–88) | -5% | -17 a 11 (inclui 0) |
| Chamadas ao MCP | 0,0 | 7,6 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,4 | | |
| Comandos negados pela permissão | 2,6 | 1,6 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, docs 2×.
