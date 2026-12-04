# Busca na documentação

Gerado por `busca.mjs --resumir`.

## Sem modelo, no backend da Loja

| Pergunta | grep (palavras da pergunta) | search_docs sem os fatos | search_docs com os fatos | 1º resultado |
| --- | --- | --- | --- | --- |
| `tabela-itens` | 15,3 mil car. ✓ | 2º | 1º | `table:itens_pedido` |
| `migration-itens` | 18,3 mil car. ✓ | ✗ | 1º | `migration:0002_criar_itens_pedido` |
| `job-intervalo` | 8,4 mil car. ✓ | 1º | 1º | `job:expirar-pedidos` |
| `prazo-expirar` | 14,4 mil car. ✓ | 2º | 2º | `schema:StatusPedido` |
| `quem-cancela` | 13,4 mil car. ✓ | 1º | 1º | `docs/permissoes.md#permissões` |
| `evento-pagamento` | 8,7 mil car. ✓ | 1º | 1º | `docs/eventos.md#eventos` |
| `token-sms` | 4,3 mil car. ✓ | 1º | 1º | `docs/configuracao.md#configuração` |
| `pagina-pedidos` | 10,0 mil car. ✓ | 4º | 1º | `table:pedidos` |

Média de caracteres: grep 11,6 mil (acha 8/8), search_docs 1,5 mil. Resposta em 1º: 4/8 sem os fatos, 7/8 com eles; entre as 3 primeiras: 6 e 8. Tempo: 20 ms em média.

## Agentes

| Pergunta | Sem o VVPost (grep) | VVPost sem o search_docs | VVPost com o search_docs |
| --- | --- | --- | --- |
| `tabela-itens` | US$ 0,022 · 1,0 passos · 34 mil tokens · 2/2 | US$ 0,030 · 1,5 passos · 47 mil tokens · 2/2 | US$ 0,055 · 1,0 passos · 39 mil tokens · 2/2 |
| `migration-itens` | US$ 0,023 · 1,5 passos · 34 mil tokens · 2/2 | US$ 0,028 · 1,0 passos · 38 mil tokens · 2/2 | US$ 0,029 · 1,0 passos · 39 mil tokens · 2/2 |
| `job-intervalo` | US$ 0,026 · 1,0 passos · 35 mil tokens · 2/2 | US$ 0,032 · 1,0 passos · 38 mil tokens · 2/2 | US$ 0,034 · 1,5 passos · 40 mil tokens · 2/2 |
| `prazo-expirar` | US$ 0,027 · 1,0 passos · 35 mil tokens · 2/2 | US$ 0,032 · 1,0 passos · 38 mil tokens · 2/2 | US$ 0,034 · 1,5 passos · 40 mil tokens · 2/2 |
| `quem-cancela` | US$ 0,028 · 1,0 passos · 35 mil tokens · 2/2 | US$ 0,033 · 1,5 passos · 39 mil tokens · 2/2 | US$ 0,039 · 2,0 passos · 41 mil tokens · 2/2 |
| `evento-pagamento` | US$ 0,025 · 1,0 passos · 35 mil tokens · 2/2 | US$ 0,031 · 1,0 passos · 38 mil tokens · 2/2 | US$ 0,035 · 2,0 passos · 40 mil tokens · 2/2 |
| `token-sms` | US$ 0,033 · 3,0 passos · 45 mil tokens · 2/2 | US$ 0,037 · 3,0 passos · 59 mil tokens · 2/2 | US$ 0,039 · 3,0 passos · 61 mil tokens · 2/2 |
| `pagina-pedidos` | US$ 0,028 · 2,0 passos · 52 mil tokens · 2/2 | US$ 0,033 · 2,0 passos · 57 mil tokens · 2/2 | US$ 0,030 · 1,0 passos · 39 mil tokens · 2/2 |
| **Todas** | US$ 0,026 · 1,4 passos · 38 mil tokens · 16/16 | US$ 0,032 · 1,5 passos · 44 mil tokens · 16/16 | US$ 0,037 · 1,6 passos · 42 mil tokens · 16/16 |

Modelo `claude-sonnet-5-5`, 48 rodadas.
