**English** · [Português](README.pt-BR.md)

# @vvpost/open-backend

Open Backend (`.obk`): a backend's technical contract as text with one line per object, which a diff shows line by line
and which AI reads with fewer tokens. The package depends neither on VVPost nor on any library: VVPost is one of its
clients (`packages/core/src/open-backend`).

| Module | What it does |
| --- | --- |
| `notation.ts` | Contract notation (version 0): `parseOpenBackend` and `emitOpenBackend` |
| `document.ts` | Generic document (version 1): any JSON as `.obk`, lossless (`parseObDocument`, `emitObDocument`) |
| `types.ts` | TypeScript-style types over JSON Schema (`parseType`, `emitType`) |
| `model.ts` | The v0 notation model (`OpenBackend`, `ObConnector`, `ObEndpoint`, `ObObject`...) |
| `openapi.ts` | OpenAPI 3.x → Open Backend (`fromOpenApi`) |
| `i18n.ts` | Error messages in Portuguese; `setTranslator` changes the language |

It exports TypeScript directly: `@vvpost/open-backend` for the index and `@vvpost/open-backend/<module>` for each file.
It only imports itself (`test/core-boundary.test.ts` checks that), which lets the package become a repository of its own.

## The notation (version 0)

One line per object, children by two-space indentation. The same input always gives the same text, and the text reads
back to the same model.

```text
openbackend 0 shop
connector shop-api "Shop API" base={{SHOP_URL}}
  POST /orders createOrder "Creates an order"
    body NewOrder
    201 Order
schema Order {id: string, total: number>=0}
env staging SHOP_URL SHOP_API_KEY*
kind outbox "Outbox" {table: string}
queue orders.created "Order created" payload=json{...} producer->service:shop @src/queue.js:3
```

- First line: `openbackend <version> <name>`, with `k=value` options after the name (`strict=true`).
- `connector <id> "<name>"` and, inside it, one endpoint per line: `METHOD /path id "<name>"`. Endpoint children:
  `params`, `query`, `headers` and `body` with a type, and a status (`200`, `4XX`, `default`) with the response type.
- `schema <Name> <type>`: a schema cited by name (`{"$ref": "schema:Name"}`).
- `env <name> VAR VAR*`: the environment's variables; `*` marks a secret. Never the value.
- `kind <name> "<title>" <type>`: declares a new object kind with the schema of its attributes.
- Any other object: `<kind> <name> "<summary>"` followed by `k=value` attributes, `rel->kind:name` links and
  `@file:line` sources; `description "<text>"` on the line below, when there is one.
- Attribute values: text without spaces stays unquoted; the rest goes as JSON.

## Types

JSON Schema written in TypeScript style, lossless:

```text
{id: string, total: number>=0, status: "open"|"paid", note?: string|null "Note", items: Item[]}
```

`T[]` list, `A|B` union (with `null`: nullable), `"x"` literal, `{a: T, b?: T}` object (`?`: not required),
`string<date-time>` format, `string(1..80)` length, `number>=0<=10` bounds, `Name` cited schema and `any` anything. The
quoted text after the type is the description, and whatever the short form can't say goes in `json{...}` at the end.
Each meaning has a single spelling.

## The generic document (version 1)

Any JSON document (connector, flow, environment, configuration) as `.obk`, lossless:

```text
openbackend 1 shop-api
flow shop-api.cancelOrder "Cancels an order" extends=shop-api order=5
  node request "Request" type=request
    request method=POST url=/orders/{id}/cancellation body={"reason":"string"}
      bodySchema: {reason: string}
```

`id` and `name` go right after the head; text with line breaks becomes a block (`<field> |`); a list of objects in a
known field becomes one child per item, with the head in the singular (`nodes` → `node`); the JSON Schema in
`bodySchema` and `schema` becomes `<field>: <type>`; a large object becomes a child, and the rest goes on the line as
`field=value`. `parseObDocument(emitObDocument(d))` returns `d` (field order may change).

## Usage

```ts
import { emitOpenBackend, fromOpenApi, parseOpenBackend } from '@vvpost/open-backend'

const ob = fromOpenApi(spec, 'shop-api')
const text = emitOpenBackend(ob)
parseOpenBackend(text) // the same model
```

Read errors are `ObSyntaxError` (with `line`) and `TypeSyntaxError`. For messages in another language, register a
translator: the key is the Portuguese text, with `{variables}`.

```ts
import { setTranslator } from '@vvpost/open-backend'
setTranslator((key, vars) => translate(key, vars))
```
