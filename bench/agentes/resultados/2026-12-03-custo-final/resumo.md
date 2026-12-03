# Resultados de 2026-12-03-custo-final

Claude Code 2.1.334, modelo `claude-sonnet-5-5`, 108 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`. As rodadas baseline de `2026-12-02-setup`; baseline de `2026-12-02-manutencao`; baseline de `2026-10-26-mcp-atual` vêm de outra pasta.

## massa-cep

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 13,0 (9,0–16,0) | 11,6 (10,0–13,0) | -11% | -4,2 a 1,4 (inclui 0) |
| Turnos | 14,0 (10,0–17,0) | 13,6 (12,0–15,0) | -3% | -3,2 a 2,4 (inclui 0) |
| Tokens (entrada, cache e saída) | 304 mil (201 mil–409 mil) | 286 mil (270 mil–313 mil) | -6% | -89 mil a 51 mil (inclui 0) |
| Custo | US$ 0,14 (US$ 0,11–US$ 0,17) | US$ 0,15 (US$ 0,14–US$ 0,16) | +6% | US$ -0,01 a US$ 0,03 (inclui 0) |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,062 | US$ 0,093 | | |
| … releitura do contexto (leitura de cache) | US$ 0,028 | US$ 0,026 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,047 | US$ 0,028 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 3,8 | | |
| Duração (s) | 36 (29–42) | 76 (73–78) | +110% | 35 a 44 |
| Chamadas ao MCP | 0,0 | 5,8 | | |
| Erros de ferramenta (sem contar as negadas) | 0,8 | 0,6 | | |
| Comandos negados pela permissão | 3,0 | 0,8 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

Observações: sem o VVPost, divergenciasAchadas 3,0, outrosCepsCitados 2,2; com o VVPost, divergenciasAchadas 3,0, outrosCepsCitados 0,6.

## massa-cep-gerar

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 1/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 14,4 (10,0–19,0) | 14,0 (13,0–15,0) | -3% | -3,6 a 2,6 (inclui 0) |
| Turnos | 15,4 (11,0–20,0) | 16,0 (15,0–17,0) | +4% | -2,6 a 3,6 (inclui 0) |
| Tokens (entrada, cache e saída) | 349 mil (198 mil–610 mil) | 365 mil (351 mil–393 mil) | +4% | -124 mil a 125 mil (inclui 0) |
| Custo | US$ 0,21 (US$ 0,15–US$ 0,29) | US$ 0,17 (US$ 0,16–US$ 0,18) | -17% | US$ -0,08 a US$ 0,00 (inclui 0) |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,091 | US$ 0,102 | | |
| … releitura do contexto (leitura de cache) | US$ 0,032 | US$ 0,034 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,082 | US$ 0,035 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 7,2 | | |
| Duração (s) | 55 (44–69) | 29 (27–35) | -46% | -34 a -18 |
| Chamadas ao MCP | 0,0 | 8,0 | | |
| Erros de ferramenta (sem contar as negadas) | 1,6 | 0,4 | | |
| Comandos negados pela permissão | 3,8 | 0,4 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

Observações: sem o VVPost, divergenciasAchadas 3,0, outrosCepsCitados 3,6; com o VVPost, divergenciasAchadas 3,0, outrosCepsCitados 5,0.

## setup-openapi

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/6 | 5/5 | | |
| Nota de qualidade | 0,94 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 1/6 | 0/5 | | |
| Passos (chamadas de ferramenta) | 23,5 (18,0–30,0) | 17,2 (14,0–21,0) | -27% | -10,3 a -2,4 |
| Turnos | 24,5 (19,0–31,0) | 19,2 (16,0–23,0) | -22% | -9,3 a -1,4 |
| Tokens (entrada, cache e saída) | 643 mil (442 mil–952 mil) | 535 mil (419 mil–694 mil) | -17% | -279 mil a 55 mil (inclui 0) |
| Custo | US$ 0,35 (US$ 0,27–US$ 0,48) | US$ 0,25 (US$ 0,22–US$ 0,30) | -29% | US$ -0,17 a US$ -0,04 |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,132 | US$ 0,133 | | |
| … releitura do contexto (leitura de cache) | US$ 0,059 | US$ 0,050 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,154 | US$ 0,063 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 3,2 | | |
| Duração (s) | 99 (78–138) | 44 (37–54) | -55% | -74 a -38 |
| Chamadas ao MCP | 0,0 | 8,2 | | |
| Erros de ferramenta (sem contar as negadas) | 1,0 | 1,0 | | |
| Comandos negados pela permissão | 8,2 | 0,6 | | |

Critérios reprovados: sem o VVPost, valido 1×, api 1×; com o VVPost, nenhum.

Observações: sem o VVPost, passaNaHomolog 6/6, quebrasPegas 5,0, de 5,0, semAuthPega 4/6, linhasAcrescentadas 833,5, linhasMarkdown 124,5, arquivos 7,8; com o VVPost, passaNaHomolog 5/5, quebrasPegas 5,0, de 5,0, semAuthPega 5/5, linhasAcrescentadas 1.354,8, linhasMarkdown 54,6, arquivos 14,0.

## setup-postman

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/6 | 5/5 | | |
| Nota de qualidade | 0,94 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 1/6 | 0/5 | | |
| Passos (chamadas de ferramenta) | 24,7 (20,0–29,0) | 23,6 (19,0–27,0) | -4% | -5,0 a 2,9 (inclui 0) |
| Turnos | 25,7 (21,0–30,0) | 25,6 (21,0–29,0) | -0% | -4,0 a 3,9 (inclui 0) |
| Tokens (entrada, cache e saída) | 642 mil (462 mil–788 mil) | 779 mil (630 mil–920 mil) | +21% | 3 mil a 274 mil |
| Custo | US$ 0,42 (US$ 0,35–US$ 0,49) | US$ 0,39 (US$ 0,33–US$ 0,44) | -8% | US$ -0,09 a US$ 0,02 (inclui 0) |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,162 | US$ 0,183 | | |
| … releitura do contexto (leitura de cache) | US$ 0,058 | US$ 0,072 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,200 | US$ 0,131 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 5,0 | | |
| Duração (s) | 119 (98–142) | 84 (73–103) | -30% | -51 a -20 |
| Chamadas ao MCP | 0,0 | 14,8 | | |
| Erros de ferramenta (sem contar as negadas) | 0,7 | 1,2 | | |
| Comandos negados pela permissão | 7,2 | 1,0 | | |

Critérios reprovados: sem o VVPost, valido 1×, api 1×; com o VVPost, nenhum.

Observações: sem o VVPost, passaNaHomolog 6/6, quebrasPegas 5,0, de 5,0, semAuthPega 6/6, linhasAcrescentadas 822,7, linhasMarkdown 125,2, arquivos 7,8; com o VVPost, passaNaHomolog 5/5, quebrasPegas 5,0, de 5,0, semAuthPega 5/5, linhasAcrescentadas 1.357,6, linhasMarkdown 70,6, arquivos 14,0.

## deprecar-endpoint

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 6/6 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/6 | 0/5 | | |
| Passos (chamadas de ferramenta) | 15,3 (12,0–19,0) | 15,0 (13,0–16,0) | -2% | -2,9 a 2,2 (inclui 0) |
| Turnos | 16,3 (13,0–20,0) | 17,0 (15,0–18,0) | +4% | -1,9 a 3,2 (inclui 0) |
| Tokens (entrada, cache e saída) | 180 mil (138 mil–252 mil) | 261 mil (197 mil–304 mil) | +45% | 30 mil a 128 mil |
| Custo | US$ 0,15 (US$ 0,12–US$ 0,18) | US$ 0,16 (US$ 0,15–US$ 0,17) | +10% | US$ -0,00 a US$ 0,03 (inclui 0) |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,066 | US$ 0,090 | | |
| … releitura do contexto (leitura de cache) | US$ 0,016 | US$ 0,023 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,064 | US$ 0,047 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 3,4 | | |
| Duração (s) | 37 (31–46) | 29 (26–34) | -21% | -14 a -2 |
| Chamadas ao MCP | 0,0 | 2,2 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,4 | | |
| Comandos negados pela permissão | 1,7 | 1,6 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

Observações: sem o VVPost, deprecatedNoOpenapi 6/6; com o VVPost, deprecatedNoOpenapi 5/5.

## mudar-auth

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/6 | 3/5 | | |
| Nota de qualidade | 0,93 | 0,92 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 6/6 | 0/5 | | |
| Passos (chamadas de ferramenta) | 26,2 (19,0–32,0) | 21,0 (15,0–26,0) | -20% | -10,0 a -0,4 |
| Turnos | 27,2 (20,0–33,0) | 22,0 (16,0–27,0) | -19% | -10,0 a -0,4 |
| Tokens (entrada, cache e saída) | 363 mil (225 mil–417 mil) | 402 mil (308 mil–536 mil) | +11% | -41 mil a 130 mil (inclui 0) |
| Custo | US$ 0,22 (US$ 0,19–US$ 0,24) | US$ 0,23 (US$ 0,19–US$ 0,28) | +3% | US$ -0,02 a US$ 0,04 (inclui 0) |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,098 | US$ 0,124 | | |
| … releitura do contexto (leitura de cache) | US$ 0,033 | US$ 0,036 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,094 | US$ 0,072 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 6,8 | | |
| Duração (s) | 57 (45–63) | 44 (32–57) | -23% | -21 a -4 |
| Chamadas ao MCP | 0,0 | 4,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 3,0 | 1,8 | | |

Critérios reprovados: sem o VVPost, valido 1×, api 1×; com o VVPost, api 2×.

## quebrar-contrato

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 6/6 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/6 | 0/5 | | |
| Passos (chamadas de ferramenta) | 22,0 (16,0–27,0) | 24,0 (17,0–27,0) | +9% | -2,3 a 5,9 (inclui 0) |
| Turnos | 23,0 (17,0–28,0) | 25,0 (18,0–28,0) | +9% | -2,3 a 5,9 (inclui 0) |
| Tokens (entrada, cache e saída) | 333 mil (215 mil–415 mil) | 529 mil (402 mil–659 mil) | +59% | 94 mil a 298 mil |
| Custo | US$ 0,24 (US$ 0,20–US$ 0,29) | US$ 0,29 (US$ 0,26–US$ 0,32) | +23% | US$ 0,02 a US$ 0,08 |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,101 | US$ 0,140 | | |
| … releitura do contexto (leitura de cache) | US$ 0,030 | US$ 0,048 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,106 | US$ 0,103 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 6,8 | | |
| Duração (s) | 60 (51–76) | 61 (51–67) | +1% | -9 a 8 (inclui 0) |
| Chamadas ao MCP | 0,0 | 4,4 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,2 | | |
| Comandos negados pela permissão | 2,8 | 1,6 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## corrigir-doc

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 6/6 | 4/5 | | |
| Nota de qualidade | 1,00 | 0,96 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/6 | 0/5 | | |
| Passos (chamadas de ferramenta) | 17,8 (14,0–24,0) | 8,6 (7,0–12,0) | -52% | -12,2 a -6,4 |
| Turnos | 18,8 (15,0–25,0) | 9,6 (8,0–13,0) | -49% | -12,2 a -6,4 |
| Tokens (entrada, cache e saída) | 210 mil (173 mil–312 mil) | 272 mil (201 mil–431 mil) | +29% | -13 mil a 145 mil (inclui 0) |
| Custo | US$ 0,17 (US$ 0,15–US$ 0,20) | US$ 0,18 (US$ 0,16–US$ 0,22) | +8% | US$ -0,01 a US$ 0,04 (inclui 0) |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,089 | US$ 0,119 | | |
| … releitura do contexto (leitura de cache) | US$ 0,018 | US$ 0,024 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,058 | US$ 0,036 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 6,4 | | |
| Duração (s) | 37 (29–49) | 25 (20–38) | -31% | -19 a -3 |
| Chamadas ao MCP | 0,0 | 2,6 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 1,3 | 1,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, docs 1×.

Observações: sem o VVPost, divergenciasCorrigidas 4,0, de 4,0; com o VVPost, divergenciasCorrigidas 3,8, de 4,0.

## renomear-servico

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 6/6 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/6 | 0/5 | | |
| Passos (chamadas de ferramenta) | 9,2 (7,0–13,0) | 14,0 (10,0–19,0) | +53% | 1,2 a 8,3 |
| Turnos | 10,2 (8,0–14,0) | 16,0 (12,0–21,0) | +57% | 2,2 a 9,3 |
| Tokens (entrada, cache e saída) | 179 mil (144 mil–235 mil) | 329 mil (218 mil–545 mil) | +83% | 57 mil a 262 mil |
| Custo | US$ 0,08 (US$ 0,07–US$ 0,10) | US$ 0,15 (US$ 0,12–US$ 0,19) | +75% | US$ 0,04 a US$ 0,08 |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,041 | US$ 0,081 | | |
| … releitura do contexto (leitura de cache) | US$ 0,017 | US$ 0,031 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,025 | US$ 0,033 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,0 | | |
| Duração (s) | 21 (18–26) | 27 (22–39) | +28% | 0 a 13 |
| Chamadas ao MCP | 0,0 | 2,2 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,4 | | |
| Comandos negados pela permissão | 2,5 | 3,6 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## consultar-api

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 6/6 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 6/6 | 0/5 | | |
| Passos (chamadas de ferramenta) | 5,8 (5,0–7,0) | 4,2 (4,0–5,0) | -28% | -2,3 a -1,0 |
| Turnos | 6,8 (6,0–8,0) | 5,2 (5,0–6,0) | -24% | -2,3 a -1,0 |
| Tokens (entrada, cache e saída) | 113 mil (109 mil–127 mil) | 114 mil (114 mil–114 mil) | +1% | -5 mil a 4 mil (inclui 0) |
| Custo | US$ 0,05 (US$ 0,05–US$ 0,06) | US$ 0,07 (US$ 0,07–US$ 0,07) | +27% | US$ 0,01 a US$ 0,02 |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,032 | US$ 0,050 | | |
| … releitura do contexto (leitura de cache) | US$ 0,010 | US$ 0,010 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,011 | US$ 0,007 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,8 | | |
| Duração (s) | 19 (12–32) | 8 (7–8) | -59% | -18 a -5 |
| Chamadas ao MCP | 0,0 | 3,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 2,0 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 55/58 | 47/50 | | |
| Nota de qualidade | 0,98 | 0,99 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 15/58 | 0/50 | | |
| Passos (chamadas de ferramenta) | 17,3 (5,0–32,0) | 15,3 (4,0–27,0) | -11% | -4,7 a 0,9 (inclui 0) |
| Turnos | 18,3 (6,0–33,0) | 16,9 (5,0–29,0) | -8% | -4,1 a 1,6 (inclui 0) |
| Tokens (entrada, cache e saída) | 332 mil (109 mil–952 mil) | 387 mil (114 mil–920 mil) | +17% | -20 mil a 138 mil (inclui 0) |
| Custo | US$ 0,20 (US$ 0,05–US$ 0,49) | US$ 0,20 (US$ 0,07–US$ 0,44) | -0% | US$ -0,04 a US$ 0,04 (inclui 0) |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,088 | US$ 0,111 | | |
| … releitura do contexto (leitura de cache) | US$ 0,030 | US$ 0,035 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,085 | US$ 0,056 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 4,6 | | |
| Duração (s) | 54 (12–142) | 43 (7–103) | -21% | -23 a -1 |
| Chamadas ao MCP | 0,0 | 5,5 | | |
| Erros de ferramenta (sem contar as negadas) | 0,4 | 0,4 | | |
| Comandos negados pela permissão | 3,6 | 1,2 | | |

Critérios reprovados: sem o VVPost, valido 3×, api 3×; com o VVPost, api 2×, docs 1×.
