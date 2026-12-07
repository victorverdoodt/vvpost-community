// Sem node:*: o app, o CLI e o MCP fundem o contrato com o código do mesmo jeito; a leitura dos arquivos fica em docs.ts.
import { validateBackendContract, validateJsonSchema, type BackendContract, type BackendKind, type BackendObject } from '@vvpost/schemas'
import type { BackendFact } from '../backend-facts'
import type { DriftItem } from '../architecture'
import { parseIntegrationDetail } from './integrations'
import { parseScheduleDetail, scheduleDetail } from './schedules'
import { factKey, type RepoFacts } from './read'
import { CONTRACT_OBK, parseContractText } from './contract-format'

/**
 * O contrato do backend (contrato.obk ou vvpost.backend.json, e backend/*.obk ou *.backend.json): os objetos que a documentação cita como
 * `<tipo>:<nome>`, escritos por uma pessoa ou um agente, ou gravados a partir do código (origin: extracted). Fundido
 * com o que os extratores acham no código, dá o modelo efetivo que a citação, o lint, a cobertura e as diretivas leem:
 * o escrito vence, o extraído preenche o que o contrato não diz, `ignore` tira do modelo.
 */

/** Um arquivo de contrato: o caminho relativo à raiz do repositório e o texto. */
export interface ContractFile {
  file: string
  text: string
}

export interface ContractObject {
  kind: string
  name: string
  object: BackendObject
  file: string
  line: number
}

export interface LoadedContract {
  objects: Map<string, ContractObject>
  /** Os tipos que o projeto declara em `kinds`, e os que só aparecem em `objects`. */
  kinds: string[]
  titles: Record<string, string>
  /** O JSON Schema dos attributes de cada tipo declarado (no contrato ou pela fonte de um plugin). */
  schemas: Record<string, Record<string, unknown>>
  strict: boolean
  files: string[]
  /** O arquivo que não dá para ler: JSON inválido, fora do esquema, objeto repetido entre arquivos. */
  problems: { file: string; line?: number; message: string }[]
}

/** O tipo que sabe ir do detalhe do fato aos attributes do contrato e voltar. */
interface AttributeCodec {
  fromDetail(detail: string | undefined): Record<string, unknown>
  toDetail(attributes: Record<string, unknown>): string | undefined
  /** Os attributes com o tipo errado (o esquema do contrato não conhece os tipos embutidos). */
  check(attributes: Record<string, unknown>): string[]
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined)
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x) : typeof v === 'string' && v ? [v] : [])
const expectString = (a: Record<string, unknown>, key: string) => (a[key] !== undefined && typeof a[key] !== 'string' ? [`${key} precisa ser texto`] : [])

/** A citação de outro objeto (`job:X`) no alvo vira o nome, como o extrator escreve. */
const bareTarget = (v: string | undefined) => v?.replace(/^job:/, '')

export const ATTRIBUTE_CODECS: Record<string, AttributeCodec> = {
  integration: {
    fromDetail(detail) {
      const { tech, bases } = parseIntegrationDetail(detail)
      return { ...(tech && { technology: tech }), ...(bases.length && { base: bases }) }
    },
    toDetail(a) {
      const tech = str(a['technology'])
      const bases = strings(a['base'])
      return tech || bases.length ? `${tech ?? ''}${bases.length ? ` · ${bases.join(', ')}` : ''}` : undefined
    },
    check: (a) => [...expectString(a, 'technology'), ...(a['base'] !== undefined && !strings(a['base']).length && a['base'] !== '' && !(Array.isArray(a['base']) && !a['base'].length) ? ['base precisa ser uma lista de textos'] : [])]
  },
  schedule: {
    fromDetail(detail) {
      const s = parseScheduleDetail(detail)
      return { ...(s.expr && { expression: s.expr }), ...(s.tz && { timezone: s.tz }), ...(s.target && { target: s.target }) }
    },
    toDetail(a) {
      const expr = str(a['expression'])
      if (!expr) return undefined
      const tz = str(a['timezone'])
      const target = bareTarget(str(a['target']))
      return scheduleDetail({ expr, ...(tz && { tz }), ...(target && { target }) })
    },
    check: (a) => [...expectString(a, 'expression'), ...expectString(a, 'timezone'), ...expectString(a, 'target')]
  }
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A linha da chave `"nome":` dentro do bloco `"tipo":` de `objects`, para o achado e a citação apontarem para ela. */
function objectLine(text: string, kind: string, name: string): number {
  // No .obk, a linha que começa pelo tipo e pelo nome (entre aspas quando tem espaço).
  if (/^\uFEFF?openbackend\s/.test(text)) {
    const nomes = [`${kind} ${name}`, `${kind} ${JSON.stringify(name)}`]
    const i = text.split('\n').findIndex((l) => nomes.some((n) => l === n || l.startsWith(`${n} `)))
    return i < 0 ? 1 : i + 1
  }
  const objects = text.search(/"objects"\s*:/)
  const from = objects < 0 ? 0 : objects
  const k = new RegExp(`"${escapeRe(kind)}"\\s*:`).exec(text.slice(from))
  const start = k ? from + k.index : from
  const n = new RegExp(`"${escapeRe(JSON.stringify(name).slice(1, -1))}"\\s*:`).exec(text.slice(start))
  return text.slice(0, n ? start + n.index : start).split('\n').length
}

/**
 * Lê e valida os arquivos do contrato; um objeto repetido entre arquivos fica com o primeiro. `extraKinds` são os tipos
 * que as fontes de fatos dos plugins trazem (FactSource.kindSchemas); o contrato do projeto pode sobrescrever.
 */
export function loadContract(files: readonly ContractFile[], extraKinds: Readonly<Record<string, BackendKind>> = {}): LoadedContract {
  const out: LoadedContract = { objects: new Map(), kinds: [], titles: {}, schemas: {}, strict: false, files: [], problems: [] }
  const kinds = new Set<string>()
  const define = (kind: string, def: BackendKind) => {
    kinds.add(kind)
    if (def.title) out.titles[kind] = def.title
    if (def.attributes) out.schemas[kind] = def.attributes
  }
  for (const [kind, def] of Object.entries(extraKinds)) define(kind, def)
  for (const { file, text } of files) {
    let data: unknown
    try {
      data = parseContractText(file, text)
    } catch (e) {
      out.problems.push({ file, message: (e as Error).message })
      continue
    }
    const result = validateBackendContract(data)
    if (!result.ok) {
      for (const i of result.issues.slice(0, 20)) out.problems.push({ file, message: `${i.path || '/'}: ${i.message}` })
      continue
    }
    out.files.push(file)
    const contract: BackendContract = result.value
    if (contract.strict) out.strict = true
    for (const [kind, def] of Object.entries(contract.kinds ?? {})) define(kind, def)
    for (const [kind, list] of Object.entries(contract.objects ?? {})) {
      kinds.add(kind)
      for (const [name, object] of Object.entries(list)) {
        const key = `${kind}:${name}`
        const line = objectLine(text, kind, name)
        const first = out.objects.get(key)
        if (first) {
          out.problems.push({ file, line, message: `${key} já está em ${first.file}:${first.line}` })
          continue
        }
        const wrong = object.attributes ? (ATTRIBUTE_CODECS[kind]?.check(object.attributes) ?? []) : []
        for (const w of wrong) out.problems.push({ file, line, message: `${key}: ${w}` })
        out.objects.set(key, { kind, name, object, file, line })
      }
    }
  }
  // Os attributes contra o esquema do tipo (o do contrato ou o do plugin), depois de ler todos os arquivos.
  for (const c of out.objects.values()) {
    const schema = out.schemas[c.kind]
    if (!schema || !c.object.attributes) continue
    const result = validateJsonSchema(schema, c.object.attributes)
    if (!result.ok) for (const i of result.issues.slice(0, 5)) out.problems.push({ file: c.file, line: c.line, message: `${c.kind}:${c.name}: attributes${i.path}: ${i.message}` })
  }
  out.kinds = [...kinds]
  return out
}

/** O detalhe de um tipo sem codec: os attributes em uma linha (`tabela: outbox · fila: pedidos`). */
const genericDetail = (a: Record<string, unknown>): string | undefined => {
  // O detalhe solto que o init grava para os tipos sem atributos próprios.
  if (Object.keys(a).length === 1 && typeof a['detail'] === 'string') return a['detail']
  const parts = Object.entries(a)
    .filter(([, v]) => v !== undefined && v !== null && v !== '' && typeof v !== 'object' || Array.isArray(v))
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : String(v)}`)
  return parts.length ? parts.join(' · ') : undefined
}
/** O detalhe de um fato para as tabelas: o que a fonte escreveu, ou os attributes em uma linha. */
export const factDetail = (f: Pick<BackendFact, 'kind' | 'detail' | 'attributes'>): string | undefined => f.detail ?? (f.attributes ? detailOf(f.kind, f.attributes) : undefined)
const detailOf = (kind: string, a: Record<string, unknown>) => (ATTRIBUTE_CODECS[kind] ? ATTRIBUTE_CODECS[kind].toDetail(a) : genericDetail(a))

const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Os attributes de um fato do código: os do detalhe, para os tipos que sabem ler o detalhe. */
export const factAttributes = (f: Pick<BackendFact, 'kind' | 'detail' | 'attributes'>): Record<string, unknown> => f.attributes ?? ATTRIBUTE_CODECS[f.kind]?.fromDetail(f.detail) ?? {}

export interface ContractDrift {
  code: 'backend-invalid' | 'backend-stale' | 'backend-drift' | 'backend-undeclared' | 'backend-link-missing'
  file: string
  line?: number
  label?: string
  message: string
  hint?: string
}

/**
 * O modelo efetivo: os fatos do código fundidos com o contrato, e os achados (o objeto extraído que sumiu do código,
 * o atributo extraído que mudou, o que o código tem e o contrato estrito não declara). Os arquivos do contrato são
 * relativos à raiz do repositório, como os fatos.
 */
export function mergeContract(
  code: RepoFacts,
  contract: LoadedContract,
  /** O outro lado de uma ligação que não é fato do backend (connector:x): true, false, ou undefined quando não sabe. */
  known: (kind: string, name: string) => boolean | undefined = () => undefined,
  /**
   * Se alguma fonte carregada lê esse tipo nesse arquivo. O objeto extraído que nenhuma fonte lê (o extrator do
   * ecossistema não está instalado) não é dado como sumido: não há como saber. Sem a função, todos.
   */
  reads?: (kind: string, file: string) => boolean
): { facts: RepoFacts; drift: ContractDrift[] } {
  const drift: ContractDrift[] = contract.problems.map((p) => ({ code: 'backend-invalid', file: p.file, ...(p.line && { line: p.line }), message: p.message, hint: 'Corrija o arquivo: até lá, o contrato fica de fora e vale o que o código tem.' }))
  const extraKinds = contract.kinds.filter((k) => !(code.kinds ?? []).includes(k))
  if (!contract.objects.size && !contract.files.length && !extraKinds.length && !code.facts.some((f) => f.links?.length)) return { facts: Object.keys(contract.titles).length ? { ...code, titles: { ...code.titles, ...contract.titles } } : code, drift }
  const facts: BackendFact[] = []
  const byName = new Map<string, BackendFact>()
  const push = (f: BackendFact) => {
    byName.set(factKey(f), f)
    facts.push(f)
  }
  for (const f of code.facts) {
    const c = contract.objects.get(factKey(f))
    if (!c) {
      push(f)
      if (contract.strict && !f.dev && (f.kind !== 'dependency')) drift.push({ code: 'backend-undeclared', file: f.file, line: f.line, label: factKey(f), message: `${factKey(f)} está no código e não no contrato`, hint: `Declare em ${contract.files[0] ?? CONTRACT_OBK} (uma linha ${f.kind} ${f.name}), ou marque com ignore=true.` })
      continue
    }
    if (c.object.ignore) continue
    const extracted = factAttributes(f)
    const declared = c.object.attributes ?? {}
    const attributes = { ...extracted, ...declared }
    if (c.object.origin === 'extracted') {
      const changed = Object.keys(declared).filter((k) => k in extracted && !sameValue(declared[k], extracted[k]))
      if (changed.length)
        drift.push({
          code: 'backend-drift',
          file: c.file,
          line: c.line,
          label: factKey(f),
          message: `${factKey(f)}: ${changed.map((k) => `${k} no contrato é ${JSON.stringify(declared[k])}, no código ${JSON.stringify(extracted[k])}`).join('; ')}`,
          hint: `Atualize o contrato com o que o código diz, ou troque origin para "declared" se o contrato é que está certo (${f.file}:${f.line}).`
        })
    }
    const detail = (c.object.attributes ? detailOf(f.kind, attributes) : undefined) ?? f.detail
    const links = [...(f.links ?? []), ...(c.object.links ?? [])]
    push({
      ...f,
      ...(detail && { detail }),
      ...(Object.keys(attributes).length && { attributes }),
      ...(c.object.summary && { summary: c.object.summary }),
      ...(links.length && { links }),
      origin: c.object.origin ?? 'declared'
    })
  }
  for (const c of contract.objects.values()) {
    const key = `${c.kind}:${c.name}`
    if (c.object.ignore || byName.has(key) || code.byName.has(key)) continue
    const attributes = c.object.attributes ?? {}
    const detail = detailOf(c.kind, attributes)
    const source = c.object.source?.[0]
    const stale = c.object.origin === 'extracted' && !!source && (!reads || reads(c.kind, source.file))
    if (stale)
      drift.push({ code: 'backend-stale', file: c.file, line: c.line, label: key, message: `${key} veio do código (${source!.file}), que não o tem mais`, hint: 'Tire o objeto do contrato, renomeie para o nome novo, ou troque origin para "declared" se ele existe fora do código.' })
    // O lugar é o do código (o source que o objeto guarda), nunca o do contrato: a página cita o código. Só o objeto
    // declarado sem código fica com o arquivo do contrato, que as páginas mostram sem caminho (codeWhere).
    push({
      kind: c.kind,
      name: c.name,
      file: source?.file ?? c.file,
      line: source ? (source.line ?? 1) : c.line,
      ...(detail && { detail }),
      ...(Object.keys(attributes).length && { attributes }),
      ...(c.object.summary && { summary: c.object.summary }),
      ...(c.object.links?.length && { links: c.object.links }),
      ...(c.object.source?.length && { source: c.object.source }),
      contract: { file: c.file, line: c.line },
      origin: c.object.origin ?? 'declared',
      ...(stale && { stale: true as const })
    })
  }
  // A ligação com um objeto que não existe: o tipo do outro lado tem fatos (ou o chamador sabe) e o nome não está lá.
  const kindsWithFacts = new Set(facts.map((f) => f.kind))
  for (const f of facts) {
    if (!f.links?.length) continue
    const c = contract.objects.get(factKey(f))
    for (const l of f.links) {
      const at = l.to.indexOf(':')
      const kind = l.to.slice(0, at)
      const name = l.to.slice(at + 1)
      const exists = kindsWithFacts.has(kind) ? byName.has(`${kind}:${name}`) : known(kind, name)
      if (exists === false)
        drift.push({ code: 'backend-link-missing', file: c?.file ?? f.file, line: c?.line ?? f.line, label: factKey(f), message: `${factKey(f)} liga (${l.rel}) a ${l.to}, que não existe`, hint: `Corrija o nome em links, ou declare ${l.to} no contrato.` })
    }
  }
  const kinds = [...new Set([...(code.kinds ?? []), ...contract.kinds])]
  const titles = { ...code.titles, ...contract.titles }
  return { facts: { ...code, facts, byName, ...(kinds.length && { kinds }), ...(Object.keys(titles).length && { titles }) }, drift }
}

/** Os achados do contrato como achados do lint, com o arquivo relativo ao workspace. */
export function contractDriftItems(drift: readonly ContractDrift[], fromRoot: (file: string) => string): DriftItem[] {
  return drift.map((d) => ({ code: d.code, message: d.message, ...(d.hint && { hint: d.hint }), file: fromRoot(d.file), ...(d.line && { line: d.line }), ...(d.label && { label: d.label }) }))
}
