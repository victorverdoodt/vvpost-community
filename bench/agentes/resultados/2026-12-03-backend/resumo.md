# Resultados de 2026-12-03-backend

Claude Code 2.1.335, modelo `claude-sonnet-5-5`, 60 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## coluna-migration

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 4/5 | 4/5 | | |
| Nota de qualidade | 0,90 | 0,95 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 24,0 (21,0–27,0) | 18,6 (18,0–20,0) | -22% | -7,6 a -3,4 |
| Turnos | 25,0 (22,0–28,0) | 19,6 (19,0–21,0) | -22% | -7,6 a -3,4 |
| Tokens (entrada, cache e saída) | 277 mil (203 mil–351 mil) | 341 mil (246 mil–418 mil) | +23% | -5 mil a 134 mil (inclui 0) |
| Custo | US$ 0,20 (US$ 0,16–US$ 0,24) | US$ 0,20 (US$ 0,18–US$ 0,23) | +2% | US$ -0,03 a US$ 0,04 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,62 (US$ 0,46–US$ 0,79) | US$ 0,74 (US$ 0,54–US$ 0,89) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,086 | US$ 0,105 | | |
| … releitura do contexto (leitura de cache) | US$ 0,025 | US$ 0,031 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,087 | US$ 0,066 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,8 | | |
| Duração (s) | 57 (40–80) | 50 (34–70) | -12% | -24 a 9 (inclui 0) |
| Chamadas ao MCP | 0,0 | 6,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,4 | | |
| Comandos negados pela permissão | 2,8 | 1,8 | | |

Critérios reprovados: sem o VVPost, valido 1×, docs 1×; com o VVPost, docs 1×.

## consumidor-fila

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 14,4 (13,0–15,0) | 13,0 (12,0–14,0) | -10% | -2,2 a -0,4 |
| Turnos | 15,4 (14,0–16,0) | 14,0 (13,0–15,0) | -9% | -2,2 a -0,4 |
| Tokens (entrada, cache e saída) | 170 mil (157 mil–186 mil) | 227 mil (160 mil–283 mil) | +34% | 15 mil a 97 mil |
| Custo | US$ 0,12 (US$ 0,11–US$ 0,12) | US$ 0,13 (US$ 0,12–US$ 0,15) | +14% | US$ 0,01 a US$ 0,03 |
| Custo sem cache (todo contexto como entrada) | US$ 0,37 (US$ 0,35–US$ 0,41) | US$ 0,48 (US$ 0,35–US$ 0,59) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,059 | US$ 0,077 | | |
| … releitura do contexto (leitura de cache) | US$ 0,015 | US$ 0,020 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,044 | US$ 0,037 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,2 | | |
| Duração (s) | 31 (23–39) | 28 (25–32) | -10% | -9 a 2 (inclui 0) |
| Chamadas ao MCP | 0,0 | 3,6 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 1,2 | 1,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## regra-permissao

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 11,8 (11,0–13,0) | 9,6 (8,0–12,0) | -19% | -3,8 a -0,6 |
| Turnos | 12,8 (12,0–14,0) | 10,6 (9,0–13,0) | -17% | -3,8 a -0,6 |
| Tokens (entrada, cache e saída) | 129 mil (103 mil–153 mil) | 140 mil (107 mil–165 mil) | +8% | -15 mil a 36 mil (inclui 0) |
| Custo | US$ 0,08 (US$ 0,08–US$ 0,09) | US$ 0,08 (US$ 0,07–US$ 0,10) | +4% | US$ -0,01 a US$ 0,01 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,28 (US$ 0,23–US$ 0,33) | US$ 0,29 (US$ 0,23–US$ 0,35) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,043 | US$ 0,054 | | |
| … releitura do contexto (leitura de cache) | US$ 0,012 | US$ 0,012 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,027 | US$ 0,018 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 2,0 | | |
| Duração (s) | 24 (19–36) | 16 (12–21) | -34% | -15 a -3 |
| Chamadas ao MCP | 0,0 | 1,4 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 1,0 | 0,4 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## job-agendado

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 16,0 (15,0–17,0) | 14,6 (12,0–18,0) | -9% | -3,4 a 0,6 (inclui 0) |
| Turnos | 17,0 (16,0–18,0) | 15,6 (13,0–19,0) | -8% | -3,4 a 0,6 (inclui 0) |
| Tokens (entrada, cache e saída) | 194 mil (165 mil–254 mil) | 226 mil (184 mil–314 mil) | +16% | -20 mil a 86 mil (inclui 0) |
| Custo | US$ 0,14 (US$ 0,13–US$ 0,17) | US$ 0,16 (US$ 0,13–US$ 0,20) | +8% | US$ -0,01 a US$ 0,04 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,44 (US$ 0,37–US$ 0,57) | US$ 0,49 (US$ 0,40–US$ 0,69) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,066 | US$ 0,082 | | |
| … releitura do contexto (leitura de cache) | US$ 0,017 | US$ 0,020 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,060 | US$ 0,054 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,8 | | |
| Duração (s) | 40 (32–45) | 36 (28–51) | -11% | -12 a 5 (inclui 0) |
| Chamadas ao MCP | 0,0 | 3,4 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,4 | | |
| Comandos negados pela permissão | 1,2 | 0,8 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## variavel-config

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 2/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 10,4 (6,0–13,0) | 10,4 (9,0–13,0) | 0% | -2,4 a 2,6 (inclui 0) |
| Turnos | 11,4 (7,0–14,0) | 11,4 (10,0–14,0) | 0% | -2,4 a 2,6 (inclui 0) |
| Tokens (entrada, cache e saída) | 197 mil (118 mil–242 mil) | 236 mil (210 mil–273 mil) | +20% | -0 mil a 85 mil (inclui 0) |
| Custo | US$ 0,08 (US$ 0,06–US$ 0,10) | US$ 0,10 (US$ 0,09–US$ 0,11) | +15% | US$ -0,00 a US$ 0,03 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,41 (US$ 0,25–US$ 0,51) | US$ 0,49 (US$ 0,43–US$ 0,56) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,040 | US$ 0,055 | | |
| … releitura do contexto (leitura de cache) | US$ 0,018 | US$ 0,022 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,026 | US$ 0,020 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,8 | | |
| Duração (s) | 27 (19–34) | 26 (16–45) | -2% | -10 a 11 (inclui 0) |
| Chamadas ao MCP | 0,0 | 1,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 1,2 | 0,6 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## trocar-dependencia

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 18,8 (9,0–27,0) | 16,2 (12,0–18,0) | -14% | -8,4 a 3,2 (inclui 0) |
| Turnos | 19,8 (10,0–28,0) | 18,2 (14,0–20,0) | -8% | -7,4 a 4,2 (inclui 0) |
| Tokens (entrada, cache e saída) | 219 mil (161 mil–263 mil) | 423 mil (287 mil–535 mil) | +94% | 124 mil a 277 mil |
| Custo | US$ 0,16 (US$ 0,12–US$ 0,17) | US$ 0,20 (US$ 0,17–US$ 0,22) | +26% | US$ 0,02 a US$ 0,06 |
| Custo sem cache (todo contexto como entrada) | US$ 0,49 (US$ 0,37–US$ 0,58) | US$ 0,90 (US$ 0,62–US$ 1,12) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,070 | US$ 0,099 | | |
| … releitura do contexto (leitura de cache) | US$ 0,019 | US$ 0,039 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,071 | US$ 0,064 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,0 | | |
| Duração (s) | 46 (34–65) | 51 (42–65) | +10% | -8 a 17 (inclui 0) |
| Chamadas ao MCP | 0,0 | 5,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 1,0 | | |
| Comandos negados pela permissão | 1,6 | 1,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 29/30 | 29/30 | | |
| Nota de qualidade | 0,98 | 0,99 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 2/30 | 0/30 | | |
| Passos (chamadas de ferramenta) | 15,9 (6,0–27,0) | 13,7 (8,0–20,0) | -14% | -4,5 a -0,0 |
| Turnos | 16,9 (7,0–28,0) | 14,9 (9,0–21,0) | -12% | -4,4 a 0,2 (inclui 0) |
| Tokens (entrada, cache e saída) | 198 mil (103 mil–351 mil) | 266 mil (107 mil–535 mil) | +34% | 27 mil a 111 mil |
| Custo | US$ 0,13 (US$ 0,06–US$ 0,24) | US$ 0,15 (US$ 0,07–US$ 0,23) | +11% | US$ -0,01 a US$ 0,04 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,44 (US$ 0,23–US$ 0,79) | US$ 0,57 (US$ 0,23–US$ 1,12) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,061 | US$ 0,078 | | |
| … releitura do contexto (leitura de cache) | US$ 0,018 | US$ 0,024 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,053 | US$ 0,043 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,6 | | |
| Duração (s) | 38 (19–80) | 34 (12–70) | -8% | -11 a 4 (inclui 0) |
| Chamadas ao MCP | 0,0 | 3,4 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,3 | | |
| Comandos negados pela permissão | 1,5 | 0,9 | | |

Critérios reprovados: sem o VVPost, valido 1×, docs 1×; com o VVPost, docs 1×.
