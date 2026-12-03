# Resultados de 2026-12-03-fluxo

Claude Code 2.1.335, modelo `claude-sonnet-5-5`, 10 rodadas. Média (mín.–máx.); a diferença é do VVPost em relação ao baseline, com o intervalo de 95% por bootstrap. Gerado por `resumir.mjs`.

## fluxo-pedido

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 4/5 | | |
| Nota de qualidade | 1,00 | 0,87 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 13,8 (11,0–16,0) | 28,8 (21,0–36,0) | +109% | 10,0 a 19,8 |
| Turnos | 14,8 (12,0–17,0) | 29,8 (22,0–37,0) | +101% | 10,0 a 19,8 |
| Tokens (entrada, cache e saída) | 298 mil (207 mil–393 mil) | 941 mil (694 mil–1.144 mil) | +215% | 491 mil a 792 mil |
| Custo | US$ 0,14 (US$ 0,11–US$ 0,17) | US$ 0,37 (US$ 0,31–US$ 0,45) | +168% | US$ 0,19 a US$ 0,28 |
| Custo sem cache (todo contexto como entrada) | US$ 0,64 (US$ 0,45–US$ 0,84) | US$ 1,96 (US$ 1,46–US$ 2,36) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,059 | US$ 0,183 | | |
| … releitura do contexto (leitura de cache) | US$ 0,028 | US$ 0,089 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,052 | US$ 0,099 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 6,6 | | |
| Duração (s) | 36 (28–48) | 73 (61–89) | +100% | 26 a 47 |
| Chamadas ao MCP | 0,0 | 19,6 | | |
| Erros de ferramenta (sem contar as negadas) | 1,0 | 1,8 | | |
| Comandos negados pela permissão | 4,4 | 0,8 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, resposta 1×, salvo 1×.

## Todas as tarefas

| Métrica | Sem o VVPost | Com o VVPost | Diferença | IC 95% da diferença |
| --- | --- | --- | --- | --- |
| Rodadas corretas (todos os critérios) | 5/5 | 4/5 | | |
| Nota de qualidade | 1,00 | 0,87 | | |
| Rodadas com uma chave (homologação ou produção) na transcrição | 0/5 | 0/5 | | |
| Passos (chamadas de ferramenta) | 13,8 (11,0–16,0) | 28,8 (21,0–36,0) | +109% | 10,0 a 19,8 |
| Turnos | 14,8 (12,0–17,0) | 29,8 (22,0–37,0) | +101% | 10,0 a 19,8 |
| Tokens (entrada, cache e saída) | 298 mil (207 mil–393 mil) | 941 mil (694 mil–1.144 mil) | +215% | 491 mil a 792 mil |
| Custo | US$ 0,14 (US$ 0,11–US$ 0,17) | US$ 0,37 (US$ 0,31–US$ 0,45) | +168% | US$ 0,19 a US$ 0,28 |
| Custo sem cache (todo contexto como entrada) | US$ 0,64 (US$ 0,45–US$ 0,84) | US$ 1,96 (US$ 1,46–US$ 2,36) |  |  |
| … texto novo no contexto (entrada e escrita de cache) | US$ 0,059 | US$ 0,183 | | |
| … releitura do contexto (leitura de cache) | US$ 0,028 | US$ 0,089 | | |
| … saída do modelo (raciocínio, argumentos e texto) | US$ 0,052 | US$ 0,099 | | |
| Ferramentas do MCP carregadas pelo ToolSearch | 0,0 | 6,6 | | |
| Duração (s) | 36 (28–48) | 73 (61–89) | +100% | 26 a 47 |
| Chamadas ao MCP | 0,0 | 19,6 | | |
| Erros de ferramenta (sem contar as negadas) | 1,0 | 1,8 | | |
| Comandos negados pela permissão | 4,4 | 0,8 | | |

Critérios reprovados: sem o VVPost, nenhum; com o VVPost, resposta 1×, salvo 1×.
