# Busca na documentação

Gerado por `busca.mjs --resumir`.

## Sem modelo

| Pergunta | grep (palavras da pergunta) | grep (a melhor palavra) | find_references | search_docs | Ler a seção × a página |
| --- | --- | --- | --- | --- | --- |
| `mcp-so-leitura` | 111,0 mil car. ✓ | 3,4 mil (`APIs`) | 7,8 mil ✗ | 2,6 mil, 8º | 4,4 × 81,5 mil |
| `ruleset` | 148,5 mil car. ✓ | 6,0 mil (`regras`) | 7,8 mil ✗ | 1,8 mil, 1º | 5,5 × 11,3 mil |
| `pre-commit` | 30,8 mil car. ✓ | 1,8 mil (`pre-commit`) | 6,0 mil ✓ | 2,6 mil, 3º | 30,5 × 43,9 mil |
| `mock-404` | 158,2 mil car. ✗ | ✗ | 8,6 mil ✗ | 2,9 mil, 1º | 1,5 × 5,0 mil |
| `cold-start` | 39,2 mil car. ✗ | ✗ | 6,6 mil ✗ | 2,5 mil, 1º | 1,2 × 9,8 mil |
| `obsoletos` | 84,7 mil car. ✓ | 0,4 mil (`obsoletos`) | 6,4 mil ✗ | 3,2 mil, 1º | 9,8 × 36,3 mil |
| `segredo-ci` | 190,0 mil car. ✓ | 14,0 mil (`cofre`) | 8,3 mil ✓ | 2,6 mil, 8º | 1,9 × 5,1 mil |
| `webhooks-memoria` | 50,9 mil car. ✓ | 2,9 mil (`eventos`) | 6,2 mil ✗ | 1,7 mil, 8º | 1,3 × 6,1 mil |
| `plugin-assinatura` | 172,1 mil car. ✓ | 1,4 mil (`instalar`) | 6,3 mil ✗ | 2,6 mil, 2º | 31,1 × 37,4 mil |
| `mock-conector` | 119,4 mil car. ✓ | 0,2 mil (`servem`) | 7,0 mil ✗ | 2,8 mil, 1º | 1,5 × 5,0 mil |
| `traducao-velha` | 70,4 mil car. ✓ | 3,2 mil (`tradução`) | 6,0 mil ✗ | 2,5 mil, 3º | 7,3 × 36,3 mil |
| `csv-excel` | 56,2 mil car. ✓ | 0,3 mil (`Excel`) | 5,2 mil ✗ | 1,8 mil, 1º | 1,4 × 12,7 mil |

Média de caracteres: grep com as palavras 102,6 mil (acha 10/12), find_references 6,8 mil (acha 2/12), search_docs 2,5 mil (a seção certa em 1º: 6/12, entre as 3 primeiras: 9/12, entre as 8: 12/12). Ler a seção: 8,1 mil; a página inteira: 24,2 mil. Tempo do search_docs: 57 ms em média (2.3 caracteres por token).

## Agentes

| Pergunta | Sem o VVPost (grep) | VVPost sem o search_docs | VVPost com o search_docs |
| --- | --- | --- | --- |
| `mcp-so-leitura` | US$ 0,033 · 1,5 passos · 46 mil tokens · 2/2 | US$ 0,037 · 1,0 passos · 40 mil tokens · 2/2 | US$ 0,037 · 1,5 passos · 40 mil tokens · 2/2 |
| `ruleset` | US$ 0,036 · 1,0 passos · 38 mil tokens · 2/2 | US$ 0,045 · 2,0 passos · 63 mil tokens · 2/2 | US$ 0,042 · 3,0 passos · 79 mil tokens · 2/2 |
| `pre-commit` | US$ 0,028 · 1,5 passos · 44 mil tokens · 2/2 | US$ 0,036 · 1,5 passos · 40 mil tokens · 2/2 | US$ 0,039 · 2,5 passos · 59 mil tokens · 2/2 |
| `mock-404` | US$ 0,029 · 2,0 passos · 53 mil tokens · 2/2 | US$ 0,040 · 2,5 passos · 59 mil tokens · 2/2 | US$ 0,046 · 3,0 passos · 62 mil tokens · 2/2 |
| `cold-start` | US$ 0,025 · 1,5 passos · 43 mil tokens · 2/2 | US$ 0,033 · 1,5 passos · 48 mil tokens · 2/2 | US$ 0,040 · 3,0 passos · 78 mil tokens · 2/2 |
| `obsoletos` | US$ 0,028 · 1,0 passos · 36 mil tokens · 2/2 | US$ 0,036 · 1,0 passos · 40 mil tokens · 2/2 | US$ 0,038 · 2,0 passos · 59 mil tokens · 2/2 |
| `segredo-ci` | US$ 0,043 · 2,0 passos · 59 mil tokens · 2/2 | US$ 0,058 · 3,0 passos · 78 mil tokens · 2/2 | US$ 0,050 · 3,5 passos · 86 mil tokens · 2/2 |
| `webhooks-memoria` | US$ 0,046 · 3,0 passos · 71 mil tokens · 2/2 | US$ 0,048 · 3,0 passos · 74 mil tokens · 2/2 | US$ 0,035 · 2,0 passos · 58 mil tokens · 2/2 |
| `plugin-assinatura` | US$ 0,037 · 1,5 passos · 47 mil tokens · 2/2 | US$ 0,046 · 2,0 passos · 63 mil tokens · 2/2 | US$ 0,037 · 2,0 passos · 59 mil tokens · 2/2 |
| `mock-conector` | US$ 0,040 · 2,5 passos · 67 mil tokens · 2/2 | US$ 0,040 · 2,0 passos · 60 mil tokens · 2/2 | US$ 0,037 · 2,0 passos · 59 mil tokens · 2/2 |
| `traducao-velha` | US$ 0,030 · 1,0 passos · 36 mil tokens · 2/2 | US$ 0,043 · 2,0 passos · 50 mil tokens · 2/2 | US$ 0,038 · 2,0 passos · 49 mil tokens · 2/2 |
| `csv-excel` | US$ 0,025 · 1,0 passos · 35 mil tokens · 2/2 | US$ 0,034 · 1,5 passos · 49 mil tokens · 2/2 | US$ 0,034 · 1,5 passos · 49 mil tokens · 2/2 |
| **Todas** | US$ 0,033 · 1,6 passos · 48 mil tokens · 24/24 | US$ 0,041 · 1,9 passos · 55 mil tokens · 24/24 | US$ 0,039 · 2,3 passos · 61 mil tokens · 24/24 |

Modelo `claude-sonnet-5-5`, 72 rodadas.
