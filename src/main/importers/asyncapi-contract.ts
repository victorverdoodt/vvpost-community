import type { BackendObject } from '@vvpost/schemas'
import { isAsyncApi, parseAsyncApi, type Obj } from './asyncapi'
import { t } from '../i18n'

/**
 * AsyncAPI 2.x e 3.0 para o contrato do backend (etapa 6 do contrato): os canais, as mensagens e os payloads que a spec
 * descreve viram objetos `declared` no contrato.obk, nos mesmos tipos que os extratores leem do código, para o
 * `{{> events}}`, a citação, a cobertura e o C4 enxergarem a fila de outro time ou o tópico que nenhum código do
 * repositório mostra. O import de AsyncAPI para o catálogo (importers/asyncapi.ts) segue à parte: ele vira endpoints do
 * plugin Kafka para chamar o canal; este documenta.
 *
 * - operação `send` (a aplicação publica): `publish <endereço>`, com o protocolo e a primeira mensagem no detalhe;
 * - operação `receive` (consome): `queue <endereço>`;
 * - cada mensagem: `message <Nome>`, publicada no endereço do canal;
 * - o payload com `properties`: `message-schema <Nome>`, com os campos (nome, tipo e se é opcional).
 *
 * Todos levam `tags=asyncapi`: o import seguinte atualiza só esses, e o escrito à mão fica.
 */

export const ASYNCAPI_TAG = 'asyncapi'

export interface AsyncApiContractObject {
  kind: 'publish' | 'queue' | 'message' | 'message-schema'
  name: string
  object: BackendObject
}

export interface AsyncApiContract {
  title: string
  objects: AsyncApiContractObject[]
  warnings: string[]
}

const isObject = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
/** Nome que se cita como `tipo:nome`: sem espaço nem crase. */
const citable = (name: string) => !/[\s`]/.test(name)

/** O tipo de um campo do payload no formato que o extrator grava (o `jsonType` do `vvpost docs asyncapi` lê de volta). */
function fieldType(schema: unknown, resolve: (v: unknown) => unknown, depth = 0): string | undefined {
  const ref = isObject(schema) && typeof schema['$ref'] === 'string' ? schema['$ref'].split('/').pop() : undefined
  const s = resolve(schema)
  if (!isObject(s) || depth > 4) return ref
  const type = Array.isArray(s['type']) ? s['type'].find((x) => x !== 'null') : s['type']
  if (type === 'array') {
    const inner = fieldType(s['items'], resolve, depth + 1)
    return inner ? `${inner}[]` : 'object[]' // i18n-ignore
  }
  if (type === 'string') return s['format'] === 'uuid' ? 'Guid' : s['format'] === 'date-time' ? 'DateTime' : s['format'] === 'date' ? 'DateOnly' : 'string' // i18n-ignore
  if (type === 'integer') return 'int'
  if (type === 'number') return 'double'
  if (type === 'boolean') return 'bool'
  return ref ?? (typeof type === 'string' ? type : undefined)
}

export function asyncApiContract(data: unknown, file: string): AsyncApiContract {
  if (!isAsyncApi(data)) throw new Error(t('não é uma spec AsyncAPI 2.x nem 3.0'))
  const { title, ops, resolve } = parseAsyncApi(data, file)
  const objects = new Map<string, AsyncApiContractObject>()
  const warnings: string[] = []
  const put = (kind: AsyncApiContractObject['kind'], name: string, object: Omit<BackendObject, 'origin' | 'tags'>) => {
    if (!citable(name)) {
      warnings.push(t('{kind} "{name}" ficou de fora: o nome tem espaço', { kind, name }))
      return
    }
    const key = `${kind}:${name}`
    if (objects.has(key)) return
    objects.set(key, { kind, name, object: { ...object, origin: 'declared', tags: [ASYNCAPI_TAG] } })
  }
  for (const op of ops) {
    const protocol = op.protocols.filter(Boolean).join('/') || 'AsyncAPI'
    const names = op.messages.map((m) => str(m['name']) ?? str(m['title'])).filter((n): n is string => !!n)
    const summary = op.summary ?? op.description
    if (op.action === 'send')
      put('publish', op.address, { ...(summary && { summary }), attributes: { detail: `${protocol}${names[0] ? `, mensagem ${names[0]}` : ''}` } })
    else put('queue', op.address, { ...(summary && { summary }), attributes: { detail: protocol } })
    for (const m of op.messages) {
      const name = str(m['name']) ?? str(m['title'])
      if (!name) continue
      const msgSummary = str(m['summary']) ?? str(m['title'])
      put('message', name, { ...(msgSummary && msgSummary !== name && { summary: msgSummary }), ...(str(m['description']) && { description: str(m['description'])! }), attributes: { detail: `publicada em ${op.address}` } }) // i18n-ignore
      const payload = resolve(m['payload'])
      if (!isObject(payload) || !isObject(payload['properties'])) continue
      const required = new Set(Array.isArray(payload['required']) ? payload['required'].filter((x): x is string => typeof x === 'string') : [])
      const fields = Object.entries(payload['properties']).map(([field, schema]) => {
        const type = fieldType(schema, resolve)
        return { name: field, ...(type && { type }), ...(!required.has(field) && { optional: true }) }
      })
      put('message-schema', name, { attributes: { detail: JSON.stringify(fields) } })
    }
  }
  if (!ops.length) warnings.push(t('a spec não tem operações.'))
  return { title, objects: [...objects.values()], warnings }
}
