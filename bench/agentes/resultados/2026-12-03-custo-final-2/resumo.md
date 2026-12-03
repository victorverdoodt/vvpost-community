# Resultados de 2026-12-03-custo-final-2

Claude Code 2.1.334, modelo `claude-sonnet-5-5`, 22 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`. As rodadas baseline de `2026-12-02-manutencao` vêm de outra pasta.

## corrigir-doc

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 6/6 | 5/5 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/6 | 0/5 | | |
| Passos (chamadas de ferramenta) | 17,8 (14,0–24,0) | 8,8 (6,0–11,0) | -51% | -12,1 a -6,2 |
| Turnos | 18,8 (15,0–25,0) | 9,8 (7,0–12,0) | -48% | -12,1 a -6,2 |
| Tokens (entrada, cache e saída) | 210 mil (173 mil–312 mil) | 260 mil (158 mil–330 mil) | +23% | -19 mil a 111 mil (inclui 0) |
| Custo | US$ 0,17 (US$ 0,15–US$ 0,20) | US$ 0,17 (US$ 0,15–US$ 0,19) | +5% | US$ -0,01 a US$ 0,03 (inclui 0) |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,089 | US$ 0,119 | | |
| … releitura do contexto (leitura de cache) | US$ 0,018 | US$ 0,023 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,058 | US$ 0,033 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 6,4 | | |
| Duração (s) | 37 (29–49) | 26 (24–32) | -29% | -17 a -5 |
| Chamadas ao MCP | 0,0 | 2,2 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 1,3 | 1,4 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

Observações: sem o VVPost, divergenciasCorrigidas 4,0, de 4,0; com o VVPost, divergenciasCorrigidas 4,0, de 4,0.

## mudar-auth

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/6 | 5/5 | | |
| Nota de qualidade | 0,93 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 6/6 | 0/5 | | |
| Passos (chamadas de ferramenta) | 26,2 (19,0–32,0) | 16,4 (14,0–18,0) | -37% | -13,2 a -6,2 |
| Turnos | 27,2 (20,0–33,0) | 18,4 (16,0–20,0) | -32% | -12,2 a -5,2 |
| Tokens (entrada, cache e saída) | 363 mil (225 mil–417 mil) | 340 mil (263 mil–372 mil) | -6% | -84 mil a 44 mil (inclui 0) |
| Custo | US$ 0,22 (US$ 0,19–US$ 0,24) | US$ 0,21 (US$ 0,20–US$ 0,22) | -7% | US$ -0,03 a US$ 0,00 (inclui 0) |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,098 | US$ 0,117 | | |
| … releitura do contexto (leitura de cache) | US$ 0,033 | US$ 0,030 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,094 | US$ 0,062 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 3,8 | | |
| Duração (s) | 57 (45–63) | 41 (38–47) | -29% | -22 a -10 |
| Chamadas ao MCP | 0,0 | 2,2 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 3,0 | 1,2 | | |

Critérios reprovados: sem o VVPost, valido 1×, api 1×; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 11/12 | 10/10 | | |
| Nota de qualidade | 0,97 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 6/12 | 0/10 | | |
| Passos (chamadas de ferramenta) | 22,0 (14,0–32,0) | 12,6 (6,0–18,0) | -43% | -13,5 a -5,4 |
| Turnos | 23,0 (15,0–33,0) | 14,1 (7,0–20,0) | -39% | -13,2 a -4,7 |
| Tokens (entrada, cache e saída) | 287 mil (173 mil–417 mil) | 300 mil (158 mil–372 mil) | +5% | -54 mil a 80 mil (inclui 0) |
| Custo | US$ 0,20 (US$ 0,15–US$ 0,24) | US$ 0,19 (US$ 0,15–US$ 0,22) | -2% | US$ -0,03 a US$ 0,02 (inclui 0) |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,094 | US$ 0,118 | | |
| … releitura do contexto (leitura de cache) | US$ 0,026 | US$ 0,027 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,076 | US$ 0,047 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 5,1 | | |
| Duração (s) | 47 (29–63) | 33 (24–47) | -29% | -22 a -5 |
| Chamadas ao MCP | 0,0 | 2,2 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 2,2 | 1,3 | | |

Critérios reprovados: sem o VVPost, valido 1×, api 1×; com o VVPost, nenhum.
