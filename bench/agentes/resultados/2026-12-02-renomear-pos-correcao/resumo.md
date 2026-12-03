# Resultados de 2026-12-02-renomear-pos-correcao

Claude Code 2.1.334, modelo `claude-sonnet-5-5`, 12 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`. As rodadas baseline de `2026-12-02-manutencao` vêm de outra pasta.

## renomear-servico

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 6/6 | 4/6 | | |
| Nota de qualidade | 1,00 | 0,93 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/6 | 0/6 | | |
| Passos (chamadas de ferramenta) | 9,2 (7,0–13,0) | 16,0 (13,0–25,0) | +75% | 3,3 a 10,8 |
| Turnos | 10,2 (8,0–14,0) | 17,0 (14,0–26,0) | +67% | 3,3 a 10,8 |
| Tokens (entrada, cache e saída) | 179 mil (144 mil–235 mil) | 454 mil (355 mil–551 mil) | +153% | 212 mil a 333 mil |
| Custo | US$ 0,08 (US$ 0,07–US$ 0,10) | US$ 0,23 (US$ 0,19–US$ 0,27) | +172% | US$ 0,12 a US$ 0,17 |
| Duração (s) | 21 (18–26) | 39 (33–49) | +84% | 12 a 24 |
| Chamadas ao MCP | 0,0 | 5,7 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,5 | | |
| Comandos negados pela permissão | 2,5 | 1,7 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, docs 2×.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 6/6 | 4/6 | | |
| Nota de qualidade | 1,00 | 0,93 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/6 | 0/6 | | |
| Passos (chamadas de ferramenta) | 9,2 (7,0–13,0) | 16,0 (13,0–25,0) | +75% | 3,3 a 10,8 |
| Turnos | 10,2 (8,0–14,0) | 17,0 (14,0–26,0) | +67% | 3,3 a 10,8 |
| Tokens (entrada, cache e saída) | 179 mil (144 mil–235 mil) | 454 mil (355 mil–551 mil) | +153% | 212 mil a 333 mil |
| Custo | US$ 0,08 (US$ 0,07–US$ 0,10) | US$ 0,23 (US$ 0,19–US$ 0,27) | +172% | US$ 0,12 a US$ 0,17 |
| Duração (s) | 21 (18–26) | 39 (33–49) | +84% | 12 a 24 |
| Chamadas ao MCP | 0,0 | 5,7 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,5 | | |
| Comandos negados pela permissão | 2,5 | 1,7 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, docs 2×.
