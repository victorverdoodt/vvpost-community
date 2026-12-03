# Resultados de 2026-12-02-setup-ambiente

Claude Code 2.1.334, modelo `claude-sonnet-5-5`, 24 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`. As rodadas baseline de `2026-12-02-setup` vêm de outra pasta.

## setup-postman

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/6 | 6/6 | | |
| Nota de qualidade | 0,94 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 1/6 | 0/6 | | |
| Passos (chamadas de ferramenta) | 24,7 (20,0–29,0) | 37,0 (31,0–43,0) | +50% | 7,5 a 17,2 |
| Turnos | 25,7 (21,0–30,0) | 38,0 (32,0–44,0) | +48% | 7,5 a 17,2 |
| Tokens (entrada, cache e saída) | 642 mil (462 mil–788 mil) | 1.898 mil (1.386 mil–2.512 mil) | +196% | 886 mil a 1.631 mil |
| Custo | US$ 0,42 (US$ 0,35–US$ 0,49) | US$ 0,85 (US$ 0,65–US$ 1,09) | +103% | US$ 0,29 a US$ 0,57 |
| Duração (s) | 119 (98–142) | 164 (120–214) | +38% | 14 a 78 |
| Chamadas ao MCP | 0,0 | 27,8 | | |
| Erros de ferramenta (sem contar as negadas) | 0,7 | 1,7 | | |
| Comandos negados pela permissão | 7,2 | 1,7 | | |

Critérios reprovados: sem o VVPost, valido 1×, api 1×; com o VVPost, nenhum.

Observações: sem o VVPost, passaNaHomolog 6/6, quebrasPegas 5,0, de 5,0, semAuthPega 6/6, linhasAcrescentadas 822,7, linhasMarkdown 125,2, arquivos 7,8; com o VVPost, passaNaHomolog 6/6, quebrasPegas 4,8, de 5,0, semAuthPega 6/6, linhasAcrescentadas 1.629,0, linhasMarkdown 108,5, arquivos 19,7.

## setup-openapi

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/6 | 5/6 | | |
| Nota de qualidade | 0,94 | 0,97 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 1/6 | 0/6 | | |
| Passos (chamadas de ferramenta) | 23,5 (18,0–30,0) | 41,8 (29,0–70,0) | +78% | 7,7 a 32,0 |
| Turnos | 24,5 (19,0–31,0) | 42,8 (30,0–71,0) | +75% | 7,7 a 32,0 |
| Tokens (entrada, cache e saída) | 643 mil (442 mil–952 mil) | 2.317 mil (1.171 mil–4.661 mil) | +260% | 841 mil a 2.783 mil |
| Custo | US$ 0,35 (US$ 0,27–US$ 0,48) | US$ 0,84 (US$ 0,58–US$ 1,27) | +144% | US$ 0,32 a US$ 0,71 |
| Duração (s) | 99 (78–138) | 163 (105–264) | +65% | 23 a 114 |
| Chamadas ao MCP | 0,0 | 29,5 | | |
| Erros de ferramenta (sem contar as negadas) | 1,0 | 2,0 | | |
| Comandos negados pela permissão | 8,2 | 1,8 | | |

Critérios reprovados: sem o VVPost, valido 1×, api 1×; com o VVPost, api 1×.

Observações: sem o VVPost, passaNaHomolog 6/6, quebrasPegas 5,0, de 5,0, semAuthPega 4/6, linhasAcrescentadas 833,5, linhasMarkdown 124,5, arquivos 7,8; com o VVPost, passaNaHomolog 6/6, quebrasPegas 4,7, de 5,0, semAuthPega 6/6, linhasAcrescentadas 1.522,7, linhasMarkdown 105,3, arquivos 15,5.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 10/12 | 11/12 | | |
| Nota de qualidade | 0,94 | 0,99 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 2/12 | 0/12 | | |
| Passos (chamadas de ferramenta) | 24,1 (18,0–30,0) | 39,4 (29,0–70,0) | +64% | 9,5 a 23,1 |
| Turnos | 25,1 (19,0–31,0) | 40,4 (30,0–71,0) | +61% | 9,5 a 23,1 |
| Tokens (entrada, cache e saída) | 642 mil (442 mil–952 mil) | 2.107 mil (1.171 mil–4.661 mil) | +228% | 997 mil a 2.076 mil |
| Custo | US$ 0,38 (US$ 0,27–US$ 0,49) | US$ 0,85 (US$ 0,58–US$ 1,27) | +122% | US$ 0,35 a US$ 0,59 |
| Duração (s) | 109 (78–142) | 163 (105–264) | +50% | 28 a 84 |
| Chamadas ao MCP | 0,0 | 28,7 | | |
| Erros de ferramenta (sem contar as negadas) | 0,8 | 1,8 | | |
| Comandos negados pela permissão | 7,7 | 1,8 | | |

Critérios reprovados: sem o VVPost, valido 2×, api 2×; com o VVPost, api 1×.
