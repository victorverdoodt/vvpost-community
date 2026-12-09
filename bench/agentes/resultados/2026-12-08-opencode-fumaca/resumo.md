# Resultados de C:\Users\victo\bench-opencode\vvpost-community\bench\agentes\resultados\2026-12-08-opencode-fumaca

OpenCode, modelo `opencode/deepseek-v4.1-flash-free`, 2 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## consultar-api

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 1/1 | 1/1 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/1 | 0/1 | | |
| Passos (chamadas de ferramenta) | 6,0 (6,0–6,0) | 2,0 (2,0–2,0) | -67% | -4,0 a -4,0 |
| Turnos | 5,0 (5,0–5,0) | 3,0 (3,0–3,0) | -40% | -2,0 a -2,0 |
| Turnos a mais com o VVPost | | | -2,0 | |
| Requisições ao modelo | 5,0 (5,0–5,0) | 3,0 (3,0–3,0) | -40% | -2,0 a -2,0 |
| Requisições a mais com o VVPost (meta: até 1) | | | -2,0 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 10.397 | 25.169 | +14.772 | |
| Escrita de cache na 1ª requisição (tokens) | 0 | 0 | | |
| Tokens (entrada, cache e saída) | 64 mil (64 mil–64 mil) | 79 mil (79 mil–79 mil) | +22% | 14 mil a 14 mil |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 162 (162–162) | 153 (153–153) | -6% | -10 a -10 |
| Chamadas ao MCP | 0,0 | 2,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 0,0 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 1/1 | 1/1 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/1 | 0/1 | | |
| Passos (chamadas de ferramenta) | 6,0 (6,0–6,0) | 2,0 (2,0–2,0) | -67% | -4,0 a -4,0 |
| Turnos | 5,0 (5,0–5,0) | 3,0 (3,0–3,0) | -40% | -2,0 a -2,0 |
| Turnos a mais com o VVPost | | | -2,0 | |
| Requisições ao modelo | 5,0 (5,0–5,0) | 3,0 (3,0–3,0) | -40% | -2,0 a -2,0 |
| Requisições a mais com o VVPost (meta: até 1) | | | -2,0 | |
| Contexto da 1ª requisição (prefixo fixo, tokens) | 10.397 | 25.169 | +14.772 | |
| Escrita de cache na 1ª requisição (tokens) | 0 | 0 | | |
| Tokens (entrada, cache e saída) | 64 mil (64 mil–64 mil) | 79 mil (79 mil–79 mil) | +22% | 14 mil a 14 mil |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 162 (162–162) | 153 (153–153) | -6% | -10 a -10 |
| Chamadas ao MCP | 0,0 | 2,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 0,0 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.
