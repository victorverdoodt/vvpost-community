# Resultados de 2026-12-03-mesmo-dia

Claude Code 2.1.334, modelo `claude-sonnet-5-5`, 80 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## renomear-servico

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 7,2 (5,0–9,0) | 9,4 (6,0–12,0) | +31% | -0,4 a 4,6 (inclui 0) |
| Turnos | 8,2 (6,0–10,0) | 11,4 (8,0–14,0) | +39% | 0,6 a 5,6 |
| Tokens (entrada, cache e saída) | 133 mil (102 mil–170 mil) | 186 mil (154 mil–217 mil) | +40% | 21 mil a 85 mil |
| Custo | US$ 0,07 (US$ 0,06–US$ 0,08) | US$ 0,11 (US$ 0,10–US$ 0,12) | +47% | US$ 0,03 a US$ 0,04 |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,039 | US$ 0,065 | | |
| … releitura do contexto (leitura de cache) | US$ 0,012 | US$ 0,017 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,022 | US$ 0,025 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,8 | | |
| Duração (s) | 18 (14–23) | 20 (15–25) | +11% | -2 a 6 (inclui 0) |
| Chamadas ao MCP | 0,0 | 2,8 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 1,0 | | |
| Comandos negados pela permissão | 1,6 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## setup-openapi

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 2/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 25,2 (20,0–34,0) | 13,4 (10,0–16,0) | -47% | -16,8 a -7,6 |
| Turnos | 26,2 (21,0–35,0) | 15,4 (12,0–18,0) | -41% | -15,8 a -6,6 |
| Tokens (entrada, cache e saída) | 638 mil (552 mil–795 mil) | 331 mil (266 mil–403 mil) | -48% | -407 mil a -213 mil |
| Custo | US$ 0,36 (US$ 0,30–US$ 0,41) | US$ 0,16 (US$ 0,15–US$ 0,19) | -54% | US$ -0,23 a US$ -0,16 |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,136 | US$ 0,087 | | |
| … releitura do contexto (leitura de cache) | US$ 0,059 | US$ 0,030 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,166 | US$ 0,047 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,8 | | |
| Duração (s) | 105 (88–119) | 36 (29–41) | -66% | -80 a -56 |
| Chamadas ao MCP | 0,0 | 7,2 | | |
| Erros de ferramenta (sem contar as negadas) | 0,8 | 2,2 | | |
| Comandos negados pela permissão | 7,0 | 0,2 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

Observações: sem o VVPost, passaNaHomolog 5/5, quebrasPegas 5,0, de 5,0, semAuthPega 3/5, linhasAcrescentadas 730,6, linhasMarkdown 125,0, arquivos 7,8; com o VVPost, passaNaHomolog 5/5, quebrasPegas 5,0, de 5,0, semAuthPega 5/5, linhasAcrescentadas 1.279,6, linhasMarkdown 35,0, arquivos 12,4.

## setup-postman

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 4/5 | 3/5 | | |
| Nota de qualidade | 0,93 | 0,93 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 1/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 28,6 (23,0–36,0) | 24,6 (20,0–28,0) | -14% | -8,6 a 0,4 (inclui 0) |
| Turnos | 29,6 (24,0–37,0) | 26,6 (22,0–30,0) | -10% | -7,6 a 1,4 (inclui 0) |
| Tokens (entrada, cache e saída) | 836 mil (578 mil–1.112 mil) | 790 mil (669 mil–876 mil) | -5% | -206 mil a 119 mil (inclui 0) |
| Custo | US$ 0,50 (US$ 0,43–US$ 0,56) | US$ 0,39 (US$ 0,33–US$ 0,42) | -22% | US$ -0,16 a US$ -0,05 |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,183 | US$ 0,180 | | |
| … releitura do contexto (leitura de cache) | US$ 0,077 | US$ 0,073 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,238 | US$ 0,136 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 4,8 | | |
| Duração (s) | 153 (123–202) | 91 (80–108) | -41% | -89 a -37 |
| Chamadas ao MCP | 0,0 | 14,4 | | |
| Erros de ferramenta (sem contar as negadas) | 1,4 | 1,2 | | |
| Comandos negados pela permissão | 7,8 | 1,2 | | |

Critérios reprovados: sem o VVPost, valido 1×, api 1×; com o VVPost, aceite 1×, contrato 1×.

Observações: sem o VVPost, passaNaHomolog 5/5, quebrasPegas 5,0, de 5,0, semAuthPega 5/5, linhasAcrescentadas 778,4, linhasMarkdown 129,2, arquivos 8,0; com o VVPost, passaNaHomolog 5/5, quebrasPegas 4,6, de 5,0, semAuthPega 5/5, linhasAcrescentadas 1.232,8, linhasMarkdown 59,8, arquivos 11,6.

## quebrar-contrato

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 21,4 (20,0–24,0) | 26,2 (23,0–31,0) | +22% | 1,6 a 8,2 |
| Turnos | 22,4 (21,0–25,0) | 27,2 (24,0–32,0) | +21% | 1,6 a 8,2 |
| Tokens (entrada, cache e saída) | 265 mil (197 mil–312 mil) | 427 mil (341 mil–571 mil) | +61% | 89 mil a 247 mil |
| Custo | US$ 0,22 (US$ 0,20–US$ 0,24) | US$ 0,29 (US$ 0,26–US$ 0,37) | +33% | US$ 0,04 a US$ 0,12 |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,096 | US$ 0,137 | | |
| … releitura do contexto (leitura de cache) | US$ 0,023 | US$ 0,038 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,098 | US$ 0,114 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 4,2 | | |
| Duração (s) | 57 (48–67) | 75 (59–87) | +32% | 6 a 30 |
| Chamadas ao MCP | 0,0 | 3,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,6 | | |
| Comandos negados pela permissão | 2,0 | 2,2 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## consultar-api

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 4/5 | 5/5 | | |
| Nota de qualidade | 0,90 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 3/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 5,0 (3,0–7,0) | 4,0 (4,0–4,0) | -20% | -2,2 a 0,2 (inclui 0) |
| Turnos | 6,0 (4,0–8,0) | 5,0 (5,0–5,0) | -17% | -2,2 a 0,2 (inclui 0) |
| Tokens (entrada, cache e saída) | 106 mil (75 mil–115 mil) | 111 mil (109 mil–115 mil) | +4% | -5 mil a 20 mil (inclui 0) |
| Custo | US$ 0,05 (US$ 0,04–US$ 0,06) | US$ 0,07 (US$ 0,06–US$ 0,07) | +29% | US$ 0,01 a US$ 0,02 |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,030 | US$ 0,048 | | |
| … releitura do contexto (leitura de cache) | US$ 0,010 | US$ 0,010 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,011 | US$ 0,007 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 3,0 | | |
| Duração (s) | 11 (7–15) | 9 (7–11) | -19% | -5 a 0 (inclui 0) |
| Chamadas ao MCP | 0,0 | 3,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 2,2 | 0,0 | | |

Critérios reprovados: sem o VVPost, resposta 1×; com o VVPost, nenhum.

## deprecar-endpoint

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 17,2 (12,0–21,0) | 14,0 (13,0–16,0) | -19% | -6,0 a 0,0 (inclui 0) |
| Turnos | 18,2 (13,0–22,0) | 16,0 (15,0–18,0) | -12% | -5,0 a 1,0 (inclui 0) |
| Tokens (entrada, cache e saída) | 209 mil (185 mil–248 mil) | 229 mil (183 mil–257 mil) | +9% | -11 mil a 50 mil (inclui 0) |
| Custo | US$ 0,15 (US$ 0,13–US$ 0,18) | US$ 0,15 (US$ 0,14–US$ 0,15) | -1% | US$ -0,02 a US$ 0,01 (inclui 0) |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,067 | US$ 0,084 | | |
| … releitura do contexto (leitura de cache) | US$ 0,019 | US$ 0,020 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,066 | US$ 0,044 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,2 | | |
| Duração (s) | 41 (34–48) | 29 (27–31) | -29% | -16 a -8 |
| Chamadas ao MCP | 0,0 | 2,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 1,8 | 1,2 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

Observações: sem o VVPost, deprecatedNoOpenapi 5/5; com o VVPost, deprecatedNoOpenapi 5/5.

## mudar-auth

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 3/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 23,6 (22,0–24,0) | 19,6 (17,0–23,0) | -17% | -5,8 a -1,8 |
| Turnos | 24,6 (23,0–25,0) | 21,6 (19,0–25,0) | -12% | -4,8 a -0,8 |
| Tokens (entrada, cache e saída) | 310 mil (266 mil–362 mil) | 378 mil (312 mil–475 mil) | +22% | 18 mil a 127 mil |
| Custo | US$ 0,23 (US$ 0,19–US$ 0,27) | US$ 0,22 (US$ 0,20–US$ 0,24) | -4% | US$ -0,03 a US$ 0,02 (inclui 0) |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,101 | US$ 0,112 | | |
| … releitura do contexto (leitura de cache) | US$ 0,027 | US$ 0,034 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,098 | US$ 0,072 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,6 | | |
| Duração (s) | 58 (47–74) | 47 (42–59) | -19% | -20 a -2 |
| Chamadas ao MCP | 0,0 | 2,4 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,4 | | |
| Comandos negados pela permissão | 2,6 | 1,8 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## corrigir-doc

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 16,2 (15,0–18,0) | 11,0 (8,0–15,0) | -32% | -7,6 a -2,6 |
| Turnos | 17,2 (16,0–19,0) | 12,0 (9,0–16,0) | -30% | -7,6 a -2,6 |
| Tokens (entrada, cache e saída) | 203 mil (168 mil–266 mil) | 272 mil (185 mil–355 mil) | +34% | 6 mil a 129 mil |
| Custo | US$ 0,16 (US$ 0,15–US$ 0,18) | US$ 0,18 (US$ 0,15–US$ 0,21) | +14% | US$ 0,00 a US$ 0,04 |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,087 | US$ 0,115 | | |
| … releitura do contexto (leitura de cache) | US$ 0,018 | US$ 0,024 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,053 | US$ 0,041 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 4,6 | | |
| Duração (s) | 34 (32–37) | 28 (20–34) | -18% | -11 a -2 |
| Chamadas ao MCP | 0,0 | 3,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,2 | 0,2 | | |
| Comandos negados pela permissão | 1,4 | 1,8 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

Observações: sem o VVPost, divergenciasCorrigidas 4,0, de 4,0; com o VVPost, divergenciasCorrigidas 4,0, de 4,0.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 38/40 | 38/40 | | |
| Nota de qualidade | 0,98 | 0,99 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 9/40 | 0/40 | | |
| Passos (chamadas de ferramenta) | 18,1 (3,0–36,0) | 15,3 (4,0–31,0) | -15% | -6,4 a 0,8 (inclui 0) |
| Turnos | 19,1 (4,0–37,0) | 16,9 (5,0–32,0) | -11% | -5,7 a 1,4 (inclui 0) |
| Tokens (entrada, cache e saída) | 338 mil (75 mil–1.112 mil) | 340 mil (109 mil–876 mil) | +1% | -104 mil a 102 mil (inclui 0) |
| Custo | US$ 0,22 (US$ 0,04–US$ 0,56) | US$ 0,20 (US$ 0,06–US$ 0,42) | -10% | US$ -0,08 a US$ 0,03 (inclui 0) |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,092 | US$ 0,103 | | |
| … releitura do contexto (leitura de cache) | US$ 0,031 | US$ 0,031 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,094 | US$ 0,061 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,8 | | |
| Duração (s) | 60 (7–202) | 42 (7–108) | -30% | -36 a -2 |
| Chamadas ao MCP | 0,0 | 4,7 | | |
| Erros de ferramenta (sem contar as negadas) | 0,3 | 0,7 | | |
| Comandos negados pela permissão | 3,3 | 1,1 | | |

Critérios reprovados: sem o VVPost, resposta 1×, valido 1×, api 1×; com o VVPost, aceite 1×, contrato 1×.
