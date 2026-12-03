# Resultados de 2026-12-03-longas

Claude Code 2.1.335, modelo `claude-sonnet-5-5`, 30 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## versao-2

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 0/5 | 3/5 | | |
| Nota de qualidade | 0,56 | 0,88 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 30,6 (23,0–36,0) | 27,8 (24,0–33,0) | -9% | -7,2 a 2,2 (inclui 0) |
| Turnos | 31,6 (24,0–37,0) | 30,6 (27,0–36,0) | -3% | -5,4 a 3,8 (inclui 0) |
| Tokens (entrada, cache e saída) | 601 mil (464 mil–743 mil) | 623 mil (481 mil–906 mil) | +4% | -122 mil a 182 mil (inclui 0) |
| Custo | US$ 0,34 (US$ 0,30–US$ 0,38) | US$ 0,36 (US$ 0,32–US$ 0,43) | +6% | US$ -0,02 a US$ 0,07 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 1,32 (US$ 1,03–US$ 1,61) | US$ 1,36 (US$ 1,07–US$ 1,96) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,146 | US$ 0,164 | | |
| … releitura do contexto (leitura de cache) | US$ 0,055 | US$ 0,057 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,143 | US$ 0,144 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 3,0 | | |
| Duração (s) | 84 (77–92) | 82 (70–100) | -3% | -13 a 8 (inclui 0) |
| Chamadas ao MCP | 0,0 | 6,2 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 1,8 | | |
| Comandos negados pela permissão | 4,4 | 2,8 | | |

Critérios reprovados: sem o VVPost, aceite 2×, valido 3×, api 3×, docs 3×; com o VVPost, aceite 2×, docs 1×.

## novo-endpoint

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 3/5 | | |
| Nota de qualidade | 1,00 | 0,92 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 27,2 (24,0–30,0) | 22,8 (17,0–27,0) | -16% | -8,0 a -1,0 |
| Turnos | 28,2 (25,0–31,0) | 23,8 (18,0–28,0) | -16% | -8,0 a -1,0 |
| Tokens (entrada, cache e saída) | 379 mil (331 mil–405 mil) | 494 mil (413 mil–591 mil) | +30% | 53 mil a 179 mil |
| Custo | US$ 0,32 (US$ 0,26–US$ 0,39) | US$ 0,29 (US$ 0,25–US$ 0,31) | -11% | US$ -0,08 a US$ 0,01 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,88 (US$ 0,75–US$ 0,96) | US$ 1,07 (US$ 0,91–US$ 1,27) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,142 | US$ 0,136 | | |
| … releitura do contexto (leitura de cache) | US$ 0,033 | US$ 0,045 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,148 | US$ 0,106 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 4,4 | | |
| Duração (s) | 78 (60–97) | 60 (51–67) | -23% | -30 a -5 |
| Chamadas ao MCP | 0,0 | 7,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,2 | 0,6 | | |
| Comandos negados pela permissão | 3,0 | 2,2 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, docs 2×.

## remover-dependencia

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 3/5 | | |
| Nota de qualidade | 1,00 | 0,92 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 27,0 (26,0–29,0) | 21,4 (19,0–25,0) | -21% | -7,6 a -3,4 |
| Turnos | 28,0 (27,0–30,0) | 22,4 (20,0–26,0) | -20% | -7,6 a -3,4 |
| Tokens (entrada, cache e saída) | 313 mil (293 mil–343 mil) | 399 mil (277 mil–469 mil) | +27% | 17 mil a 144 mil |
| Custo | US$ 0,21 (US$ 0,19–US$ 0,24) | US$ 0,21 (US$ 0,18–US$ 0,22) | -3% | US$ -0,03 a US$ 0,01 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,70 (US$ 0,66–US$ 0,75) | US$ 0,85 (US$ 0,61–US$ 0,99) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,093 | US$ 0,106 | | |
| … releitura do contexto (leitura de cache) | US$ 0,028 | US$ 0,037 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,091 | US$ 0,063 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 3,6 | | |
| Duração (s) | 51 (45–57) | 41 (37–48) | -18% | -14 a -4 |
| Chamadas ao MCP | 0,0 | 6,8 | | |
| Erros de ferramenta (sem contar as negadas) | 0,2 | 0,2 | | |
| Comandos negados pela permissão | 2,4 | 1,2 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, docs 2×.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 10/15 | 9/15 | | |
| Nota de qualidade | 0,85 | 0,91 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/15 | 0/15 | | |
| Passos (chamadas de ferramenta) | 28,3 (23,0–36,0) | 24,0 (17,0–33,0) | -15% | -7,1 a -1,5 |
| Turnos | 29,3 (24,0–37,0) | 25,6 (18,0–36,0) | -13% | -6,8 a -0,7 |
| Tokens (entrada, cache e saída) | 431 mil (293 mil–743 mil) | 505 mil (277 mil–906 mil) | +17% | -27 mil a 173 mil (inclui 0) |
| Custo | US$ 0,29 (US$ 0,19–US$ 0,39) | US$ 0,29 (US$ 0,18–US$ 0,43) | -2% | US$ -0,06 a US$ 0,04 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,96 (US$ 0,66–US$ 1,61) | US$ 1,09 (US$ 0,61–US$ 1,96) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,127 | US$ 0,135 | | |
| … releitura do contexto (leitura de cache) | US$ 0,039 | US$ 0,046 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,127 | US$ 0,104 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 3,7 | | |
| Duração (s) | 71 (45–97) | 61 (37–100) | -14% | -22 a 3 (inclui 0) |
| Chamadas ao MCP | 0,0 | 6,7 | | |
| Erros de ferramenta (sem contar as negadas) | 0,1 | 0,9 | | |
| Comandos negados pela permissão | 3,3 | 2,1 | | |

Critérios reprovados: sem o VVPost, aceite 2×, valido 3×, api 3×, docs 3×; com o VVPost, aceite 2×, docs 5×.
