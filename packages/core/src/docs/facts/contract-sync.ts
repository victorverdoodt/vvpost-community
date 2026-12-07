// Sem node:*: o CLI (vvpost backend init | sync) e o MCP gravam o contrato do mesmo jeito.
import type { BackendContract, BackendObject } from '@vvpost/schemas'
import type { BackendFact } from '../backend-facts'
import { factAttributes } from './contract'
import { CONTRACT_OBK } from './contract-format'

/**
 * O `vvpost backend init | sync`: o contrato do backend (facts/contract.ts) atualizado a partir do código. O init grava
 * o que o código tem hoje como `origin: extracted`; o sync atualiza os objetos extraídos (atributos e lugar), acrescenta
 * os novos dos tipos que o contrato já tem, renomeia o que mudou de nome no mesmo arquivo e aponta o que sumiu. O que
 * uma pessoa ou um agente escreveu (`origin: declared`, summary, description, links...) nunca é reescrito.
 */

/** Os tipos que o init grava por padrão: sem rotas e chamadas (o catálogo), dependências, migrations e colunas. */
export const CONTRACT_DEFAULT_SKIP = new Set(['route', 'call', 'dependency', 'migration', 'column', 'path'])

export interface ContractSyncChange {
  change: 'added' | 'updated' | 'renamed' | 'stale'
  kind: string
  name: string
  /** O nome antigo, na renomeação. */
  from?: string
  file?: string
}

export interface ContractSyncResult {
  /** O contrato de cada arquivo depois do sync (o caminho como veio). */
  files: { file: string; contract: BackendContract }[]
  changes: ContractSyncChange[]
}

/** Os atributos de um fato do código para o contrato: os do tipo, ou o detalhe solto. */
function extractedAttributes(f: BackendFact): Record<string, unknown> | undefined {
  const a = factAttributes(f)
  if (Object.keys(a).length) return a
  return f.detail ? { detail: f.detail } : undefined
}

function extractedObject(f: BackendFact, base?: BackendObject): BackendObject {
  const attributes = extractedAttributes(f)
  const { attributes: _a, source: _s, origin: _o, ...kept } = base ?? {}
  // O contrato só aceita caminho relativo dentro do repositório: um fato de fora dele (absoluto ou com "..") fica sem
  // source em vez de gravar um contrato que o próprio VVPost recusa na leitura.
  const valid = !!f.file && !/^([/\\]|[A-Za-z]:)/.test(f.file) && !/(^|[/\\])\.\.([/\\]|$)/.test(f.file)
  return { ...kept, ...(attributes && { attributes }), ...(valid && { source: [{ file: f.file, line: f.line }] }), origin: 'extracted' }
}

const sortObject = <T>(o: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)))

/**
 * O init: um contrato novo com os fatos do código (sem os que `skip` tira), todos `origin: extracted`. `kinds`
 * restringe aos tipos pedidos.
 */
export function initContract(facts: readonly BackendFact[], options: { kinds?: readonly string[]; schema?: string } = {}): BackendContract {
  const objects: Record<string, Record<string, BackendObject>> = {}
  for (const f of facts) {
    if (f.dev || f.origin) continue
    if (options.kinds?.length ? !options.kinds.includes(f.kind) : CONTRACT_DEFAULT_SKIP.has(f.kind)) continue
    const list = (objects[f.kind] ??= {})
    if (!list[f.name]) list[f.name] = extractedObject(f)
  }
  return {
    ...(options.schema && { $schema: options.schema }),
    objects: sortObject(Object.fromEntries(Object.entries(objects).map(([k, v]) => [k, sortObject(v)])))
  }
}

/**
 * O sync: cada objeto `origin: extracted` com os atributos e o lugar de agora; o novo do código, dos tipos que o
 * contrato já tem (ou de `kinds`), entra em `target` (o primeiro arquivo, o contrato.obk); o que sumiu e tem um
 * fato novo do mesmo tipo no mesmo arquivo vira renomeação; o resto que sumiu fica e volta como `stale`.
 */
export function syncContract(
  files: readonly { file: string; contract: BackendContract }[],
  facts: readonly BackendFact[],
  /** `reads`: se alguma fonte carregada lê o tipo no arquivo; o objeto extraído que nenhuma lê não é dado como sumido. */
  options: { kinds?: readonly string[]; reads?: (kind: string, file: string) => boolean } = {}
): ContractSyncResult {
  const out = files.map((f) => ({ file: f.file, contract: structuredClone(f.contract) as BackendContract }))
  const changes: ContractSyncChange[] = []
  const code = new Map<string, BackendFact>()
  for (const f of facts) if (!f.dev && !f.origin && !code.has(`${f.kind}:${f.name}`)) code.set(`${f.kind}:${f.name}`, f)
  const declared = new Map<string, { file: number; object: BackendObject }>()
  out.forEach((f, i) => {
    for (const [kind, list] of Object.entries(f.contract.objects ?? {})) for (const [name, object] of Object.entries(list)) if (!declared.has(`${kind}:${name}`)) declared.set(`${kind}:${name}`, { file: i, object })
  })
  const kinds = new Set(options.kinds?.length ? options.kinds : [...declared.keys()].map((k) => k.slice(0, k.indexOf(':'))))
  const fresh = [...code.values()].filter((f) => kinds.has(f.kind) && !declared.has(`${f.kind}:${f.name}`))
  const taken = new Set<BackendFact>()
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

  for (const [key, { file, object }] of declared) {
    const at = key.indexOf(':')
    const kind = key.slice(0, at)
    const name = key.slice(at + 1)
    if (object.origin !== 'extracted' || object.ignore) continue
    const from = object.source?.[0]?.file
    if (options.reads && from && !options.reads(kind, from)) continue
    const list = out[file]!.contract.objects![kind]!
    const now = code.get(key)
    if (now) {
      const next = extractedObject(now, object)
      if (!same(next, object)) {
        list[name] = next
        changes.push({ change: 'updated', kind, name, file: out[file]!.file })
      }
      continue
    }
    // Renomeado: um fato novo do mesmo tipo no arquivo onde o objeto estava.
    const was = object.source?.[0]?.file
    const candidates = was ? fresh.filter((f) => f.kind === kind && f.file === was && !taken.has(f)) : []
    if (candidates.length === 1) {
      const f = candidates[0]!
      taken.add(f)
      delete list[name]
      list[f.name] = extractedObject(f, object)
      out[file]!.contract.objects![kind] = sortObject(list)
      changes.push({ change: 'renamed', kind, name: f.name, from: name, file: out[file]!.file })
      continue
    }
    changes.push({ change: 'stale', kind, name, file: out[file]!.file })
  }

  const added = fresh.filter((f) => !taken.has(f))
  if (added.length) {
    if (!out.length) out.push({ file: CONTRACT_OBK, contract: {} })
    const target = out[0]!.contract
    const objects = (target.objects ??= {})
    for (const f of added) {
      ;(objects[f.kind] ??= {})[f.name] = extractedObject(f)
      changes.push({ change: 'added', kind: f.kind, name: f.name, file: out[0]!.file })
    }
    target.objects = sortObject(Object.fromEntries(Object.entries(objects).map(([k, v]) => [k, sortObject(v)])))
  }
  return { files: out, changes }
}
