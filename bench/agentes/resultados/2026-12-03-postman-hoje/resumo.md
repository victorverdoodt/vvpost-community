# Resultados de 2026-12-03-postman-hoje

Claude Code 2.1.335, modelo `claude-sonnet-5-5`, 9 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## setup-postman

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 4/4 | 1/5 | | |
| Nota de qualidade | 1,00 | 0,87 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 1/4 | 0/5 | | |
| Passos (chamadas de ferramenta) | 28,0 (23,0–31,0) | 24,0 (22,0–28,0) | -14% | -7,4 a -0,1 |
| Turnos | 29,0 (24,0–32,0) | 26,0 (24,0–30,0) | -10% | -6,4 a 0,9 (inclui 0) |
| Tokens (entrada, cache e saída) | 797 mil (542 mil–989 mil) | 722 mil (613 mil–879 mil) | -10% | -275 mil a 139 mil (inclui 0) |
| Custo | US$ 0,43 (US$ 0,40–US$ 0,45) | US$ 0,31 (US$ 0,27–US$ 0,37) | -27% | US$ -0,15 a US$ -0,08 |
| Custo sem cache (todo contexto como entrada) | US$ 1,75 (US$ 1,24–US$ 2,13) | US$ 1,52 (US$ 1,29–US$ 1,85) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,164 | US$ 0,151 | | |
| … releitura do contexto (leitura de cache) | US$ 0,074 | US$ 0,067 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,191 | US$ 0,093 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 5,4 | | |
| Duração (s) | 141 (124–160) | 83 (73–112) | -41% | -76 a -37 |
| Chamadas ao MCP | 0,0 | 15,6 | | |
| Erros de ferramenta (sem contar as negadas) | 1,0 | 0,8 | | |
| Comandos negados pela permissão | 8,5 | 0,8 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, contrato 4×.

Observações: sem o VVPost, passaNaHomolog 4/4, quebrasPegas 5,0, de 5,0, semAuthPega 4/4, linhasAcrescentadas 762,5, linhasMarkdown 122,5, arquivos 7,5; com o VVPost, passaNaHomolog 5/5, quebrasPegas 3,2, de 5,0, semAuthPega 5/5, linhasAcrescentadas 1.106,6, linhasMarkdown 65,6, arquivos 10,6.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 4/4 | 1/5 | | |
| Nota de qualidade | 1,00 | 0,87 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 1/4 | 0/5 | | |
| Passos (chamadas de ferramenta) | 28,0 (23,0–31,0) | 24,0 (22,0–28,0) | -14% | -7,4 a -0,1 |
| Turnos | 29,0 (24,0–32,0) | 26,0 (24,0–30,0) | -10% | -6,4 a 0,9 (inclui 0) |
| Tokens (entrada, cache e saída) | 797 mil (542 mil–989 mil) | 722 mil (613 mil–879 mil) | -10% | -275 mil a 139 mil (inclui 0) |
| Custo | US$ 0,43 (US$ 0,40–US$ 0,45) | US$ 0,31 (US$ 0,27–US$ 0,37) | -27% | US$ -0,15 a US$ -0,08 |
| Custo sem cache (todo contexto como entrada) | US$ 1,75 (US$ 1,24–US$ 2,13) | US$ 1,52 (US$ 1,29–US$ 1,85) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,164 | US$ 0,151 | | |
| … releitura do contexto (leitura de cache) | US$ 0,074 | US$ 0,067 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,191 | US$ 0,093 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 5,4 | | |
| Duração (s) | 141 (124–160) | 83 (73–112) | -41% | -76 a -37 |
| Chamadas ao MCP | 0,0 | 15,6 | | |
| Erros de ferramenta (sem contar as negadas) | 1,0 | 0,8 | | |
| Comandos negados pela permissão | 8,5 | 0,8 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, contrato 4×.
