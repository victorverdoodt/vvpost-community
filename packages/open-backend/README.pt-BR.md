[English](README.md) · **Português**

# @vvpost/open-backend

Open Backend (`.obk`): o contrato técnico de um backend num texto de uma linha por objeto, que um diff mostra linha a
linha e que a IA lê com menos tokens. O pacote não depende do VVPost nem de nenhuma biblioteca: o VVPost é um cliente
dele (`packages/core/src/open-backend`).

| Módulo | O que faz |
| --- | --- |
| `notation.ts` | Notação do contrato (versão 0): `parseOpenBackend` e `emitOpenBackend` |
| `document.ts` | Documento genérico (versão 1): qualquer JSON em `.obk`, sem perda (`parseObDocument`, `emitObDocument`) |
| `types.ts` | Tipos em estilo TypeScript sobre JSON Schema (`parseType`, `emitType`) |
| `model.ts` | O modelo da notação v0 (`OpenBackend`, `ObConnector`, `ObEndpoint`, `ObObject`...) |
| `openapi.ts` | OpenAPI 3.x → Open Backend (`fromOpenApi`) |
| `i18n.ts` | Mensagens de erro em português; `setTranslator` troca o idioma |

Exporta TypeScript direto: `@vvpost/open-backend` para o índice e `@vvpost/open-backend/<módulo>` para cada arquivo.
Só importa ele mesmo (`test/core-boundary.test.ts` confere), o que deixa o pacote virar um repositório próprio.

## A notação (versão 0)

Uma linha por objeto, filhos por indentação de dois espaços. A mesma entrada dá sempre o mesmo texto, e o texto volta
ao mesmo modelo.

```text
openbackend 0 loja
connector loja-api "Loja API" base={{LOJA_URL}}
  POST /pedidos criarPedido "Cria um pedido"
    body NovoPedido
    201 Pedido
schema Pedido {id: string, total: number>=0}
env homolog LOJA_URL LOJA_API_KEY*
kind outbox "Outbox" {table: string}
queue pedidos.criados "Pedido criado" payload=json{...} producer->service:loja @src/fila.js:3
```

- Primeira linha: `openbackend <versão> <nome>`, com opções `k=valor` depois do nome (`strict=true`).
- `connector <id> "<nome>"` e, dentro, um endpoint por linha: `MÉTODO /caminho id "<nome>"`. Filhos do endpoint:
  `params`, `query`, `headers` e `body` com um tipo, e um status (`200`, `4XX`, `default`) com o tipo da resposta.
- `schema <Nome> <tipo>`: schema citado por nome (`{"$ref": "schema:Nome"}`).
- `env <nome> VAR VAR*`: as variáveis do ambiente; `*` marca segredo. Nunca o valor.
- `kind <nome> "<título>" <tipo>`: declara um tipo de objeto novo com o schema dos atributos.
- Qualquer outro objeto: `<tipo> <nome> "<resumo>"` seguido de atributos `k=valor`, ligações `rel->tipo:nome` e fontes
  `@arquivo:linha`; `description "<texto>"` na linha de baixo, quando houver.
- Valor de atributo: texto sem espaço fica sem aspas; o resto vai em JSON.

## Os tipos

JSON Schema escrito no estilo TypeScript, sem perda:

```text
{id: string, total: number>=0, status: "aberto"|"pago", obs?: string|null "Observação", itens: Item[]}
```

`T[]` lista, `A|B` união (com `null`: anulável), `"x"` literal, `{a: T, b?: T}` objeto (`?`: não obrigatório),
`string<date-time>` formato, `string(1..80)` tamanho, `number>=0<=10` limites, `Nome` schema citado e `any` qualquer
coisa. O texto entre aspas depois do tipo é a descrição, e o que a forma curta não diz vai em `json{...}` no fim. Cada
significado tem uma escrita só.

## O documento genérico (versão 1)

Qualquer documento JSON (conector, fluxo, ambiente, configuração) em `.obk`, sem perda:

```text
openbackend 1 loja-api
flow loja-api.cancelarPedido "Cancela um pedido" extends=loja-api order=5
  node request "Request" type=request
    request method=POST url=/pedidos/{id}/cancelamento body={"motivo":"string"}
      bodySchema: {motivo: string}
```

`id` e `name` vão logo depois da cabeça; texto com quebra de linha vira bloco (`<campo> |`); lista de objetos de um campo
conhecido vira um filho por item, com a cabeça no singular (`nodes` → `node`); JSON Schema de `bodySchema` e `schema`
vira `<campo>: <tipo>`; objeto grande vira filho, e o resto vai na linha como `campo=valor`.
`parseObDocument(emitObDocument(d))` devolve `d` (a ordem dos campos pode mudar).

## Uso

```ts
import { emitOpenBackend, fromOpenApi, parseOpenBackend } from '@vvpost/open-backend'

const ob = fromOpenApi(spec, 'loja-api')
const texto = emitOpenBackend(ob)
parseOpenBackend(texto) // o mesmo modelo
```

Os erros de leitura são `ObSyntaxError` (com `line`) e `TypeSyntaxError`. Para mensagens em outro idioma, registre um
tradutor: a chave é o texto em português, com `{variáveis}`.

```ts
import { setTranslator } from '@vvpost/open-backend'
setTranslator((chave, vars) => traduzir(chave, vars))
```
