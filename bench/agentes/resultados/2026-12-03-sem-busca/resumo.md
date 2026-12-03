# Resultados de 2026-12-03-sem-busca

Claude Code 2.1.335, modelo `claude-sonnet-5-5`, 18 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## consultar-api

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 3/3 | 3/3 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 3/3 | 0/3 | | |
| Passos (chamadas de ferramenta) | 6,7 (5,0–9,0) | 3,7 (3,0–5,0) | -45% | -5,3 a -1,0 |
| Turnos | 7,7 (6,0–10,0) | 4,7 (4,0–6,0) | -39% | -5,3 a -1,0 |
| Tokens (entrada, cache e saída) | 286 mil (232 mil–392 mil) | 250 mil (230 mil–291 mil) | -13% | -142 mil a 38 mil (inclui 0) |
| Custo | US$ 0,11 (US$ 0,06–US$ 0,19) | US$ 0,13 (US$ 0,06–US$ 0,26) | +17% | US$ -0,09 a US$ 0,14 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,58 (US$ 0,47–US$ 0,80) | US$ 0,51 (US$ 0,46–US$ 0,59) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,075 | US$ 0,103 | | |
| … releitura do contexto (leitura de cache) | US$ 0,027 | US$ 0,022 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,012 | US$ 0,008 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 19 (14–26) | 12 (12–13) | -35% | -14 a -2 |
| Chamadas ao MCP | 0,0 | 3,7 | | |
| Erros de ferramenta (sem contar as negadas) | 0,3 | 0,0 | | |
| Comandos negados pela permissão | 2,7 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## renomear-servico

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 2/3 | 3/3 | | |
| Nota de qualidade | 0,93 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/3 | 0/3 | | |
| Passos (chamadas de ferramenta) | 9,7 (4,0–14,0) | 7,7 (5,0–11,0) | -21% | -7,3 a 3,7 (inclui 0) |
| Turnos | 10,7 (5,0–15,0) | 9,7 (7,0–13,0) | -9% | -6,3 a 4,7 (inclui 0) |
| Tokens (entrada, cache e saída) | 337 mil (161 mil–465 mil) | 426 mil (310 mil–552 mil) | +27% | -83 mil a 272 mil (inclui 0) |
| Custo | US$ 0,15 (US$ 0,13–US$ 0,19) | US$ 0,18 (US$ 0,10–US$ 0,31) | +19% | US$ -0,06 a US$ 0,15 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,70 (US$ 0,33–US$ 0,96) | US$ 0,87 (US$ 0,63–US$ 1,12) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,089 | US$ 0,121 | | |
| … releitura do contexto (leitura de cache) | US$ 0,031 | US$ 0,039 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,031 | US$ 0,021 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 31 (16–40) | 21 (18–25) | -31% | -19 a 4 (inclui 0) |
| Chamadas ao MCP | 0,0 | 3,3 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 2,3 | 0,0 | | |

Critérios reprovados: sem o VVPost, docs 1×; com o VVPost, nenhum.

## quebrar-contrato

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 3/3 | 3/3 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/3 | 0/3 | | |
| Passos (chamadas de ferramenta) | 26,3 (25,0–28,0) | 22,3 (19,0–24,0) | -15% | -7,3 a -1,3 |
| Turnos | 27,3 (26,0–29,0) | 23,3 (20,0–25,0) | -15% | -7,3 a -1,3 |
| Tokens (entrada, cache e saída) | 577 mil (452 mil–807 mil) | 836 mil (624 mil–1.053 mil) | +45% | -2 mil a 521 mil (inclui 0) |
| Custo | US$ 0,28 (US$ 0,23–US$ 0,32) | US$ 0,30 (US$ 0,27–US$ 0,33) | +8% | US$ -0,03 a US$ 0,08 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 1,25 (US$ 1,00–US$ 1,72) | US$ 1,76 (US$ 1,32–US$ 2,20) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,106 | US$ 0,114 | | |
| … releitura do contexto (leitura de cache) | US$ 0,054 | US$ 0,080 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,115 | US$ 0,105 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 75 (66–93) | 66 (58–75) | -12% | -26 a 5 (inclui 0) |
| Chamadas ao MCP | 0,0 | 5,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 3,0 | 3,3 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 8/9 | 9/9 | | |
| Nota de qualidade | 0,98 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 3/9 | 0/9 | | |
| Passos (chamadas de ferramenta) | 14,2 (4,0–28,0) | 11,2 (3,0–24,0) | -21% | -11,1 a 4,9 (inclui 0) |
| Turnos | 15,2 (5,0–29,0) | 12,6 (4,0–25,0) | -18% | -10,8 a 5,1 (inclui 0) |
| Tokens (entrada, cache e saída) | 400 mil (161 mil–807 mil) | 504 mil (230 mil–1.053 mil) | +26% | -106 mil a 316 mil (inclui 0) |
| Custo | US$ 0,18 (US$ 0,06–US$ 0,32) | US$ 0,20 (US$ 0,06–US$ 0,33) | +13% | US$ -0,06 a US$ 0,11 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,84 (US$ 0,33–US$ 1,72) | US$ 1,04 (US$ 0,46–US$ 2,20) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,090 | US$ 0,113 | | |
| … releitura do contexto (leitura de cache) | US$ 0,037 | US$ 0,047 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,053 | US$ 0,045 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 42 (14–93) | 33 (12–75) | -20% | -32 a 14 (inclui 0) |
| Chamadas ao MCP | 0,0 | 4,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,1 | 0,0 | | |
| Comandos negados pela permissão | 2,7 | 1,1 | | |

Critérios reprovados: sem o VVPost, docs 1×; com o VVPost, nenhum.
