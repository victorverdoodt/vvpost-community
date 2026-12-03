# Resultados de 2026-12-02-setup-enxuto

Claude Code 2.1.334, modelo `claude-sonnet-5-5`, 24 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`. As rodadas baseline de `2026-12-02-setup` vêm de outra pasta.

## setup-postman

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/6 | 5/6 | | |
| Nota de qualidade | 0,94 | 0,94 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 1/6 | 0/6 | | |
| Passos (chamadas de ferramenta) | 24,7 (20,0–29,0) | 36,5 (31,0–44,0) | +48% | 7,5 a 16,3 |
| Turnos | 25,7 (21,0–30,0) | 37,5 (32,0–45,0) | +46% | 7,5 a 16,3 |
| Tokens (entrada, cache e saída) | 642 mil (462 mil–788 mil) | 1.858 mil (1.481 mil–2.593 mil) | +190% | 925 mil a 1.542 mil |
| Custo | US$ 0,42 (US$ 0,35–US$ 0,49) | US$ 0,77 (US$ 0,65–US$ 0,99) | +83% | US$ 0,26 a US$ 0,45 |
| Duração (s) | 119 (98–142) | 155 (128–189) | +29% | 16 a 54 |
| Chamadas ao MCP | 0,0 | 26,5 | | |
| Erros de ferramenta (sem contar as negadas) | 0,7 | 1,5 | | |
| Comandos negados pela permissão | 7,2 | 1,8 | | |

Critérios reprovados: sem o VVPost, valido 1×, api 1×; com o VVPost, contrato 1×, api 1×.

Observações: sem o VVPost, passaNaHomolog 6/6, quebrasPegas 5,0, de 5,0, semAuthPega 6/6, linhasAcrescentadas 822,7, linhasMarkdown 125,2, arquivos 7,8; com o VVPost, passaNaHomolog 5/6, quebrasPegas 4,2, de 5,0, semAuthPega 5/6, linhasAcrescentadas 1.752,5, linhasMarkdown 105,8, arquivos 16,3.

## setup-openapi

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/6 | 6/6 | | |
| Nota de qualidade | 0,94 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 1/6 | 0/6 | | |
| Passos (chamadas de ferramenta) | 23,5 (18,0–30,0) | 33,2 (28,0–41,0) | +41% | 4,5 a 14,7 |
| Turnos | 24,5 (19,0–31,0) | 34,2 (29,0–42,0) | +39% | 4,5 a 14,7 |
| Tokens (entrada, cache e saída) | 643 mil (442 mil–952 mil) | 1.368 mil (1.012 mil–1.998 mil) | +113% | 458 mil a 1.030 mil |
| Custo | US$ 0,35 (US$ 0,27–US$ 0,48) | US$ 0,62 (US$ 0,47–US$ 0,84) | +81% | US$ 0,17 a US$ 0,39 |
| Duração (s) | 99 (78–138) | 131 (98–176) | +33% | 4 a 61 |
| Chamadas ao MCP | 0,0 | 23,0 | | |
| Erros de ferramenta (sem contar as negadas) | 1,0 | 0,5 | | |
| Comandos negados pela permissão | 8,2 | 2,0 | | |

Critérios reprovados: sem o VVPost, valido 1×, api 1×; com o VVPost, nenhum.

Observações: sem o VVPost, passaNaHomolog 6/6, quebrasPegas 5,0, de 5,0, semAuthPega 4/6, linhasAcrescentadas 833,5, linhasMarkdown 124,5, arquivos 7,8; com o VVPost, passaNaHomolog 6/6, quebrasPegas 4,8, de 5,0, semAuthPega 6/6, linhasAcrescentadas 1.433,7, linhasMarkdown 100,5, arquivos 13,5.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 10/12 | 11/12 | | |
| Nota de qualidade | 0,94 | 0,97 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 2/12 | 0/12 | | |
| Passos (chamadas de ferramenta) | 24,1 (18,0–30,0) | 34,8 (28,0–44,0) | +45% | 7,3 a 14,2 |
| Turnos | 25,1 (19,0–31,0) | 35,8 (29,0–45,0) | +43% | 7,3 a 14,2 |
| Tokens (entrada, cache e saída) | 642 mil (442 mil–952 mil) | 1.613 mil (1.012 mil–2.593 mil) | +151% | 728 mil a 1.225 mil |
| Custo | US$ 0,38 (US$ 0,27–US$ 0,49) | US$ 0,70 (US$ 0,47–US$ 0,99) | +82% | US$ 0,23 a US$ 0,40 |
| Duração (s) | 109 (78–142) | 143 (98–189) | +31% | 15 a 54 |
| Chamadas ao MCP | 0,0 | 24,8 | | |
| Erros de ferramenta (sem contar as negadas) | 0,8 | 1,0 | | |
| Comandos negados pela permissão | 7,7 | 1,9 | | |

Critérios reprovados: sem o VVPost, valido 2×, api 2×; com o VVPost, contrato 1×, api 1×.
