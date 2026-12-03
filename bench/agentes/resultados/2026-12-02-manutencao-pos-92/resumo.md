# Resultados de 2026-12-02-manutencao-pos-92

Claude Code 2.1.334, modelo `claude-sonnet-5-5`, 24 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`. As rodadas baseline de `2026-12-02-manutencao` vêm de outra pasta.

## deprecar-endpoint

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 6/6 | 5/6 | | |
| Nota de qualidade | 1,00 | 0,97 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/6 | 0/6 | | |
| Passos (chamadas de ferramenta) | 15,3 (12,0–19,0) | 15,3 (14,0–17,0) | 0% | -2,5 a 2,3 (inclui 0) |
| Turnos | 16,3 (13,0–20,0) | 16,3 (15,0–18,0) | 0% | -2,5 a 2,3 (inclui 0) |
| Tokens (entrada, cache e saída) | 180 mil (138 mil–252 mil) | 284 mil (225 mil–376 mil) | +58% | 50 mil a 157 mil |
| Custo | US$ 0,15 (US$ 0,12–US$ 0,18) | US$ 0,19 (US$ 0,17–US$ 0,21) | +28% | US$ 0,02 a US$ 0,06 |
| Duração (s) | 37 (31–46) | 33 (31–35) | -12% | -10 a 0 (inclui 0) |
| Chamadas ao MCP | 0,0 | 4,3 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,2 | | |
| Comandos negados pela permissão | 1,7 | 1,2 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, api 1×.

Observações: sem o VVPost, deprecatedNoOpenapi 6/6; com o VVPost, deprecatedNoOpenapi 6/6.

## renomear-servico

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 6/6 | 3/6 | | |
| Nota de qualidade | 1,00 | 0,83 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/6 | 0/6 | | |
| Passos (chamadas de ferramenta) | 9,2 (7,0–13,0) | 21,2 (11,0–34,0) | +131% | 5,8 a 18,7 |
| Turnos | 10,2 (8,0–14,0) | 22,2 (12,0–35,0) | +118% | 5,8 a 18,7 |
| Tokens (entrada, cache e saída) | 179 mil (144 mil–235 mil) | 553 mil (325 mil–830 mil) | +208% | 236 mil a 520 mil |
| Custo | US$ 0,08 (US$ 0,07–US$ 0,10) | US$ 0,25 (US$ 0,19–US$ 0,34) | +204% | US$ 0,13 a US$ 0,22 |
| Duração (s) | 21 (18–26) | 49 (33–74) | +130% | 16 a 41 |
| Chamadas ao MCP | 0,0 | 6,7 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 1,2 | | |
| Comandos negados pela permissão | 2,5 | 2,8 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, docs 3×, testes 1×, aceite 1×.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 12/12 | 8/12 | | |
| Nota de qualidade | 1,00 | 0,90 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/12 | 0/12 | | |
| Passos (chamadas de ferramenta) | 12,3 (7,0–19,0) | 18,3 (11,0–34,0) | +49% | 1,9 a 10,6 |
| Turnos | 13,3 (8,0–20,0) | 19,3 (12,0–35,0) | +45% | 1,9 a 10,6 |
| Tokens (entrada, cache e saída) | 180 mil (138 mil–252 mil) | 419 mil (225 mil–830 mil) | +133% | 138 mil a 356 mil |
| Custo | US$ 0,11 (US$ 0,07–US$ 0,18) | US$ 0,22 (US$ 0,17–US$ 0,34) | +91% | US$ 0,07 a US$ 0,14 |
| Duração (s) | 29 (18–46) | 41 (31–74) | +40% | 2 a 22 |
| Chamadas ao MCP | 0,0 | 5,5 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,7 | | |
| Comandos negados pela permissão | 2,1 | 2,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, api 1×, docs 3×, testes 1×, aceite 1×.
