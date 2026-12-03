# Resultados de 2026-12-03-nucleo

Claude Code 2.1.335, modelo `claude-sonnet-5-5`, 18 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`. As rodadas baseline de `2026-12-03-sem-busca` vêm de outra pasta.

## consultar-api

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 3/3 | 3/3 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 3/3 | 0/3 | | |
| Passos (chamadas de ferramenta) | 6,7 (5,0–9,0) | 3,3 (3,0–4,0) | -50% | -5,3 a -1,7 |
| Turnos | 7,7 (6,0–10,0) | 4,3 (4,0–5,0) | -43% | -5,3 a -1,7 |
| Tokens (entrada, cache e saída) | 286 mil (232 mil–392 mil) | 185 mil (184 mil–186 mil) | -35% | -207 mil a -47 mil |
| Custo | US$ 0,11 (US$ 0,06–US$ 0,19) | US$ 0,11 (US$ 0,06–US$ 0,21) | -3% | US$ -0,10 a US$ 0,10 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,58 (US$ 0,47–US$ 0,80) | US$ 0,37 (US$ 0,37–US$ 0,38) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,075 | US$ 0,088 | | |
| … releitura do contexto (leitura de cache) | US$ 0,027 | US$ 0,016 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,012 | US$ 0,007 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 19 (14–26) | 6 (6–6) | -67% | -20 a -7 |
| Chamadas ao MCP | 0,0 | 3,3 | | |
| Erros de ferramenta (sem contar as negadas) | 0,3 | 0,0 | | |
| Comandos negados pela permissão | 2,7 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## renomear-servico

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 2/3 | 3/3 | | |
| Nota de qualidade | 0,93 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/3 | 0/3 | | |
| Passos (chamadas de ferramenta) | 9,7 (4,0–14,0) | 10,0 (9,0–11,0) | +3% | -4,0 a 5,7 (inclui 0) |
| Turnos | 10,7 (5,0–15,0) | 12,0 (11,0–13,0) | +13% | -3,0 a 6,7 (inclui 0) |
| Tokens (entrada, cache e saída) | 337 mil (161 mil–465 mil) | 446 mil (442 mil–454 mil) | +32% | -15 mil a 285 mil (inclui 0) |
| Custo | US$ 0,15 (US$ 0,13–US$ 0,19) | US$ 0,18 (US$ 0,12–US$ 0,27) | +16% | US$ -0,05 a US$ 0,12 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,70 (US$ 0,33–US$ 0,96) | US$ 0,91 (US$ 0,90–US$ 0,93) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,089 | US$ 0,108 | | |
| … releitura do contexto (leitura de cache) | US$ 0,031 | US$ 0,042 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,031 | US$ 0,026 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 31 (16–40) | 23 (22–23) | -26% | -17 a 7 (inclui 0) |
| Chamadas ao MCP | 0,0 | 4,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 1,7 | | |
| Comandos negados pela permissão | 2,3 | 0,3 | | |

Critérios reprovados: sem o VVPost, docs 1×; com o VVPost, nenhum.

## quebrar-contrato

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 3/3 | 3/3 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/3 | 0/3 | | |
| Passos (chamadas de ferramenta) | 26,3 (25,0–28,0) | 19,0 (16,0–21,0) | -28% | -10,3 a -4,7 |
| Turnos | 27,3 (26,0–29,0) | 20,0 (17,0–22,0) | -27% | -10,3 a -4,7 |
| Tokens (entrada, cache e saída) | 577 mil (452 mil–807 mil) | 657 mil (629 mil–705 mil) | +14% | -128 mil a 223 mil (inclui 0) |
| Custo | US$ 0,28 (US$ 0,23–US$ 0,32) | US$ 0,27 (US$ 0,25–US$ 0,30) | -2% | US$ -0,05 a US$ 0,04 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 1,25 (US$ 1,00–US$ 1,72) | US$ 1,39 (US$ 1,33–US$ 1,50) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,106 | US$ 0,110 | | |
| … releitura do contexto (leitura de cache) | US$ 0,054 | US$ 0,062 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,115 | US$ 0,097 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 75 (66–93) | 57 (52–64) | -25% | -33 a -6 |
| Chamadas ao MCP | 0,0 | 4,3 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,7 | | |
| Comandos negados pela permissão | 3,0 | 2,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 8/9 | 9/9 | | |
| Nota de qualidade | 0,98 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 3/9 | 0/9 | | |
| Passos (chamadas de ferramenta) | 14,2 (4,0–28,0) | 10,8 (3,0–21,0) | -24% | -10,9 a 3,8 (inclui 0) |
| Turnos | 15,2 (5,0–29,0) | 12,1 (4,0–22,0) | -20% | -10,7 a 4,0 (inclui 0) |
| Tokens (entrada, cache e saída) | 400 mil (161 mil–807 mil) | 429 mil (184 mil–705 mil) | +7% | -148 mil a 196 mil (inclui 0) |
| Custo | US$ 0,18 (US$ 0,06–US$ 0,32) | US$ 0,19 (US$ 0,06–US$ 0,30) | +3% | US$ -0,07 a US$ 0,08 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,84 (US$ 0,33–US$ 1,72) | US$ 0,89 (US$ 0,37–US$ 1,50) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,090 | US$ 0,102 | | |
| … releitura do contexto (leitura de cache) | US$ 0,037 | US$ 0,040 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,053 | US$ 0,043 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 42 (14–93) | 28 (6–64) | -32% | -36 a 8 (inclui 0) |
| Chamadas ao MCP | 0,0 | 3,9 | | |
| Erros de ferramenta (sem contar as negadas) | 0,1 | 0,8 | | |
| Comandos negados pela permissão | 2,7 | 0,8 | | |

Critérios reprovados: sem o VVPost, docs 1×; com o VVPost, nenhum.
