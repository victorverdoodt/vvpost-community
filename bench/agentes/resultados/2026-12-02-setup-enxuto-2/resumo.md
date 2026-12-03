# Resultados de 2026-12-02-setup-enxuto-2

Claude Code 2.1.334, modelo `claude-sonnet-5-5`, 24 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`. As rodadas baseline de `2026-12-02-setup` vêm de outra pasta.

## setup-openapi

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/6 | 6/6 | | |
| Nota de qualidade | 0,94 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 1/6 | 0/6 | | |
| Passos (chamadas de ferramenta) | 23,5 (18,0–30,0) | 45,7 (27,0–77,0) | +94% | 11,3 a 36,2 |
| Turnos | 24,5 (19,0–31,0) | 46,7 (28,0–78,0) | +90% | 11,3 a 36,2 |
| Tokens (entrada, cache e saída) | 643 mil (442 mil–952 mil) | 1.825 mil (1.133 mil–2.892 mil) | +184% | 767 mil a 1.677 mil |
| Custo | US$ 0,35 (US$ 0,27–US$ 0,48) | US$ 0,62 (US$ 0,48–US$ 0,77) | +79% | US$ 0,18 a US$ 0,37 |
| Duração (s) | 99 (78–138) | 115 (86–132) | +17% | -5 a 36 (inclui 0) |
| Chamadas ao MCP | 0,0 | 30,8 | | |
| Erros de ferramenta (sem contar as negadas) | 1,0 | 3,3 | | |
| Comandos negados pela permissão | 8,2 | 3,5 | | |

Critérios reprovados: sem o VVPost, valido 1×, api 1×; com o VVPost, nenhum.

Observações: sem o VVPost, passaNaHomolog 6/6, quebrasPegas 5,0, de 5,0, semAuthPega 4/6, linhasAcrescentadas 833,5, linhasMarkdown 124,5, arquivos 7,8; com o VVPost, passaNaHomolog 6/6, quebrasPegas 5,0, de 5,0, semAuthPega 6/6, linhasAcrescentadas 1.573,5, linhasMarkdown 96,5, arquivos 13,8.

## setup-postman

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/6 | 4/6 | | |
| Nota de qualidade | 0,94 | 0,94 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 1/6 | 0/6 | | |
| Passos (chamadas de ferramenta) | 24,7 (20,0–29,0) | 38,5 (28,0–50,0) | +56% | 7,5 a 20,5 |
| Turnos | 25,7 (21,0–30,0) | 39,5 (29,0–51,0) | +54% | 7,5 a 20,5 |
| Tokens (entrada, cache e saída) | 642 mil (462 mil–788 mil) | 1.991 mil (1.202 mil–2.854 mil) | +210% | 905 mil a 1.797 mil |
| Custo | US$ 0,42 (US$ 0,35–US$ 0,49) | US$ 0,78 (US$ 0,57–US$ 0,88) | +85% | US$ 0,25 a US$ 0,46 |
| Duração (s) | 119 (98–142) | 156 (116–181) | +31% | 14 a 59 |
| Chamadas ao MCP | 0,0 | 26,2 | | |
| Erros de ferramenta (sem contar as negadas) | 0,7 | 1,7 | | |
| Comandos negados pela permissão | 7,2 | 1,8 | | |

Critérios reprovados: sem o VVPost, valido 1×, api 1×; com o VVPost, api 2×.

Observações: sem o VVPost, passaNaHomolog 6/6, quebrasPegas 5,0, de 5,0, semAuthPega 6/6, linhasAcrescentadas 822,7, linhasMarkdown 125,2, arquivos 7,8; com o VVPost, passaNaHomolog 6/6, quebrasPegas 5,0, de 5,0, semAuthPega 6/6, linhasAcrescentadas 1.684,2, linhasMarkdown 106,2, arquivos 14,3.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 10/12 | 10/12 | | |
| Nota de qualidade | 0,94 | 0,97 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 2/12 | 0/12 | | |
| Passos (chamadas de ferramenta) | 24,1 (18,0–30,0) | 42,1 (27,0–77,0) | +75% | 11,6 a 26,6 |
| Turnos | 25,1 (19,0–31,0) | 43,1 (28,0–78,0) | +72% | 11,6 a 26,6 |
| Tokens (entrada, cache e saída) | 642 mil (442 mil–952 mil) | 1.908 mil (1.133 mil–2.892 mil) | +197% | 956 mil a 1.615 mil |
| Custo | US$ 0,38 (US$ 0,27–US$ 0,49) | US$ 0,70 (US$ 0,48–US$ 0,88) | +82% | US$ 0,23 a US$ 0,41 |
| Duração (s) | 109 (78–142) | 136 (86–181) | +24% | 7 a 48 |
| Chamadas ao MCP | 0,0 | 28,5 | | |
| Erros de ferramenta (sem contar as negadas) | 0,8 | 2,5 | | |
| Comandos negados pela permissão | 7,7 | 2,7 | | |

Critérios reprovados: sem o VVPost, valido 2×, api 2×; com o VVPost, api 2×.
