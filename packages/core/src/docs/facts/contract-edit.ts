// Sem node:*: o MCP (edit_project) e o app editam o contrato do mesmo jeito; ler e gravar os arquivos fica com quem chama.
import { validateBackendContract, type BackendContract, type BackendLink, type BackendObject, type BackendSource } from '@vvpost/schemas'
import { CONTRACT_OBK, contractText, parseContractText } from './contract-format'

/**
 * A edição do contrato do backend (contrato.obk e backend/*.obk) por objeto: criar ou mudar, renomear e tirar, sem
 * reescrever o arquivo à mão. Cada objeto fica no arquivo em que já está; o novo vai para o arquivo que já tem o tipo
 * dele, ou para o contrato.obk. O texto gravado é o do formato do arquivo (contract-format.ts), então o que o lote não
 * tocou volta igual.
 */

export interface ContractDraftFile {
  file: string
  contract: BackendContract
  dirty: boolean
  op: number
}

export interface ContractDraft {
  files: ContractDraftFile[]
  /** Arquivo que não dá para ler: com ele, a edição do contrato é recusada (gravar por cima perderia o que ele tem). */
  invalid?: string
}

export type BackendObjectOp =
  | {
      op: 'upsertBackend'
      kind: string
      name: string
      summary?: string | null
      description?: string | null
      /** Junta com os atributos que o objeto tem; um atributo `null` sai. */
      attributes?: Record<string, unknown>
      /** Troca a lista inteira. */
      links?: BackendLink[]
      /** Acrescenta à lista (o que já está fica). */
      addLinks?: BackendLink[]
      removeLinks?: BackendLink[]
      source?: BackendSource[]
      origin?: 'extracted' | 'declared'
      status?: 'active' | 'planned' | 'deprecated' | null
      owner?: string | null
      tags?: string[] | null
      ignore?: boolean | null
      /** O arquivo do objeto novo (contrato.obk ou backend/<nome>.obk). */
      file?: string
      /** Cria mesmo com o nome de um objeto de outro tipo. */
      create?: boolean
    }
  | { op: 'renameBackend'; kind: string; name: string; newName: string }
  | { op: 'deleteBackend'; kind: string; name: string }

export const BACKEND_OBJECT_OPS: ReadonlySet<string> = new Set(['upsertBackend', 'renameBackend', 'deleteBackend'])

export class ContractEditError extends Error {}

/** O rascunho dos arquivos do contrato como estão no disco. */
export function contractDraft(files: readonly { file: string; text: string }[]): ContractDraft {
  const draft: ContractDraft = { files: [] }
  for (const f of files) {
    try {
      const data = parseContractText(f.file, f.text)
      const r = validateBackendContract(data)
      if (!r.ok) throw new Error(r.issues.map((i) => `${i.path || '/'}: ${i.message}`).join('; '))
      draft.files.push({ file: f.file, contract: r.value, dirty: false, op: -1 })
    } catch (e) {
      draft.invalid ??= `${f.file}: ${(e as Error).message}`
    }
  }
  return draft
}

const ref = (kind: string, name: string) => `${kind}:${name}`
const sameLink = (a: BackendLink, b: BackendLink) => a.rel === b.rel && a.to === b.to

function find(draft: ContractDraft, kind: string, name: string): { file: ContractDraftFile; object: BackendObject } | null {
  for (const file of draft.files) {
    const object = file.contract.objects?.[kind]?.[name]
    if (object) return { file, object }
  }
  return null
}

function text(v: unknown, what: string): string {
  if (typeof v !== 'string' || !v.trim()) throw new ContractEditError(`${what} precisa ser um texto não vazio`)
  return v
}

function links(v: unknown, what: string): BackendLink[] {
  if (!Array.isArray(v) || v.some((l) => !l || typeof l.rel !== 'string' || !l.rel || typeof l.to !== 'string' || !/^[^:\s]+:.+/.test(l.to)))
    throw new ContractEditError(`${what} precisa ser uma lista de { rel, to }, com to no formato tipo:nome`)
  return v.map((l) => ({ rel: l.rel, to: l.to }))
}

function touch(file: ContractDraftFile, op: number) {
  file.dirty = true
  file.op = op
}

function fileFor(draft: ContractDraft, kind: string, wanted: string | undefined): ContractDraftFile {
  if (wanted !== undefined && !/^(contrato\.obk|backend\/[\w.-]+\.obk)$/.test(wanted)) throw new ContractEditError('file precisa ser contrato.obk ou backend/<nome>.obk')
  const target = wanted ?? draft.files.find((f) => f.contract.objects?.[kind])?.file ?? CONTRACT_OBK
  let file = draft.files.find((f) => f.file === target)
  if (!file) {
    file = { file: target, contract: {}, dirty: false, op: -1 }
    draft.files.push(file)
  }
  return file
}

/** Aplica uma op ao rascunho. Lança ContractEditError com o que está errado; devolve os avisos. */
export function applyBackendObjectOp(draft: ContractDraft, op: BackendObjectOp, i: number): string[] {
  if (draft.invalid) throw new ContractEditError(`${draft.invalid}; corrija o arquivo antes de editar o contrato`)
  const kind = text(op.kind, 'kind')
  const name = text(op.name, 'name')
  if (/\s/.test(kind) || kind.includes(':')) throw new ContractEditError('kind não pode ter espaço nem dois-pontos')
  const warnings: string[] = []
  if (op.op === 'deleteBackend') {
    const at = find(draft, kind, name)
    if (!at) throw new ContractEditError(`${ref(kind, name)} não está no contrato`)
    delete at.file.contract.objects![kind]![name]
    if (!Object.keys(at.file.contract.objects![kind]!).length) delete at.file.contract.objects![kind]
    touch(at.file, i)
    const users = draft.files.flatMap((f) => Object.entries(f.contract.objects ?? {}).flatMap(([k, os]) => Object.entries(os).filter(([, o]) => o.links?.some((l) => l.to === ref(kind, name))).map(([n]) => ref(k, n))))
    if (users.length) warnings.push(`${ref(kind, name)} saiu, e ainda há ligação para ele em ${users.slice(0, 5).join(', ')}`)
    return warnings
  }
  if (op.op === 'renameBackend') {
    const newName = text(op.newName, 'newName')
    const at = find(draft, kind, name)
    if (!at) throw new ContractEditError(`${ref(kind, name)} não está no contrato`)
    if (find(draft, kind, newName)) throw new ContractEditError(`${ref(kind, newName)} já existe no contrato`)
    const objects = at.file.contract.objects![kind]!
    // O nome novo no mesmo lugar da ordem: o diff do arquivo fica só na linha do objeto.
    at.file.contract.objects![kind] = Object.fromEntries(Object.entries(objects).map(([n, o]) => (n === name ? [newName, o] : [n, o])))
    touch(at.file, i)
    // As ligações para ele acompanham o nome novo.
    for (const f of draft.files) {
      for (const os of Object.values(f.contract.objects ?? {})) {
        for (const o of Object.values(os)) {
          if (!o.links?.some((l) => l.to === ref(kind, name))) continue
          o.links = o.links.map((l) => (l.to === ref(kind, name) ? { ...l, to: ref(kind, newName) } : l))
          touch(f, i)
        }
      }
    }
    return warnings
  }
  if (op.op !== 'upsertBackend') throw new ContractEditError(`op desconhecida: ${(op as { op: string }).op}`)
  let at = find(draft, kind, name)
  if (!at) {
    // limpa3 (07/12, E-grandes): o agente mandou kind "mutation" para o objeto operation:"mutation x"; o upsert criava
    // outro objeto, de um tipo que o contrato nem tinha, e respondia ok. Agora recusa e aponta o que existe.
    if (op.create !== true) {
      const all = draft.files.flatMap((f) => Object.entries(f.contract.objects ?? {}).flatMap(([k, os]) => Object.keys(os).map((n) => ({ k, n }))))
      const same = all.filter(({ n }) => n === name || n === `${kind} ${name}` || n.endsWith(` ${name}`) || name.endsWith(` ${n}`))
      if (same.length)
        throw new ContractEditError(`${ref(kind, name)} não está no contrato, e ${same.slice(0, 3).map(({ k, n }) => ref(k, /\s/.test(n) ? `"${n}"` : n)).join(', ')} tem esse nome: use o kind e o name dele, ou create: true para criar outro`)
    }
    const kinds = [...new Set(draft.files.flatMap((f) => Object.keys(f.contract.objects ?? {})))]
    warnings.push(`criou ${ref(kind, name)}, que não estava no contrato${kinds.length && !kinds.includes(kind) ? `, com um tipo novo (o contrato tinha ${kinds.join(', ')})` : ''}`)
    const file = fileFor(draft, kind, op.file)
    file.contract.objects ??= {}
    file.contract.objects[kind] ??= {}
    file.contract.objects[kind]![name] = { origin: 'declared' }
    at = { file, object: file.contract.objects[kind]![name]! }
  } else if (op.file !== undefined && op.file !== at.file.file) warnings.push(`${ref(kind, name)} já está em ${at.file.file}; file foi ignorado`)
  const o = at.object
  const setOrDrop = <K extends keyof BackendObject>(key: K, value: BackendObject[K] | null | undefined) => {
    if (value === undefined) return
    if (value === null) delete o[key]
    else o[key] = value as BackendObject[K]
  }
  if (op.summary !== undefined) setOrDrop('summary', op.summary === null ? null : text(op.summary, 'summary'))
  if (op.description !== undefined) setOrDrop('description', op.description === null ? null : text(op.description, 'description'))
  if (op.attributes !== undefined) {
    if (!op.attributes || typeof op.attributes !== 'object' || Array.isArray(op.attributes)) throw new ContractEditError('attributes precisa ser um objeto')
    const merged = { ...(o.attributes ?? {}) }
    for (const [k, v] of Object.entries(op.attributes)) {
      if (v === null) delete merged[k]
      else merged[k] = v
    }
    if (Object.keys(merged).length) o.attributes = merged
    else delete o.attributes
  }
  if (op.links !== undefined) o.links = links(op.links, 'links')
  if (op.addLinks !== undefined) for (const l of links(op.addLinks, 'addLinks')) if (!(o.links ?? []).some((x) => sameLink(x, l))) o.links = [...(o.links ?? []), l]
  if (op.removeLinks !== undefined) {
    const tirar = links(op.removeLinks, 'removeLinks')
    o.links = (o.links ?? []).filter((x) => !tirar.some((l) => sameLink(x, l)))
  }
  if (o.links && !o.links.length) delete o.links
  if (op.source !== undefined) {
    if (!Array.isArray(op.source) || op.source.some((s) => !s || typeof s.file !== 'string' || !s.file || (s.line !== undefined && !(Number.isInteger(s.line) && s.line > 0))))
      throw new ContractEditError('source precisa ser uma lista de { file, line }')
    if (op.source.length) o.source = op.source.map((s) => ({ file: s.file, ...(s.line !== undefined && { line: s.line }) }))
    else delete o.source
  }
  if (op.origin !== undefined) {
    if (op.origin !== 'extracted' && op.origin !== 'declared') throw new ContractEditError('origin é extracted ou declared')
    o.origin = op.origin
  }
  setOrDrop('status', op.status)
  setOrDrop('owner', op.owner)
  setOrDrop('tags', op.tags)
  setOrDrop('ignore', op.ignore)
  for (const l of o.links ?? []) {
    const at2 = l.to.indexOf(':')
    const [k, n] = [l.to.slice(0, at2), l.to.slice(at2 + 1).replace(/^"(.*)"$/, '$1')]
    if (draft.files.some((f) => f.contract.objects?.[k]) && !find(draft, k, n)) warnings.push(`${ref(kind, name)} liga (${l.rel}) a ${l.to}, que não está no contrato`)
  }
  touch(at.file, i)
  return warnings
}

/** Os arquivos que o lote mudou, no formato de cada um, e os erros do esquema (o lote inteiro não grava com erro). */
export function contractChanges(draft: ContractDraft): { changes: { file: string; text: string; op: number }[]; errors: { op: number; message: string }[] } {
  const changes: { file: string; text: string; op: number }[] = []
  const errors: { op: number; message: string }[] = []
  for (const f of draft.files) {
    if (!f.dirty) continue
    const r = validateBackendContract(f.contract)
    if (!r.ok) {
      errors.push({ op: f.op, message: `${f.file} inválido: ${r.issues.map((i) => `${i.path || '/'}: ${i.message}`).join('; ')}` })
      continue
    }
    changes.push({ file: f.file, text: contractText(f.file, f.contract), op: f.op })
  }
  return { changes, errors }
}
