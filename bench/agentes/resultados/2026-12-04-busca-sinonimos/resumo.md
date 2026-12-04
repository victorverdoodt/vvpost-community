# Busca na documentação

Gerado por `busca.mjs --resumir`.

## Sem modelo, no backend da Loja

| Pergunta | grep (palavras da pergunta) | search_docs sem os fatos | search_docs com os fatos | 1º resultado |
| --- | --- | --- | --- | --- |
| `tabela-itens` | 15,4 mil car. ✓ | 2º | 1º | `table:itens_pedido` |
| `migration-itens` | 18,5 mil car. ✓ | ✗ | 1º | `migration:0002_criar_itens_pedido` |
| `job-intervalo` | 8,4 mil car. ✓ | 1º | 1º | `docs/jobs.md#jobs-agendados` |
| `prazo-expirar` | 14,6 mil car. ✓ | 2º | 2º | `schema:StatusPedido` |
| `quem-cancela` | 13,4 mil car. ✓ | 1º | 1º | `docs/permissoes.md#permissões` |
| `evento-pagamento` | 8,7 mil car. ✓ | 1º | 1º | `docs/eventos.md#eventos` |
| `token-sms` | 4,4 mil car. ✓ | 1º | 1º | `config:AVISAJA_TOKEN` |
| `pagina-pedidos` | 10,0 mil car. ✓ | 4º | 1º | `table:pedidos` |

Média de caracteres: grep 11,7 mil (acha 8/8), search_docs 1,6 mil. Resposta em 1º: 4/8 sem os fatos, 7/8 com eles; entre as 3 primeiras: 6 e 8. Tempo: 27 ms em média.

## Sem modelo

| Pergunta | grep (palavras da pergunta) | grep (a melhor palavra) | find_references | search_docs | Ler a seção × a página |
| --- | --- | --- | --- | --- | --- |
| `mcp-so-leitura` | 116,0 mil car. ✓ | 3,6 mil (`APIs`) | 7,9 mil ✗ | 2,6 mil, 7º | 4,4 × 86,9 mil |
| `ruleset` | 157,8 mil car. ✓ | 7,1 mil (`regras`) | 7,8 mil ✗ | 2,5 mil, 1º | 5,5 × 11,3 mil |
| `pre-commit` | 30,9 mil car. ✓ | 1,8 mil (`pre-commit`) | 6,0 mil ✓ | 2,5 mil, 3º | 30,5 × 45,5 mil |
| `mock-404` | 164,8 mil car. ✗ | ✗ | 8,6 mil ✗ | 2,9 mil, 1º | 1,5 × 5,0 mil |
| `cold-start` | 42,0 mil car. ✗ | ✗ | 6,6 mil ✗ | 2,5 mil, 1º | 1,2 × 9,8 mil |
| `obsoletos` | 89,5 mil car. ✓ | 0,4 mil (`obsoletos`) | 6,5 mil ✗ | 3,2 mil, 1º | 16,2 × 45,3 mil |
| `segredo-ci` | 196,3 mil car. ✓ | 14,0 mil (`cofre`) | 8,3 mil ✓ | 2,5 mil, 8º | 0,8 × 5,1 mil |
| `webhooks-memoria` | 54,7 mil car. ✓ | 2,9 mil (`eventos`) | 6,2 mil ✗ | 1,7 mil, 8º | 1,3 × 6,1 mil |
| `plugin-assinatura` | 176,7 mil car. ✓ | 1,4 mil (`instalar`) | 6,3 mil ✗ | 2,7 mil, 2º | 31,1 × 37,4 mil |
| `mock-conector` | 123,6 mil car. ✓ | 0,2 mil (`servem`) | 7,0 mil ✗ | 2,7 mil, 1º | 1,5 × 5,0 mil |
| `traducao-velha` | 81,6 mil car. ✓ | 3,3 mil (`tradução`) | 6,1 mil ✗ | 2,9 mil, 2º | 7,3 × 45,3 mil |
| `csv-excel` | 63,8 mil car. ✓ | 0,3 mil (`Excel`) | 5,2 mil ✗ | 1,8 mil, 1º | 1,4 × 25,6 mil |

Média de caracteres: grep com as palavras 108,2 mil (acha 10/12), find_references 6,9 mil (acha 2/12), search_docs 2,5 mil (a seção certa em 1º: 6/12, entre as 3 primeiras: 9/12, entre as 8: 12/12). Ler a seção: 8,6 mil; a página inteira: 27,4 mil. Tempo do search_docs: 40 ms em média (2.3 caracteres por token).
