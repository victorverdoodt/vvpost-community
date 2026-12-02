# Resultados de 2026-12-02-setup-enxuto-3

Claude Code 2.1.334, modelo `claude-sonnet-5-5`, 24 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`. As rodadas baseline de `2026-12-02-setup` vêm de outra pasta.

## setup-openapi

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/6 | 6/6 | | |
| Nota de qualidade | 0,94 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 1/6 | 0/6 | | |
| Passos (chamadas de ferramenta) | 23,5 (18,0–30,0) | 39,0 (27,0–58,0) | +66% | 6,8 a 24,8 |
| Turnos | 24,5 (19,0–31,0) | 40,0 (28,0–59,0) | +63% | 6,8 a 24,8 |
| Tokens (entrada, cache e saída) | 643 mil (442 mil–952 mil) | 1.654 mil (1.122 mil–2.310 mil) | +157% | 622 mil a 1.416 mil |
| Custo | US$ 0,35 (US$ 0,27–US$ 0,48) | US$ 0,64 (US$ 0,50–US$ 0,84) | +86% | US$ 0,18 a US$ 0,41 |
| Duração (s) | 99 (78–138) | 129 (97–180) | +30% | -0 a 60 (inclui 0) |
| Chamadas ao MCP | 0,0 | 25,5 | | |
| Erros de ferramenta (sem contar as negadas) | 1,0 | 0,7 | | |
| Comandos negados pela permissão | 8,2 | 2,0 | | |

Critérios reprovados: sem o VVPost, valido 1×, api 1×; com o VVPost, nenhum.

Observações: sem o VVPost, passaNaHomolog 6/6, quebrasPegas 5,0, de 5,0, semAuthPega 4/6, linhasAcrescentadas 833,5, linhasMarkdown 124,5, arquivos 7,8; com o VVPost, passaNaHomolog 6/6, quebrasPegas 5,0, de 5,0, semAuthPega 6/6, linhasAcrescentadas 1.594,8, linhasMarkdown 121,2, arquivos 14,3.

## setup-postman

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/6 | 6/6 | | |
| Nota de qualidade | 0,94 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 1/6 | 0/6 | | |
| Passos (chamadas de ferramenta) | 24,7 (20,0–29,0) | 38,0 (33,0–45,0) | +54% | 8,8 a 18,2 |
| Turnos | 25,7 (21,0–30,0) | 39,0 (34,0–46,0) | +52% | 8,8 a 18,2 |
| Tokens (entrada, cache e saída) | 642 mil (462 mil–788 mil) | 1.670 mil (1.404 mil–2.038 mil) | +160% | 817 mil a 1.254 mil |
| Custo | US$ 0,42 (US$ 0,35–US$ 0,49) | US$ 0,68 (US$ 0,62–US$ 0,74) | +62% | US$ 0,21 a US$ 0,31 |
| Duração (s) | 119 (98–142) | 137 (124–154) | +14% | 2 a 32 |
| Chamadas ao MCP | 0,0 | 25,2 | | |
| Erros de ferramenta (sem contar as negadas) | 0,7 | 1,3 | | |
| Comandos negados pela permissão | 7,2 | 2,3 | | |

Critérios reprovados: sem o VVPost, valido 1×, api 1×; com o VVPost, nenhum.

Observações: sem o VVPost, passaNaHomolog 6/6, quebrasPegas 5,0, de 5,0, semAuthPega 6/6, linhasAcrescentadas 822,7, linhasMarkdown 125,2, arquivos 7,8; com o VVPost, passaNaHomolog 6/6, quebrasPegas 5,0, de 5,0, semAuthPega 6/6, linhasAcrescentadas 1.619,8, linhasMarkdown 97,0, arquivos 13,3.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 10/12 | 12/12 | | |
| Nota de qualidade | 0,94 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 2/12 | 0/12 | | |
| Passos (chamadas de ferramenta) | 24,1 (18,0–30,0) | 38,5 (27,0–58,0) | +60% | 9,6 a 20,0 |
| Turnos | 25,1 (19,0–31,0) | 39,5 (28,0–59,0) | +57% | 9,6 a 20,0 |
| Tokens (entrada, cache e saída) | 642 mil (442 mil–952 mil) | 1.662 mil (1.122 mil–2.310 mil) | +159% | 793 mil a 1.263 mil |
| Custo | US$ 0,38 (US$ 0,27–US$ 0,49) | US$ 0,66 (US$ 0,50–US$ 0,84) | +73% | US$ 0,21 a US$ 0,35 |
| Duração (s) | 109 (78–142) | 133 (97–180) | +22% | 6 a 42 |
| Chamadas ao MCP | 0,0 | 25,3 | | |
| Erros de ferramenta (sem contar as negadas) | 0,8 | 1,0 | | |
| Comandos negados pela permissão | 7,7 | 2,2 | | |

Critérios reprovados: sem o VVPost, valido 2×, api 2×; com o VVPost, nenhum.
