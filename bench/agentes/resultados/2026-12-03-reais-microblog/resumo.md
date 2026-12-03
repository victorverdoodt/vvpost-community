# Resultados de 2026-12-03-reais-microblog

Claude Code 2.1.335, modelo `claude-sonnet-5-5`, 30 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## mb-consultar

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 7,8 (5,0–10,0) | 8,8 (7,0–10,0) | +13% | -1,0 a 3,0 (inclui 0) |
| Turnos | 8,8 (6,0–11,0) | 9,8 (8,0–11,0) | +11% | -1,0 a 3,0 (inclui 0) |
| Tokens (entrada, cache e saída) | 145 mil (111 mil–176 mil) | 200 mil (172 mil–243 mil) | +38% | 23 mil a 87 mil |
| Custo | US$ 0,07 (US$ 0,05–US$ 0,08) | US$ 0,12 (US$ 0,10–US$ 0,13) | +79% | US$ 0,04 a US$ 0,07 |
| Custo sem cache (todo contexto como entrada) | US$ 0,31 (US$ 0,24–US$ 0,37) | US$ 0,42 (US$ 0,36–US$ 0,51) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,033 | US$ 0,080 | | |
| … releitura do contexto (leitura de cache) | US$ 0,013 | US$ 0,018 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,022 | US$ 0,025 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,0 | | |
| Duração (s) | 20 (15–27) | 23 (21–25) | +12% | -2 a 6 (inclui 0) |
| Chamadas ao MCP | 0,0 | 5,8 | | |
| Erros de ferramenta (sem contar as negadas) | 0,8 | 0,0 | | |
| Comandos negados pela permissão | 3,0 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## mb-renomear

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 5,6 (3,0–11,0) | 10,8 (9,0–13,0) | +93% | 2,0 a 7,8 |
| Turnos | 6,6 (4,0–12,0) | 11,8 (10,0–14,0) | +79% | 2,0 a 7,8 |
| Tokens (entrada, cache e saída) | 118 mil (73 mil–218 mil) | 200 mil (168 mil–280 mil) | +70% | 23 mil a 138 mil |
| Custo | US$ 0,05 (US$ 0,04–US$ 0,08) | US$ 0,10 (US$ 0,09–US$ 0,12) | +92% | US$ 0,03 a US$ 0,06 |
| Custo sem cache (todo contexto como entrada) | US$ 0,25 (US$ 0,15–US$ 0,45) | US$ 0,42 (US$ 0,35–US$ 0,58) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,029 | US$ 0,063 | | |
| … releitura do contexto (leitura de cache) | US$ 0,011 | US$ 0,018 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,012 | US$ 0,019 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 3,0 | | |
| Duração (s) | 26 (18–41) | 35 (26–44) | +36% | -1 a 18 (inclui 0) |
| Chamadas ao MCP | 0,0 | 3,2 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,4 | | |
| Comandos negados pela permissão | 0,2 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## mb-filtro

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 3/5 | | |
| Nota de qualidade | 1,00 | 0,90 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 9,6 (5,0–16,0) | 24,0 (17,0–37,0) | +150% | 7,6 a 22,0 |
| Turnos | 10,6 (6,0–17,0) | 25,0 (18,0–38,0) | +136% | 7,6 a 22,0 |
| Tokens (entrada, cache e saída) | 167 mil (125 mil–285 mil) | 567 mil (400 mil–913 mil) | +239% | 246 mil a 586 mil |
| Custo | US$ 0,11 (US$ 0,08–US$ 0,14) | US$ 0,25 (US$ 0,17–US$ 0,40) | +135% | US$ 0,08 a US$ 0,22 |
| Custo sem cache (todo contexto como entrada) | US$ 0,36 (US$ 0,27–US$ 0,61) | US$ 1,20 (US$ 0,84–US$ 1,94) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,053 | US$ 0,121 | | |
| … releitura do contexto (leitura de cache) | US$ 0,015 | US$ 0,053 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,038 | US$ 0,077 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,8 | | |
| Duração (s) | 38 (30–49) | 77 (56–122) | +101% | 21 a 62 |
| Chamadas ao MCP | 0,0 | 7,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,2 | 1,8 | | |
| Comandos negados pela permissão | 0,6 | 0,8 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, descricao 2×.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 15/15 | 13/15 | | |
| Nota de qualidade | 1,00 | 0,97 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/15 | 0/15 | | |
| Passos (chamadas de ferramenta) | 7,7 (3,0–16,0) | 14,5 (7,0–37,0) | +90% | 2,7 a 11,5 |
| Turnos | 8,7 (4,0–17,0) | 15,5 (8,0–38,0) | +79% | 2,7 a 11,5 |
| Tokens (entrada, cache e saída) | 143 mil (73 mil–285 mil) | 322 mil (168 mil–913 mil) | +125% | 79 mil a 295 mil |
| Custo | US$ 0,08 (US$ 0,04–US$ 0,14) | US$ 0,16 (US$ 0,09–US$ 0,40) | +108% | US$ 0,04 a US$ 0,13 |
| Custo sem cache (todo contexto como entrada) | US$ 0,31 (US$ 0,15–US$ 0,61) | US$ 0,68 (US$ 0,35–US$ 1,94) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,038 | US$ 0,088 | | |
| … releitura do contexto (leitura de cache) | US$ 0,013 | US$ 0,030 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,024 | US$ 0,041 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,6 | | |
| Duração (s) | 28 (15–49) | 45 (21–122) | +60% | 3 a 32 |
| Chamadas ao MCP | 0,0 | 5,3 | | |
| Erros de ferramenta (sem contar as negadas) | 0,3 | 0,7 | | |
| Comandos negados pela permissão | 1,3 | 0,3 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, descricao 2×.
