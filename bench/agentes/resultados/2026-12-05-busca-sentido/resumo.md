# Busca na documentação

Gerado por `busca.mjs --resumir`.

## Sem modelo, no backend da Loja

| Pergunta | grep (palavras da pergunta) | search_docs sem os fatos | search_docs com os fatos | com os fatos e o sentido | 1º resultado |
| --- | --- | --- | --- | --- | --- |
| `tabela-itens` | 15,4 mil car. ✓ | 2º | 1º | 1º | `table:itens_pedido` |
| `migration-itens` | 18,6 mil car. ✓ | ✗ | 1º | 1º | `migration:0002_criar_itens_pedido` |
| `job-intervalo` | 8,4 mil car. ✓ | 1º | 1º | 1º | `docs/jobs.md#jobs-agendados` |
| `prazo-expirar` | 14,7 mil car. ✓ | 2º | 2º | 3º | `schema:StatusPedido` |
| `quem-cancela` | 13,4 mil car. ✓ | 1º | 1º | 1º | `docs/permissoes.md#permissões` |
| `evento-pagamento` | 8,7 mil car. ✓ | 1º | 1º | 1º | `docs/eventos.md#eventos` |
| `token-sms` | 4,4 mil car. ✓ | 1º | 1º | 2º | `config:AVISAJA_TOKEN` |
| `pagina-pedidos` | 10,1 mil car. ✓ | 4º | 1º | 1º | `table:pedidos` |

Média de caracteres: grep 11,7 mil (acha 8/8), search_docs 1,6 mil. Resposta em 1º: 4/8 sem os fatos, 7/8 com eles; entre as 3 primeiras: 6 e 8. Tempo: 38 ms em média. Com o sentido: 6/8 em 1º, 8 entre as 3 primeiras, 705 ms em média.

## Sem modelo

| Pergunta | grep (palavras da pergunta) | grep (a melhor palavra) | find_references | search_docs | search_docs com o sentido | Ler a seção × a página |
| --- | --- | --- | --- | --- | --- | --- |
| `mcp-so-leitura` | 120,7 mil car. ✓ | 4,2 mil (`APIs`) | 8,0 mil ✗ | 2,5 mil, 7º | 2,6 mil, 7º | 4,4 × 88,7 mil |
| `ruleset` | 168,4 mil car. ✓ | 7,7 mil (`regras`) | 7,9 mil ✗ | 2,6 mil, 1º | 1,9 mil, 1º | 5,5 × 11,3 mil |
| `pre-commit` | 33,0 mil car. ✓ | 1,8 mil (`pre-commit`) | 6,0 mil ✓ | 2,7 mil, 3º | 2,6 mil, ✗ | 30,5 × 46,0 mil |
| `mock-404` | 172,5 mil car. ✗ | ✗ | 8,6 mil ✗ | 2,9 mil, 1º | 2,0 mil, 1º | 1,5 × 5,0 mil |
| `cold-start` | 43,8 mil car. ✗ | ✗ | 6,6 mil ✗ | 2,6 mil, 1º | 2,1 mil, 1º | 1,2 × 9,8 mil |
| `obsoletos` | 92,9 mil car. ✓ | 0,4 mil (`obsoletos`) | 6,5 mil ✗ | 3,1 mil, 1º | 3,1 mil, 1º | 30,8 × 71,6 mil |
| `segredo-ci` | 207,5 mil car. ✓ | 14,1 mil (`cofre`) | 8,3 mil ✓ | 2,7 mil, ✗ | 2,6 mil, 2º | 0,0 × 5,1 mil |
| `webhooks-memoria` | 57,7 mil car. ✓ | 3,7 mil (`eventos`) | 6,2 mil ✗ | 1,7 mil, 7º | 1,7 mil, 5º | 1,3 × 6,1 mil |
| `plugin-assinatura` | 190,2 mil car. ✓ | 1,8 mil (`instalar`) | 6,4 mil ✗ | 2,9 mil, 4º | 2,8 mil, 5º | 31,0 × 46,0 mil |
| `mock-conector` | 130,0 mil car. ✓ | 0,4 mil (`servem`) | 7,1 mil ✗ | 2,9 mil, 1º | 2,7 mil, 1º | 1,5 × 5,0 mil |
| `traducao-velha` | 89,5 mil car. ✓ | 3,4 mil (`tradução`) | 6,2 mil ✗ | 2,9 mil, 2º | 2,7 mil, 1º | 7,8 × 71,6 mil |
| `csv-excel` | 70,8 mil car. ✓ | 0,3 mil (`Excel`) | 5,3 mil ✗ | 1,9 mil, 1º | 1,9 mil, 1º | 1,4 × 30,3 mil |

Média de caracteres: grep com as palavras 114,7 mil (acha 10/12), find_references 6,9 mil (acha 2/12), search_docs 2,6 mil (a seção certa em 1º: 6/12, entre as 3 primeiras: 8/12, entre as 8: 11/12). Ler a seção: 9,7 mil; a página inteira: 33,0 mil. Tempo do search_docs: 42 ms em média (2.3 caracteres por token). Com o sentido: a seção certa em 1º em 7/12, entre as 3 primeiras em 8/12, 598 ms em média.
