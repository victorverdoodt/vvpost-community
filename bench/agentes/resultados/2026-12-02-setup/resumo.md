# Resultados de 2026-12-02-setup

Claude Code 2.1.334, modelo `claude-sonnet-5-5`, 24 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## setup-postman

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/6 | 0/6 | | |
| Nota de qualidade | 0,94 | 0,83 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 1/6 | 0/6 | | |
| Passos (chamadas de ferramenta) | 24,7 (20,0–29,0) | 29,7 (24,0–33,0) | +20% | 1,3 a 8,7 |
| Turnos | 25,7 (21,0–30,0) | 30,7 (25,0–34,0) | +19% | 1,3 a 8,7 |
| Tokens (entrada, cache e saída) | 642 mil (462 mil–788 mil) | 1.221 mil (1.081 mil–1.503 mil) | +90% | 453 mil a 729 mil |
| Custo | US$ 0,42 (US$ 0,35–US$ 0,49) | US$ 0,60 (US$ 0,57–US$ 0,64) | +42% | US$ 0,13 a US$ 0,22 |
| Duração (s) | 119 (98–142) | 134 (128–142) | +12% | 2 a 28 |
| Chamadas ao MCP | 0,0 | 21,8 | | |
| Erros de ferramenta (sem contar as negadas) | 0,7 | 3,0 | | |
| Comandos negados pela permissão | 7,2 | 1,0 | | |

Critérios reprovados: sem o VVPost, valido 1×, api 1×; com o VVPost, contrato 6×.

Observações: sem o VVPost, passaNaHomolog 6/6, quebrasPegas 5,0, de 5,0, semAuthPega 6/6, linhasAcrescentadas 822,7, linhasMarkdown 125,2, arquivos 7,8; com o VVPost, passaNaHomolog 0/6, quebrasPegas 0,0, de 5,0, semAuthPega 0/6, linhasAcrescentadas 1.761,5, linhasMarkdown 106,7, arquivos 15,2.

## setup-openapi

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/6 | 2/6 | | |
| Nota de qualidade | 0,94 | 0,86 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 1/6 | 0/6 | | |
| Passos (chamadas de ferramenta) | 23,5 (18,0–30,0) | 29,2 (21,0–38,0) | +24% | 0,0 a 11,2 (inclui 0) |
| Turnos | 24,5 (19,0–31,0) | 30,2 (22,0–39,0) | +23% | 0,0 a 11,2 (inclui 0) |
| Tokens (entrada, cache e saída) | 643 mil (442 mil–952 mil) | 1.352 mil (828 mil–2.208 mil) | +110% | 334 mil a 1.124 mil |
| Custo | US$ 0,35 (US$ 0,27–US$ 0,48) | US$ 0,63 (US$ 0,50–US$ 0,82) | +82% | US$ 0,18 a US$ 0,38 |
| Duração (s) | 99 (78–138) | 138 (109–170) | +40% | 16 a 62 |
| Chamadas ao MCP | 0,0 | 20,5 | | |
| Erros de ferramenta (sem contar as negadas) | 1,0 | 3,5 | | |
| Comandos negados pela permissão | 8,2 | 1,0 | | |

Critérios reprovados: sem o VVPost, valido 1×, api 1×; com o VVPost, aceite 1×, contrato 4×.

Observações: sem o VVPost, passaNaHomolog 6/6, quebrasPegas 5,0, de 5,0, semAuthPega 4/6, linhasAcrescentadas 833,5, linhasMarkdown 124,5, arquivos 7,8; com o VVPost, passaNaHomolog 2/6, quebrasPegas 1,5, de 5,0, semAuthPega 2/6, linhasAcrescentadas 1.364,0, linhasMarkdown 108,5, arquivos 16,8.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 10/12 | 2/12 | | |
| Nota de qualidade | 0,94 | 0,85 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 2/12 | 0/12 | | |
| Passos (chamadas de ferramenta) | 24,1 (18,0–30,0) | 29,4 (21,0–38,0) | +22% | 2,0 a 9,0 |
| Turnos | 25,1 (19,0–31,0) | 30,4 (22,0–39,0) | +21% | 2,0 a 9,0 |
| Tokens (entrada, cache e saída) | 642 mil (442 mil–952 mil) | 1.287 mil (828 mil–2.208 mil) | +100% | 446 mil a 885 mil |
| Custo | US$ 0,38 (US$ 0,27–US$ 0,49) | US$ 0,61 (US$ 0,50–US$ 0,82) | +60% | US$ 0,17 a US$ 0,29 |
| Duração (s) | 109 (78–142) | 136 (109–170) | +25% | 12 a 43 |
| Chamadas ao MCP | 0,0 | 21,2 | | |
| Erros de ferramenta (sem contar as negadas) | 0,8 | 3,3 | | |
| Comandos negados pela permissão | 7,7 | 1,0 | | |

Critérios reprovados: sem o VVPost, valido 2×, api 2×; com o VVPost, contrato 10×, aceite 1×.
