# Resultados de 2026-12-03-loja-custo-fixo

Claude Code 2.1.336, modelo `claude-sonnet-5-5`, 20 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`. As rodadas baseline de `2026-12-03-loja-passo-unico` vêm de outra pasta.

## renomear-servico

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 2/2 | 2/2 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/2 | 0/2 | | |
| Passos (chamadas de ferramenta) | 12,0 (9,0–15,0) | 8,0 (8,0–8,0) | -33% | -7,0 a -1,0 |
| Turnos | 13,0 (10,0–16,0) | 10,0 (10,0–10,0) | -23% | -6,0 a 0,0 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | -3,0 | |
| Tokens (entrada, cache e saída) | 203 mil (147 mil–260 mil) | 152 mil (152 mil–153 mil) | -25% | -108 mil a 6 mil (inclui 0) |
| Custo | US$ 0,09 (US$ 0,08–US$ 0,11) | US$ 0,08 (US$ 0,08–US$ 0,08) | -12% | US$ -0,03 a US$ 0,00 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,43 (US$ 0,31–US$ 0,55) | US$ 0,32 (US$ 0,32–US$ 0,32) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,044 | US$ 0,053 | | |
| … releitura do contexto (leitura de cache) | US$ 0,019 | US$ 0,014 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,032 | US$ 0,016 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,5 | | |
| Duração (s) | 28 (26–31) | 13 (12–14) | -53% | -19 a -12 |
| Chamadas ao MCP | 0,0 | 3,5 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 1,0 | | |
| Comandos negados pela permissão | 3,5 | 0,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## alterar-endpoint

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 2/2 | 2/2 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/2 | 0/2 | | |
| Passos (chamadas de ferramenta) | 3,5 (3,0–4,0) | 16,0 (14,0–18,0) | +357% | 10,0 a 15,0 |
| Turnos | 4,5 (4,0–5,0) | 17,0 (15,0–19,0) | +278% | 10,0 a 15,0 |
| Turnos a mais com o VVPost (meta: até 1) | | | +12,5 | |
| Tokens (entrada, cache e saída) | 111 mil (94 mil–127 mil) | 410 mil (393 mil–427 mil) | +271% | 266 mil a 333 mil |
| Custo | US$ 0,11 (US$ 0,09–US$ 0,13) | US$ 0,18 (US$ 0,17–US$ 0,20) | +64% | US$ 0,04 a US$ 0,10 |
| Custo sem cache (todo contexto como entrada) | US$ 0,24 (US$ 0,20–US$ 0,28) | US$ 0,85 (US$ 0,81–US$ 0,90) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,076 | US$ 0,101 | | |
| … releitura do contexto (leitura de cache) | US$ 0,009 | US$ 0,038 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,026 | US$ 0,042 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,5 | | |
| Duração (s) | 19 (15–22) | 31 (27–35) | +68% | 5 a 20 |
| Chamadas ao MCP | 0,0 | 6,0 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 1,0 | | |
| Comandos negados pela permissão | 0,5 | 1,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## atualizar-integracao

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 2/2 | 2/2 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/2 | 0/2 | | |
| Passos (chamadas de ferramenta) | 16,5 (14,0–19,0) | 13,0 (11,0–15,0) | -21% | -8,0 a 1,0 (inclui 0) |
| Turnos | 17,5 (15,0–20,0) | 14,0 (12,0–16,0) | -20% | -8,0 a 1,0 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | -3,5 | |
| Tokens (entrada, cache e saída) | 203 mil (165 mil–241 mil) | 197 mil (177 mil–217 mil) | -3% | -64 mil a 53 mil (inclui 0) |
| Custo | US$ 0,13 (US$ 0,11–US$ 0,15) | US$ 0,13 (US$ 0,12–US$ 0,14) | +1% | US$ -0,03 a US$ 0,03 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,44 (US$ 0,36–US$ 0,53) | US$ 0,42 (US$ 0,38–US$ 0,47) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,063 | US$ 0,078 | | |
| … releitura do contexto (leitura de cache) | US$ 0,018 | US$ 0,017 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,048 | US$ 0,035 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,0 | | |
| Duração (s) | 31 (25–37) | 22 (19–25) | -28% | -18 a 0 (inclui 0) |
| Chamadas ao MCP | 0,0 | 4,5 | | |
| Erros de ferramenta (sem contar as negadas) | 0,5 | 0,0 | | |
| Comandos negados pela permissão | 2,0 | 1,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## remover-dependencia

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 2/2 | 2/2 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/2 | 0/2 | | |
| Passos (chamadas de ferramenta) | 30,5 (30,0–31,0) | 23,5 (18,0–29,0) | -23% | -13,0 a -1,0 |
| Turnos | 31,5 (31,0–32,0) | 24,5 (19,0–30,0) | -22% | -13,0 a -1,0 |
| Turnos a mais com o VVPost (meta: até 1) | | | -7,0 | |
| Tokens (entrada, cache e saída) | 348 mil (291 mil–406 mil) | 371 mil (216 mil–525 mil) | +6% | -191 mil a 235 mil (inclui 0) |
| Custo | US$ 0,24 (US$ 0,22–US$ 0,26) | US$ 0,18 (US$ 0,15–US$ 0,22) | -23% | US$ -0,11 a US$ 0,00 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,78 (US$ 0,66–US$ 0,90) | US$ 0,78 (US$ 0,47–US$ 1,10) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,102 | US$ 0,096 | | |
| … releitura do contexto (leitura de cache) | US$ 0,031 | US$ 0,034 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,105 | US$ 0,055 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,5 | | |
| Duração (s) | 60 (56–64) | 35 (28–42) | -42% | -36 a -15 |
| Chamadas ao MCP | 0,0 | 6,5 | | |
| Erros de ferramenta (sem contar as negadas) | 0,0 | 0,0 | | |
| Comandos negados pela permissão | 4,0 | 0,5 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## novo-endpoint

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 2/2 | 2/2 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/2 | 0/2 | | |
| Passos (chamadas de ferramenta) | 29,0 (27,0–31,0) | 24,5 (21,0–28,0) | -16% | -10,0 a 1,0 (inclui 0) |
| Turnos | 30,0 (28,0–32,0) | 25,5 (22,0–29,0) | -15% | -10,0 a 1,0 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | -4,5 | |
| Tokens (entrada, cache e saída) | 351 mil (301 mil–402 mil) | 530 mil (393 mil–668 mil) | +51% | -9 mil a 367 mil (inclui 0) |
| Custo | US$ 0,31 (US$ 0,27–US$ 0,35) | US$ 0,27 (US$ 0,23–US$ 0,31) | -13% | US$ -0,12 a US$ 0,04 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,82 (US$ 0,70–US$ 0,95) | US$ 1,14 (US$ 0,86–US$ 1,43) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,133 | US$ 0,121 | | |
| … releitura do contexto (leitura de cache) | US$ 0,030 | US$ 0,049 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,150 | US$ 0,102 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 0,5 | | |
| Duração (s) | 81 (69–93) | 58 (50–66) | -29% | -43 a -4 |
| Chamadas ao MCP | 0,0 | 10,5 | | |
| Erros de ferramenta (sem contar as negadas) | 0,5 | 1,0 | | |
| Comandos negados pela permissão | 3,0 | 2,5 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 10/10 | 10/10 | | |
| Nota de qualidade | 1,00 | 1,00 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/10 | 0/10 | | |
| Passos (chamadas de ferramenta) | 18,3 (3,0–31,0) | 17,0 (8,0–29,0) | -7% | -9,0 a 6,5 (inclui 0) |
| Turnos | 19,3 (4,0–32,0) | 18,2 (10,0–30,0) | -6% | -8,7 a 6,7 (inclui 0) |
| Turnos a mais com o VVPost (meta: até 1) | | | -1,1 | |
| Tokens (entrada, cache e saída) | 243 mil (94 mil–406 mil) | 332 mil (152 mil–668 mil) | +36% | -29 mil a 218 mil (inclui 0) |
| Custo | US$ 0,18 (US$ 0,08–US$ 0,35) | US$ 0,17 (US$ 0,08–US$ 0,31) | -4% | US$ -0,08 a US$ 0,06 (inclui 0) |
| Custo sem cache (todo contexto como entrada) | US$ 0,54 (US$ 0,20–US$ 0,95) | US$ 0,70 (US$ 0,32–US$ 1,43) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,084 | US$ 0,090 | | |
| … releitura do contexto (leitura de cache) | US$ 0,022 | US$ 0,030 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,072 | US$ 0,050 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 1,0 | | |
| Duração (s) | 44 (15–93) | 32 (12–66) | -27% | -30 a 5 (inclui 0) |
| Chamadas ao MCP | 0,0 | 6,2 | | |
| Erros de ferramenta (sem contar as negadas) | 0,2 | 0,6 | | |
| Comandos negados pela permissão | 2,6 | 1,0 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, nenhum.
