import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { validateJsonSchema } from '@vvpost/schemas'
import { resolveConnector } from '@vvpost/core/connectors/resolve'
import { load, ToolError, type McpTool, type ToolContext } from './tools'
import { safeRel } from './versions'

/**
 * generate_data: a massa de um campo do corpo, tirada do schema do catálogo. Parte de um valor de
 * exemplo (o corpo do endpoint, o example ou o default do schema, ou o seed), gera variações de borda
 * (vazio, curto, longo, letra no lugar de dígito, espaço, sem separador...) e marca cada uma como
 * válida ou não pelo próprio schema, nunca pelo que a API responde: a expectativa por classe é de quem
 * chama (expect).
 */

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const MAX_ROWS = 200

/** O schema do campo no caminho ("cep", "endereco.cep"), seguindo $ref locais e allOf de um item só. */
function fieldSchema(root: Obj, path: string[]): Obj | undefined {
  const deref = (s: unknown): Obj | undefined => {
    let cur = s
    for (let i = 0; i < 20 && isObj(cur) && typeof cur['$ref'] === 'string' && cur['$ref'].startsWith('#/'); i++) {
      cur = cur['$ref']
        .slice(2)
        .split('/')
        .reduce<unknown>((at, k) => (isObj(at) ? at[k.replace(/~1/g, '/').replace(/~0/g, '~')] : undefined), root)
    }
    return isObj(cur) ? cur : undefined
  }
  let at = deref(root)
  for (const key of path) {
    const props = at && isObj(at['properties']) ? at['properties'] : undefined
    at = deref(props?.[key])
    if (!at) return undefined
  }
  return at
}

const pick = (value: unknown, path: string[]): unknown => path.reduce<unknown>((at, k) => (isObj(at) ? at[k] : undefined), value)

/** Variações de um texto: as de formato (que o schema pode aceitar) e as de borda. */
function stringCandidates(seed: string, schema: Obj): [classe: string, value: string][] {
  const out: [string, string][] = [['exemplo', seed]]
  const bare = seed.replace(/[-.\s/]/g, '')
  if (bare !== seed) out.push(['sem-separador', bare])
  const digits = [...seed].map((c, i) => (/\d/.test(c) ? i : -1)).filter((i) => i >= 0)
  for (const [n, i] of digits.slice(-3).entries()) out.push([`digito-trocado-${n + 1}`, seed.slice(0, i) + String((Number(seed[i]) + 1 + n) % 10) + seed.slice(i + 1)])
  if (digits.length) out.push(['zeros', seed.replace(/\d/g, '0')])
  if (Array.isArray(schema['enum'])) for (const e of schema['enum']) if (typeof e === 'string') out.push([`enum-${e}`, e])
  out.push(['vazio', ''], ['curto', seed.slice(0, -1)], ['longo', `${seed}${seed.at(-1) ?? '0'}`])
  if (digits.length) out.push(['letra', seed.slice(0, digits[0]!) + 'A' + seed.slice(digits[0]! + 1)])
  out.push(['espaco-inicio', ` ${seed}`], ['espaco-fim', `${seed} `], ['maiusculas', seed.toUpperCase()], ['simbolo', `${seed}#`])
  const min = typeof schema['minLength'] === 'number' ? schema['minLength'] : undefined
  const max = typeof schema['maxLength'] === 'number' ? schema['maxLength'] : undefined
  if (min !== undefined && min > 0) out.push(['no-minimo', seed.padEnd(min, seed.at(-1) ?? 'a').slice(0, min)], ['abaixo-do-minimo', seed.slice(0, min - 1)])
  if (max !== undefined) out.push(['no-maximo', seed.padEnd(max, seed.at(-1) ?? 'a').slice(0, max)], ['acima-do-maximo', seed.padEnd(max + 1, seed.at(-1) ?? 'a')])
  return out
}

function numberCandidates(seed: number, schema: Obj): [string, number][] {
  const out: [string, number][] = [['exemplo', seed], ['zero', 0], ['negativo', -1], ['grande', 1e9]]
  if (schema['type'] === 'integer') out.push(['fracao', seed + 0.5])
  const { minimum: min, maximum: max } = schema
  if (typeof min === 'number') out.push(['no-minimo', min], ['abaixo-do-minimo', min - 1])
  if (typeof max === 'number') out.push(['no-maximo', max], ['acima-do-maximo', max + 1])
  return out
}

export const generateData: McpTool = {
  name: 'generate_data',
  title: 'Gerar massa de um campo pelo schema',
  description:
    'Massa de um campo do corpo pelo schema do catálogo: variações de borda (vazio, curto, longo, letra, espaço, sem separador) com valido pelo schema, nunca pela API. ' +
    'expect põe a coluna esperado por classe; file grava o CSV no projeto para o data de um cenário.',
  inputSchema: {
    type: 'object',
    required: ['connectorId', 'endpointId', 'field'],
    additionalProperties: false,
    properties: {
      connectorId: { type: 'string' },
      endpointId: { type: 'string' },
      field: { type: 'string', description: 'Caminho no corpo: "cep" ou "endereco.cep".' },
      seed: { description: 'Valor válido de partida, se o catálogo não tem exemplo.' },
      expect: { type: 'object', description: '{ valid, invalid }: o valor da coluna esperado (o status, por exemplo).' },
      file: { type: 'string', description: 'CSV no projeto, como massa/ceps.csv.' }
    }
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  async call(args, ctx: ToolContext) {
    const ws = await load(ctx)
    const connectorId = String(args['connectorId'])
    const endpointId = String(args['endpointId'])
    const path = String(args['field']).split('.').filter(Boolean)
    if (!ws.connectors.has(connectorId)) throw new ToolError(`conector "${connectorId}" não existe`, { code: 'NOT_FOUND', hint: `conectores: ${[...ws.connectors.keys()].join(', ')}` })
    const endpoint = resolveConnector(connectorId, ws.connectors).endpoints.find((e) => e.id === endpointId)
    if (!endpoint) throw new ToolError(`endpoint "${endpointId}" não existe em "${connectorId}"`, { code: 'NOT_FOUND' })
    if (!isObj(endpoint.bodySchema)) throw new ToolError(`"${endpointId}" não tem bodySchema: a massa sai do schema do corpo`, { code: 'VALIDATION' })
    const schema = fieldSchema(endpoint.bodySchema, path)
    if (!schema) throw new ToolError(`o campo "${path.join('.')}" não está no bodySchema de "${endpointId}"`, { code: 'VALIDATION' })
    const seed =
      args['seed'] ??
      pick(endpoint.body, path) ??
      schema['example'] ??
      (Array.isArray(schema['examples']) ? schema['examples'][0] : undefined) ??
      schema['default'] ??
      (Array.isArray(schema['enum']) ? schema['enum'][0] : undefined)
    const candidates: [string, unknown][] =
      typeof seed === 'string' ? stringCandidates(seed, schema) : typeof seed === 'number' ? numberCandidates(seed, schema) : []
    if (!candidates.length) throw new ToolError(`sem valor de exemplo para "${path.join('.')}"`, { code: 'VALIDATION', hint: 'mande seed com um valor válido' })
    // O schema do campo decide se a variação vale; um seed que nem ele aceita é erro de quem chamou.
    const { $defs: _d, ...own } = schema
    const check = { ...own, ...(isObj(endpoint.bodySchema['$defs']) && { $defs: endpoint.bodySchema['$defs'] }) }
    const field = path.at(-1)!
    const expect = isObj(args['expect']) ? args['expect'] : undefined
    const seen = new Set<string>()
    const rows: Record<string, string>[] = []
    for (const [classe, value] of candidates) {
      const key = JSON.stringify(value)
      if (seen.has(key) || rows.length >= MAX_ROWS) continue
      seen.add(key)
      const valid = validateJsonSchema(check, value).ok
      rows.push({
        [field]: typeof value === 'string' ? value : String(value),
        classe,
        valido: String(valid),
        ...(expect && { esperado: String(valid ? expect['valid'] : expect['invalid']) })
      })
    }
    if (rows[0]?.['valido'] !== 'true') throw new ToolError(`o valor de partida ${JSON.stringify(seed)} não passa no schema do campo`, { code: 'VALIDATION', hint: 'mande seed com um valor válido' })
    const columns = Object.keys(rows[0]!)
    const counts = { valid: rows.filter((r) => r['valido'] === 'true').length, invalid: rows.filter((r) => r['valido'] === 'false').length }
    if (typeof args['file'] === 'string') {
      const rel = safeRel(args['file'])
      const csv = [columns, ...rows.map((r) => columns.map((c) => r[c]!))].map((line) => line.map(csvCell).join(',')).join('\n')
      await mkdir(dirname(join(ctx.workspaceDir, rel)), { recursive: true })
      await writeFile(join(ctx.workspaceDir, rel), `${csv}\n`)
      return { file: rel.split('\\').join('/'), columns, rows: rows.length, ...counts, next: `upsertScenario com data: "${rel.split('\\').join('/')}" e {{${field}}} nos overrides` }
    }
    return { columns, rows, ...counts }
  }
}

const csvCell = (v: string) => (/[",\n\r;]|^\s|\s$/.test(v) || v === '' ? `"${v.replace(/"/g, '""')}"` : v)
