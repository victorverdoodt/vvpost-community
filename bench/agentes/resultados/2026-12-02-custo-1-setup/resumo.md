# Resultados de 2026-12-02-custo-1-setup

Claude Code 2.1.334, modelo `claude-sonnet-5-5`, 24 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`. As rodadas baseline de `2026-12-02-setup` vêm de outra pasta.

## setup-openapi

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/6 | 6/6 | | |
| Nota de qualidade | 0,94 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 1/6 | 0/6 | | |
| Passos (chamadas de ferramenta) | 23,5 (18,0–30,0) | 19,7 (15,0–23,0) | -16% | -8,0 a 0,2 (inclui 0) |
| Turnos | 24,5 (19,0–31,0) | 21,7 (17,0–25,0) | -12% | -7,0 a 1,2 (inclui 0) |
| Tokens (entrada, cache e saída) | 643 mil (442 mil–952 mil) | 569 mil (422 mil–683 mil) | -12% | -242 mil a 78 mil (inclui 0) |
| Custo | US$ 0,35 (US$ 0,27–US$ 0,48) | US$ 0,26 (US$ 0,25–US$ 0,30) | -24% | US$ -0,14 a US$ -0,03 |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,132 | US$ 0,134 | | |
| … releitura do contexto (leitura de cache) | US$ 0,059 | US$ 0,053 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,154 | US$ 0,076 | | |
| Caracteres de definições carregadas (ToolSearch) | 0 | 125 | | |
| Duração (s) | 99 (78–138) | 54 (48–63) | -45% | -62 a -28 |
| Chamadas ao MCP | 0,0 | 11,2 | | |
| Erros de ferramenta (sem contar as negadas) | 1,0 | 1,8 | | |
| Comandos negados pela permissão | 8,2 | 0,7 | | |

Critérios reprovados: sem o VVPost, valido 1×, api 1×; com o VVPost, nenhum.

Observações: sem o VVPost, passaNaHomolog 6/6, quebrasPegas 5,0, de 5,0, semAuthPega 4/6, linhasAcrescentadas 833,5, linhasMarkdown 124,5, arquivos 7,8; com o VVPost, passaNaHomolog 6/6, quebrasPegas 4,3, de 5,0, semAuthPega 6/6, linhasAcrescentadas 1.403,0, linhasMarkdown 48,7, arquivos 14,0.

## setup-postman

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/6 | 6/6 | | |
| Nota de qualidade | 0,94 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 1/6 | 0/6 | | |
| Passos (chamadas de ferramenta) | 24,7 (20,0–29,0) | 20,2 (17,0–24,0) | -18% | -7,8 a -0,8 |
| Turnos | 25,7 (21,0–30,0) | 22,2 (19,0–26,0) | -14% | -6,8 a 0,2 (inclui 0) |
| Tokens (entrada, cache e saída) | 642 mil (462 mil–788 mil) | 625 mil (470 mil–751 mil) | -3% | -127 mil a 104 mil (inclui 0) |
| Custo | US$ 0,42 (US$ 0,35–US$ 0,49) | US$ 0,35 (US$ 0,31–US$ 0,39) | -17% | US$ -0,12 a US$ -0,02 |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,162 | US$ 0,168 | | |
| … releitura do contexto (leitura de cache) | US$ 0,058 | US$ 0,057 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,200 | US$ 0,122 | | |
| Caracteres de definições carregadas (ToolSearch) | 0 | 239 | | |
| Duração (s) | 119 (98–142) | 76 (61–93) | -36% | -58 a -28 |
| Chamadas ao MCP | 0,0 | 13,7 | | |
| Erros de ferramenta (sem contar as negadas) | 0,7 | 0,5 | | |
| Comandos negados pela permissão | 7,2 | 0,3 | | |

Critérios reprovados: sem o VVPost, valido 1×, api 1×; com o VVPost, nenhum.

Observações: sem o VVPost, passaNaHomolog 6/6, quebrasPegas 5,0, de 5,0, semAuthPega 6/6, linhasAcrescentadas 822,7, linhasMarkdown 125,2, arquivos 7,8; com o VVPost, passaNaHomolog 6/6, quebrasPegas 4,3, de 5,0, semAuthPega 6/6, linhasAcrescentadas 1.235,5, linhasMarkdown 67,3, arquivos 11,0.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 10/12 | 12/12 | | |
| Nota de qualidade | 0,94 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 2/12 | 0/12 | | |
| Passos (chamadas de ferramenta) | 24,1 (18,0–30,0) | 19,9 (15,0–24,0) | -17% | -6,8 a -1,3 |
| Turnos | 25,1 (19,0–31,0) | 21,9 (17,0–26,0) | -13% | -5,8 a -0,3 |
| Tokens (entrada, cache e saída) | 642 mil (442 mil–952 mil) | 597 mil (422 mil–751 mil) | -7% | -147 mil a 59 mil (inclui 0) |
| Custo | US$ 0,38 (US$ 0,27–US$ 0,49) | US$ 0,30 (US$ 0,25–US$ 0,39) | -20% | US$ -0,13 a US$ -0,03 |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,147 | US$ 0,151 | | |
| … releitura do contexto (leitura de cache) | US$ 0,059 | US$ 0,055 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,177 | US$ 0,099 | | |
| Caracteres de definições carregadas (ToolSearch) | 0 | 182 | | |
| Duração (s) | 109 (78–142) | 65 (48–93) | -40% | -58 a -29 |
| Chamadas ao MCP | 0,0 | 12,4 | | |
| Erros de ferramenta (sem contar as negadas) | 0,8 | 1,2 | | |
| Comandos negados pela permissão | 7,7 | 0,5 | | |

Critérios reprovados: sem o VVPost, valido 2×, api 2×; com o VVPost, nenhum.
