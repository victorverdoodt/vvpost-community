# Resultados de 2026-12-03-renomear

Claude Code 2.1.335, modelo `claude-sonnet-5-5`, 10 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## renomear-servico

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 8,0 (5,0–12,0) | 6,6 (5,0–8,0) | -18% | -3,6 a 0,6 (inclui 0) |
| Turnos | 9,0 (6,0–13,0) | 8,6 (7,0–10,0) | -4% | -2,6 a 1,6 (inclui 0) |
| Tokens (entrada, cache e saída) | 152 mil (104 mil–215 mil) | 147 mil (119 mil–166 mil) | -3% | -42 mil a 31 mil (inclui 0) |
| Custo | US$ 0,08 (US$ 0,07–US$ 0,09) | US$ 0,08 (US$ 0,08–US$ 0,09) | +8% | US$ -0,00 a US$ 0,01 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,32 (US$ 0,23–US$ 0,45) | US$ 0,31 (US$ 0,25–US$ 0,35) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,041 | US$ 0,055 | | |
| … releitura do contexto (leitura de cache) | US$ 0,014 | US$ 0,013 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,024 | US$ 0,017 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,8 | | |
| Duração (s) | 20 (16–23) | 15 (14–17) | -23% | -7 a -2 |
| Chamadas ao MCP | 0,0 | 1,4 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,2 | | |
| Comandos negados pela permissão | 2,0 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 8,0 (5,0–12,0) | 6,6 (5,0–8,0) | -18% | -3,6 a 0,6 (inclui 0) |
| Turnos | 9,0 (6,0–13,0) | 8,6 (7,0–10,0) | -4% | -2,6 a 1,6 (inclui 0) |
| Tokens (entrada, cache e saída) | 152 mil (104 mil–215 mil) | 147 mil (119 mil–166 mil) | -3% | -42 mil a 31 mil (inclui 0) |
| Custo | US$ 0,08 (US$ 0,07–US$ 0,09) | US$ 0,08 (US$ 0,08–US$ 0,09) | +8% | US$ -0,00 a US$ 0,01 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,32 (US$ 0,23–US$ 0,45) | US$ 0,31 (US$ 0,25–US$ 0,35) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,041 | US$ 0,055 | | |
| … releitura do contexto (leitura de cache) | US$ 0,014 | US$ 0,013 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,024 | US$ 0,017 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,8 | | |
| Duração (s) | 20 (16–23) | 15 (14–17) | -23% | -7 a -2 |
| Chamadas ao MCP | 0,0 | 1,4 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,2 | | |
| Comandos negados pela permissão | 2,0 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.
