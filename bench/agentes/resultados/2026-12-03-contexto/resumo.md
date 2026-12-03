# Resultados de 2026-12-03-contexto

Claude Code 2.1.334, modelo `claude-sonnet-5-5`, 60 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`. As rodadas baseline de `2026-12-03-mesmo-dia` vêm de outra pasta.

## consultar-api

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 4/5 | 5/5 | | |
| Nota de qualidade | 0,90 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 3/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 5,0 (3,0–7,0) | 5,2 (4,0–7,0) | +4% | -1,2 a 1,6 (inclui 0) |
| Turnos | 6,0 (4,0–8,0) | 6,2 (5,0–8,0) | +3% | -1,2 a 1,6 (inclui 0) |
| Tokens (entrada, cache e saída) | 106 mil (75 mil–115 mil) | 111 mil (90 mil–137 mil) | +5% | -13 mil a 25 mil (inclui 0) |
| Custo | US$ 0,05 (US$ 0,04–US$ 0,06) | US$ 0,07 (US$ 0,06–US$ 0,07) | +31% | US$ 0,01 a US$ 0,02 |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,030 | US$ 0,048 | | |
| … releitura do contexto (leitura de cache) | US$ 0,010 | US$ 0,010 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,011 | US$ 0,008 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,0 | | |
| Duração (s) | 11 (7–15) | 11 (7–16) | +3% | -3 a 4 (inclui 0) |
| Chamadas ao MCP | 0,0 | 3,2 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 2,2 | 0,0 | | |

Critérios reprovados: sem o VVPost, resposta 1×; com o VVPost, nenhum.

## renomear-servico

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 7,2 (5,0–9,0) | 8,4 (8,0–9,0) | +17% | -0,2 a 2,6 (inclui 0) |
| Turnos | 8,2 (6,0–10,0) | 10,4 (10,0–11,0) | +27% | 0,8 a 3,6 |
| Tokens (entrada, cache e saída) | 133 mil (102 mil–170 mil) | 198 mil (168 mil–217 mil) | +49% | 36 mil a 94 mil |
| Custo | US$ 0,07 (US$ 0,06–US$ 0,08) | US$ 0,11 (US$ 0,10–US$ 0,12) | +52% | US$ 0,03 a US$ 0,05 |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,039 | US$ 0,069 | | |
| … releitura do contexto (leitura de cache) | US$ 0,012 | US$ 0,018 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,022 | US$ 0,024 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,0 | | |
| Duração (s) | 18 (14–23) | 21 (17–25) | +19% | -0 a 7 (inclui 0) |
| Chamadas ao MCP | 0,0 | 3,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 1,6 | | |
| Comandos negados pela permissão | 1,6 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## corrigir-doc

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 16,2 (15,0–18,0) | 11,8 (10,0–14,0) | -27% | -6,2 a -2,8 |
| Turnos | 17,2 (16,0–19,0) | 12,8 (11,0–15,0) | -26% | -6,2 a -2,8 |
| Tokens (entrada, cache e saída) | 203 mil (168 mil–266 mil) | 306 mil (216 mil–418 mil) | +51% | 43 mil a 168 mil |
| Custo | US$ 0,16 (US$ 0,15–US$ 0,18) | US$ 0,18 (US$ 0,15–US$ 0,23) | +15% | US$ 0,00 a US$ 0,05 |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,087 | US$ 0,113 | | |
| … releitura do contexto (leitura de cache) | US$ 0,018 | US$ 0,027 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,053 | US$ 0,041 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 4,6 | | |
| Duração (s) | 34 (32–37) | 30 (25–41) | -12% | -8 a 2 (inclui 0) |
| Chamadas ao MCP | 0,0 | 6,2 | | |
| Erros de ferramenta (sem contar as negadas) | 0,2 | 0,4 | | |
| Comandos negados pela permissão | 1,4 | 0,6 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

Observações: sem o VVPost, divergenciasCorrigidas 4,0, de 4,0; com o VVPost, divergenciasCorrigidas 4,0, de 4,0.

## deprecar-endpoint

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 17,2 (12,0–21,0) | 16,8 (14,0–20,0) | -2% | -3,6 a 3,0 (inclui 0) |
| Turnos | 18,2 (13,0–22,0) | 18,8 (16,0–22,0) | +3% | -2,6 a 4,0 (inclui 0) |
| Tokens (entrada, cache e saída) | 209 mil (185 mil–248 mil) | 252 mil (187 mil–352 mil) | +21% | -7 mil a 99 mil (inclui 0) |
| Custo | US$ 0,15 (US$ 0,13–US$ 0,18) | US$ 0,15 (US$ 0,14–US$ 0,17) | +1% | US$ -0,01 a US$ 0,02 (inclui 0) |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,067 | US$ 0,083 | | |
| … releitura do contexto (leitura de cache) | US$ 0,019 | US$ 0,023 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,066 | US$ 0,047 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,8 | | |
| Duração (s) | 41 (34–48) | 31 (27–39) | -24% | -15 a -4 |
| Chamadas ao MCP | 0,0 | 3,2 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,2 | | |
| Comandos negados pela permissão | 1,8 | 1,4 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

Observações: sem o VVPost, deprecatedNoOpenapi 5/5; com o VVPost, deprecatedNoOpenapi 5/5.

## quebrar-contrato

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 21,4 (20,0–24,0) | 22,8 (21,0–27,0) | +7% | -0,6 a 3,8 (inclui 0) |
| Turnos | 22,4 (21,0–25,0) | 23,8 (22,0–28,0) | +6% | -0,6 a 3,8 (inclui 0) |
| Tokens (entrada, cache e saída) | 265 mil (197 mil–312 mil) | 396 mil (340 mil–460 mil) | +49% | 84 mil a 183 mil |
| Custo | US$ 0,22 (US$ 0,20–US$ 0,24) | US$ 0,25 (US$ 0,23–US$ 0,30) | +17% | US$ 0,01 a US$ 0,06 |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,096 | US$ 0,125 | | |
| … releitura do contexto (leitura de cache) | US$ 0,023 | US$ 0,036 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,098 | US$ 0,095 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 4,2 | | |
| Duração (s) | 57 (48–67) | 55 (52–64) | -2% | -8 a 6 (inclui 0) |
| Chamadas ao MCP | 0,0 | 4,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 2,0 | 2,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## mudar-auth

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 3/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 23,6 (22,0–24,0) | 20,0 (17,0–23,0) | -15% | -5,8 a -1,4 |
| Turnos | 24,6 (23,0–25,0) | 22,0 (19,0–25,0) | -11% | -4,8 a -0,4 |
| Tokens (entrada, cache e saída) | 310 mil (266 mil–362 mil) | 382 mil (317 mil–421 mil) | +23% | 25 mil a 114 mil |
| Custo | US$ 0,23 (US$ 0,19–US$ 0,27) | US$ 0,22 (US$ 0,21–US$ 0,23) | -2% | US$ -0,03 a US$ 0,02 (inclui 0) |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,101 | US$ 0,113 | | |
| … releitura do contexto (leitura de cache) | US$ 0,027 | US$ 0,035 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,098 | US$ 0,075 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,0 | | |
| Duração (s) | 58 (47–74) | 46 (40–51) | -20% | -21 a -4 |
| Chamadas ao MCP | 0,0 | 2,8 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,2 | | |
| Comandos negados pela permissão | 2,6 | 2,2 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 29/30 | 30/30 | | |
| Nota de qualidade | 0,98 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 6/30 | 0/30 | | |
| Passos (chamadas de ferramenta) | 15,1 (3,0–24,0) | 14,2 (4,0–27,0) | -6% | -4,8 a 2,4 (inclui 0) |
| Turnos | 16,1 (4,0–25,0) | 15,7 (5,0–28,0) | -3% | -4,4 a 2,9 (inclui 0) |
| Tokens (entrada, cache e saída) | 205 mil (75 mil–362 mil) | 275 mil (90 mil–460 mil) | +34% | 17 mil a 115 mil |
| Custo | US$ 0,15 (US$ 0,04–US$ 0,27) | US$ 0,16 (US$ 0,06–US$ 0,30) | +13% | US$ -0,02 a US$ 0,05 (inclui 0) |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,070 | US$ 0,092 | | |
| … releitura do contexto (leitura de cache) | US$ 0,018 | US$ 0,025 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,058 | US$ 0,048 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,6 | | |
| Duração (s) | 36 (7–74) | 33 (7–64) | -11% | -13 a 4 (inclui 0) |
| Chamadas ao MCP | 0,0 | 3,7 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,4 | | |
| Comandos negados pela permissão | 1,9 | 1,0 | | |

Critérios reprovados: sem o VVPost, resposta 1×; com o VVPost, nenhum.
