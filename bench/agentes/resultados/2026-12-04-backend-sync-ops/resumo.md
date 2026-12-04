# Resultados de E:\Repos\vvpost\_bench-2026-12-04\bench\agentes\resultados\2026-12-04-backend-sync-ops

Claude Code 2.1.310, modelo `claude-sonnet-5-5`, 60 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## consumidor-fila

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 15,2 (13,0–16,0) | 13,8 (13,0–14,0) | -9% | -2,4 a -0,2 |
| Turnos | 16,2 (14,0–17,0) | 14,8 (14,0–15,0) | -9% | -2,4 a -0,2 |
| Turnos a mais com o VVPost (meta: até 1) | | | -1,4 | |
| Tokens (entrada, cache e saída) | 217 mil (204 mil–239 mil) | 277 mil (253 mil–311 mil) | +28% | 41 mil a 79 mil |
| Custo | US$ 0,12 (US$ 0,11–US$ 0,13) | US$ 0,13 (US$ 0,12–US$ 0,13) | +1% | US$ -0,01 a US$ 0,01 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,47 (US$ 0,44–US$ 0,52) | US$ 0,58 (US$ 0,54–US$ 0,65) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,061 | US$ 0,065 | | |
| … releitura do contexto (leitura de cache) | US$ 0,020 | US$ 0,026 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,044 | US$ 0,035 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 36 (33–41) | 38 (32–43) | +7% | -2 a 6 (inclui 0) |
| Chamadas ao MCP | 0,0 | 2,4 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 1,2 | 1,2 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## coluna-migration

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 22,0 (20,0–24,0) | 17,8 (17,0–19,0) | -19% | -5,6 a -2,6 |
| Turnos | 23,0 (21,0–25,0) | 18,8 (18,0–20,0) | -18% | -5,6 a -2,6 |
| Turnos a mais com o VVPost (meta: até 1) | | | -4,2 | |
| Tokens (entrada, cache e saída) | 265 mil (230 mil–305 mil) | 420 mil (367 mil–470 mil) | +58% | 112 mil a 199 mil |
| Custo | US$ 0,21 (US$ 0,18–US$ 0,24) | US$ 0,19 (US$ 0,16–US$ 0,26) | -8% | US$ -0,05 a US$ 0,02 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,60 (US$ 0,52–US$ 0,69) | US$ 0,88 (US$ 0,78–US$ 0,99) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,101 | US$ 0,097 | | |
| … releitura do contexto (leitura de cache) | US$ 0,023 | US$ 0,039 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,081 | US$ 0,053 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,6 | | |
| Duração (s) | 56 (48–65) | 49 (41–54) | -12% | -13 a -1 |
| Chamadas ao MCP | 0,0 | 3,2 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 1,8 | 2,2 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## regra-permissao

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 9,8 (8,0–12,0) | 8,8 (8,0–9,0) | -10% | -2,2 a 0,2 (inclui 0) |
| Turnos | 10,8 (9,0–13,0) | 9,8 (9,0–10,0) | -9% | -2,2 a 0,2 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | -1,0 | |
| Tokens (entrada, cache e saída) | 132 mil (93 mil–169 mil) | 141 mil (134 mil–143 mil) | +7% | -17 mil a 36 mil (inclui 0) |
| Custo | US$ 0,07 (US$ 0,07–US$ 0,08) | US$ 0,07 (US$ 0,06–US$ 0,08) | +0% | US$ -0,01 a US$ 0,01 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,28 (US$ 0,20–US$ 0,36) | US$ 0,29 (US$ 0,28–US$ 0,30) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,040 | US$ 0,044 | | |
| … releitura do contexto (leitura de cache) | US$ 0,012 | US$ 0,013 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,021 | US$ 0,016 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,2 | | |
| Duração (s) | 24 (20–27) | 21 (19–25) | -11% | -5 a 0 (inclui 0) |
| Chamadas ao MCP | 0,0 | 1,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 0,0 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## job-agendado

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 15,6 (15,0–16,0) | 14,4 (13,0–17,0) | -8% | -2,6 a 0,4 (inclui 0) |
| Turnos | 16,6 (16,0–17,0) | 15,4 (14,0–18,0) | -7% | -2,6 a 0,4 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | -1,2 | |
| Tokens (entrada, cache e saída) | 191 mil (155 mil–221 mil) | 311 mil (232 mil–405 mil) | +63% | 63 mil a 182 mil |
| Custo | US$ 0,14 (US$ 0,13–US$ 0,16) | US$ 0,15 (US$ 0,13–US$ 0,18) | +8% | US$ -0,01 a US$ 0,03 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,43 (US$ 0,35–US$ 0,50) | US$ 0,66 (US$ 0,50–US$ 0,85) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,065 | US$ 0,075 | | |
| … releitura do contexto (leitura de cache) | US$ 0,017 | US$ 0,029 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,059 | US$ 0,048 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,4 | | |
| Duração (s) | 44 (41–49) | 45 (40–56) | +3% | -4 a 8 (inclui 0) |
| Chamadas ao MCP | 0,0 | 2,2 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,2 | | |
| Comandos negados pela permissão | 1,2 | 1,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## variavel-config

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 9,2 (7,0–12,0) | 12,4 (11,0–14,0) | +35% | 1,2 a 5,2 |
| Turnos | 10,2 (8,0–13,0) | 13,4 (12,0–15,0) | +31% | 1,2 a 5,2 |
| Turnos a mais com o VVPost (meta: até 1) | | | +3,2 | |
| Tokens (entrada, cache e saída) | 196 mil (140 mil–241 mil) | 260 mil (235 mil–297 mil) | +33% | 29 mil a 103 mil |
| Custo | US$ 0,08 (US$ 0,07–US$ 0,09) | US$ 0,10 (US$ 0,09–US$ 0,10) | +26% | US$ 0,01 a US$ 0,03 |
| Custo sem cache (todo contexto como entrada) | US$ 0,41 (US$ 0,29–US$ 0,50) | US$ 0,54 (US$ 0,49–US$ 0,61) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,038 | US$ 0,050 | | |
| … releitura do contexto (leitura de cache) | US$ 0,018 | US$ 0,025 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,020 | US$ 0,022 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,0 | | |
| Duração (s) | 31 (20–35) | 33 (28–36) | +7% | -3 a 8 (inclui 0) |
| Chamadas ao MCP | 0,0 | 1,2 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 0,2 | 0,4 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## trocar-dependencia

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 20,0 (11,0–26,0) | 27,6 (25,0–29,0) | +38% | 2,0 a 13,8 |
| Turnos | 21,0 (12,0–27,0) | 28,6 (26,0–30,0) | +36% | 2,0 a 13,8 |
| Turnos a mais com o VVPost (meta: até 1) | | | +7,6 | |
| Tokens (entrada, cache e saída) | 178 mil (129 mil–207 mil) | 516 mil (426 mil–654 mil) | +189% | 273 mil a 412 mil |
| Custo | US$ 0,14 (US$ 0,11–US$ 0,15) | US$ 0,23 (US$ 0,20–US$ 0,25) | +66% | US$ 0,07 a US$ 0,11 |
| Custo sem cache (todo contexto como entrada) | US$ 0,40 (US$ 0,29–US$ 0,46) | US$ 1,09 (US$ 0,91–US$ 1,37) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,068 | US$ 0,107 | | |
| … releitura do contexto (leitura de cache) | US$ 0,016 | US$ 0,048 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,055 | US$ 0,074 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,4 | | |
| Duração (s) | 40 (34–44) | 59 (50–66) | +49% | 14 a 24 |
| Chamadas ao MCP | 0,0 | 6,8 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 0,4 | 1,6 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 30/30 | 30/30 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/30 | 0/30 | | |
| Passos (chamadas de ferramenta) | 15,3 (7,0–26,0) | 15,8 (8,0–29,0) | +3% | -2,2 a 3,4 (inclui 0) |
| Turnos | 16,3 (8,0–27,0) | 16,8 (9,0–30,0) | +3% | -2,2 a 3,4 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | +0,5 | |
| Tokens (entrada, cache e saída) | 197 mil (93 mil–305 mil) | 321 mil (134 mil–654 mil) | +63% | 80 mil a 175 mil |
| Custo | US$ 0,13 (US$ 0,07–US$ 0,24) | US$ 0,14 (US$ 0,06–US$ 0,26) | +14% | US$ -0,01 a US$ 0,04 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,43 (US$ 0,20–US$ 0,69) | US$ 0,68 (US$ 0,28–US$ 1,37) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,062 | US$ 0,073 | | |
| … releitura do contexto (leitura de cache) | US$ 0,018 | US$ 0,030 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,047 | US$ 0,042 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,6 | | |
| Duração (s) | 38 (20–65) | 41 (19–66) | +7% | -3 a 8 (inclui 0) |
| Chamadas ao MCP | 0,0 | 2,8 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 0,8 | 1,1 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.
