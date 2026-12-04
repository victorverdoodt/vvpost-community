# Resultados de E:\Repos\vvpost\_bench-2026-12-04\bench\agentes\resultados\2026-12-04-refeito-backend

Claude Code 2.1.310, modelo `claude-sonnet-5-5`, 60 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## consumidor-fila

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 16,6 (14,0–23,0) | 19,2 (17,0–23,0) | +16% | -1,2 a 5,8 (inclui 0) |
| Turnos | 17,6 (15,0–24,0) | 20,2 (18,0–24,0) | +15% | -1,2 a 5,8 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | +2,6 | |
| Tokens (entrada, cache e saída) | 204 mil (167 mil–243 mil) | 446 mil (385 mil–556 mil) | +119% | 186 mil a 304 mil |
| Custo | US$ 0,12 (US$ 0,12–US$ 0,13) | US$ 0,19 (US$ 0,16–US$ 0,21) | +49% | US$ 0,04 a US$ 0,08 |
| Custo sem cache (todo contexto como entrada) | US$ 0,44 (US$ 0,37–US$ 0,52) | US$ 0,93 (US$ 0,80–US$ 1,16) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,062 | US$ 0,091 | | |
| … releitura do contexto (leitura de cache) | US$ 0,018 | US$ 0,042 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,043 | US$ 0,053 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,4 | | |
| Duração (s) | 34 (30–38) | 47 (39–55) | +38% | 8 a 18 |
| Chamadas ao MCP | 0,0 | 6,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 1,0 | 1,2 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## coluna-migration

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 22,4 (21,0–24,0) | 24,0 (23,0–25,0) | +7% | 0,4 a 2,8 |
| Turnos | 23,4 (22,0–25,0) | 25,0 (24,0–26,0) | +7% | 0,4 a 2,8 |
| Turnos a mais com o VVPost (meta: até 1) | | | +1,6 | |
| Tokens (entrada, cache e saída) | 287 mil (235 mil–333 mil) | 560 mil (487 mil–623 mil) | +95% | 214 mil a 328 mil |
| Custo | US$ 0,19 (US$ 0,18–US$ 0,20) | US$ 0,22 (US$ 0,21–US$ 0,24) | +19% | US$ 0,02 a US$ 0,05 |
| Custo sem cache (todo contexto como entrada) | US$ 0,64 (US$ 0,53–US$ 0,73) | US$ 1,17 (US$ 1,03–US$ 1,31) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,084 | US$ 0,100 | | |
| … releitura do contexto (leitura de cache) | US$ 0,026 | US$ 0,053 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,078 | US$ 0,070 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,0 | | |
| Duração (s) | 52 (50–56) | 59 (53–64) | +14% | 3 a 11 |
| Chamadas ao MCP | 0,0 | 8,2 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 1,8 | 2,4 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## regra-permissao

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 9,6 (7,0–13,0) | 10,4 (9,0–11,0) | +8% | -1,2 a 2,6 (inclui 0) |
| Turnos | 10,6 (8,0–14,0) | 11,4 (10,0–12,0) | +8% | -1,2 a 2,6 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | +0,8 | |
| Tokens (entrada, cache e saída) | 127 mil (90 mil–143 mil) | 169 mil (134 mil–198 mil) | +33% | 13 mil a 72 mil |
| Custo | US$ 0,07 (US$ 0,06–US$ 0,08) | US$ 0,08 (US$ 0,07–US$ 0,08) | +10% | US$ -0,00 a US$ 0,02 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,27 (US$ 0,20–US$ 0,31) | US$ 0,35 (US$ 0,28–US$ 0,41) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,040 | US$ 0,046 | | |
| … releitura do contexto (leitura de cache) | US$ 0,011 | US$ 0,016 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,020 | US$ 0,017 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,8 | | |
| Duração (s) | 22 (17–25) | 21 (20–23) | -2% | -3 a 3 (inclui 0) |
| Chamadas ao MCP | 0,0 | 2,2 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 0,0 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## job-agendado

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 18,0 (15,0–23,0) | 22,8 (19,0–27,0) | +27% | 0,8 a 8,4 |
| Turnos | 19,0 (16,0–24,0) | 23,8 (20,0–28,0) | +25% | 0,8 a 8,4 |
| Turnos a mais com o VVPost (meta: até 1) | | | +4,8 | |
| Tokens (entrada, cache e saída) | 241 mil (189 mil–357 mil) | 513 mil (386 mil–629 mil) | +113% | 179 mil a 358 mil |
| Custo | US$ 0,15 (US$ 0,14–US$ 0,17) | US$ 0,21 (US$ 0,18–US$ 0,24) | +37% | US$ 0,03 a US$ 0,08 |
| Custo sem cache (todo contexto como entrada) | US$ 0,53 (US$ 0,42–US$ 0,76) | US$ 1,08 (US$ 0,82–US$ 1,32) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,069 | US$ 0,095 | | |
| … releitura do contexto (leitura de cache) | US$ 0,022 | US$ 0,048 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,062 | US$ 0,066 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,0 | | |
| Duração (s) | 47 (40–57) | 56 (47–65) | +20% | 1 a 17 |
| Chamadas ao MCP | 0,0 | 8,2 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 2,2 | 1,2 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## variavel-config

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 1/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 11,6 (8,0–15,0) | 14,6 (9,0–20,0) | +26% | -0,8 a 6,8 (inclui 0) |
| Turnos | 12,6 (9,0–16,0) | 15,6 (10,0–21,0) | +24% | -0,8 a 6,8 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | +3,0 | |
| Tokens (entrada, cache e saída) | 211 mil (185 mil–259 mil) | 283 mil (245 mil–349 mil) | +34% | 33 mil a 115 mil |
| Custo | US$ 0,08 (US$ 0,08–US$ 0,09) | US$ 0,10 (US$ 0,08–US$ 0,12) | +16% | US$ 0,00 a US$ 0,03 |
| Custo sem cache (todo contexto como entrada) | US$ 0,44 (US$ 0,39–US$ 0,54) | US$ 0,58 (US$ 0,51–US$ 0,72) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,040 | US$ 0,048 | | |
| … releitura do contexto (leitura de cache) | US$ 0,020 | US$ 0,027 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,024 | US$ 0,023 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,0 | | |
| Duração (s) | 32 (26–45) | 32 (29–36) | -0% | -7 a 5 (inclui 0) |
| Chamadas ao MCP | 0,0 | 2,4 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 0,4 | 0,2 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## trocar-dependencia

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 24,8 (22,0–26,0) | 28,8 (26,0–33,0) | +16% | 1,4 a 6,8 |
| Turnos | 25,8 (23,0–27,0) | 30,0 (28,0–34,0) | +16% | 1,8 a 6,8 |
| Turnos a mais com o VVPost (meta: até 1) | | | +4,2 | |
| Tokens (entrada, cache e saída) | 187 mil (167 mil–232 mil) | 503 mil (373 mil–683 mil) | +169% | 216 mil a 428 mil |
| Custo | US$ 0,15 (US$ 0,14–US$ 0,18) | US$ 0,23 (US$ 0,20–US$ 0,26) | +48% | US$ 0,05 a US$ 0,09 |
| Custo sem cache (todo contexto como entrada) | US$ 0,43 (US$ 0,38–US$ 0,53) | US$ 1,06 (US$ 0,80–US$ 1,42) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,073 | US$ 0,113 | | |
| … releitura do contexto (leitura de cache) | US$ 0,016 | US$ 0,047 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,065 | US$ 0,069 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,0 | | |
| Duração (s) | 43 (36–51) | 58 (53–64) | +36% | 8 a 22 |
| Chamadas ao MCP | 0,0 | 6,6 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,8 | | |
| Comandos negados pela permissão | 0,4 | 1,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 30/30 | 30/30 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 1/30 | 0/30 | | |
| Passos (chamadas de ferramenta) | 17,2 (7,0–26,0) | 20,0 (9,0–33,0) | +16% | -0,5 a 6,0 (inclui 0) |
| Turnos | 18,2 (8,0–27,0) | 21,0 (10,0–34,0) | +16% | -0,5 a 6,1 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | +2,8 | |
| Tokens (entrada, cache e saída) | 209 mil (90 mil–357 mil) | 412 mil (134 mil–683 mil) | +97% | 145 mil a 265 mil |
| Custo | US$ 0,13 (US$ 0,06–US$ 0,20) | US$ 0,17 (US$ 0,07–US$ 0,26) | +32% | US$ 0,01 a US$ 0,07 |
| Custo sem cache (todo contexto como entrada) | US$ 0,46 (US$ 0,20–US$ 0,76) | US$ 0,86 (US$ 0,28–US$ 1,42) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,061 | US$ 0,082 | | |
| … releitura do contexto (leitura de cache) | US$ 0,019 | US$ 0,039 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,049 | US$ 0,050 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,9 | | |
| Duração (s) | 38 (17–57) | 46 (20–65) | +19% | 0 a 14 |
| Chamadas ao MCP | 0,0 | 5,6 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,1 | | |
| Comandos negados pela permissão | 1,0 | 1,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.
