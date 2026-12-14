import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { userInfo } from 'node:os'
import { join } from 'node:path'
import type { Connector, Endpoint, Scenario } from '@vvpost/schemas'
import type { LoadedWorkspace } from '../connectors/workspace'
import { t } from '../i18n'
import type { DriftItem } from './architecture'
import { normalizeRel, resolveWorkspaceFile } from './compose'

/**
 * Itens certificados: a página, o endpoint ou o cenário que uma pessoa leu e disse "está certo". O agente escreve o
 * rascunho; quem certifica é a pessoa, pelo app ou pelo `vvpost certify`, nunca pelo MCP. A certificação guarda o hash
 * do item naquele momento, então qualquer mudança depois (do agente, de outra pessoa, de um sync) aparece no lint como
 * `doc-certified-changed` até alguém revisar e certificar de novo.
 *
 * O arquivo fica no projeto e entra no Git: quem certificou e quando vai junto no PR e no histórico.
 */
export const CERTIFIED_FILE = 'vvpost.certified.json'

export type CertifiedKind = 'page' | 'endpoint' | 'scenario'

export interface Certification {
  /** Hash do item quando foi certificado (sha256, 16 caracteres em base64url). */
  hash: string
  /** Quem certificou: o nome do Git (user.name) ou o que a pessoa passou. */
  by: string
  /** Dia da certificação (AAAA-MM-DD). */
  at: string
}

export interface CertifiedRef {
  kind: CertifiedKind
  /** docs/x.md, <conector>/<endpoint> ou <conector>/<endpoint>/<cenário>. */
  id: string
  /** A chave no arquivo: "<kind>:<id>". */
  key: string
}

export type CertifiedState = 'certified' | 'changed' | 'missing'

export interface CertifiedStatus extends CertifiedRef {
  state: CertifiedState
  certification: Certification
  /** O arquivo do item, relativo ao projeto (a página ou o conector/fluxo do endpoint). */
  file?: string
}

const KINDS: readonly CertifiedKind[] = ['page', 'endpoint', 'scenario']

/**
 * Lê o que a pessoa escreveu: `docs/x.md` (qualquer .md do projeto), `<conector>/<endpoint>`,
 * `<conector>/<endpoint>/<cenário>` ou a chave com o tipo na frente (`page:`, `endpoint:`, `scenario:`).
 */
export function parseCertifiedRef(text: string): CertifiedRef | null {
  const raw = text.trim()
  const prefixed = /^(page|endpoint|scenario):(.+)$/.exec(raw)
  let kind: CertifiedKind
  let id = prefixed ? prefixed[2]!.trim() : raw
  if (prefixed) kind = prefixed[1] as CertifiedKind
  else if (/\.md$/i.test(id)) kind = 'page'
  else kind = id.split('/').length === 3 ? 'scenario' : 'endpoint'
  if (kind === 'page') {
    id = normalizeRel(id)
    if (!/\.md$/i.test(id) || id.startsWith('..')) return null
  } else {
    const parts = id.split('/')
    if (parts.length !== (kind === 'scenario' ? 3 : 2) || parts.some((p) => !p.trim())) return null
  }
  return { kind, id, key: `${kind}:${id}` }
}

function refOfKey(key: string): CertifiedRef | null {
  const ref = parseCertifiedRef(key)
  return ref && ref.key === key ? ref : null
}

/** JSON com as chaves em ordem e sem undefined: o mesmo item dá o mesmo hash em .obk ou em JSON. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((v) => (v === undefined ? 'null' : canonicalJson(v))).join(',')}]`
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

const digest = (text: string) => createHash('sha256').update(text).digest('base64url').slice(0, 16)

/** O texto da página sem diferença de fim de linha nem espaço no fim: salvar no Windows não tira a certificação. */
export const pageHash = (text: string): string => digest(text.replace(/\r\n?/g, '\n').replace(/\s+$/, ''))

/** O endpoint sem os cenários (cada cenário se certifica sozinho). */
export function endpointHash(endpoint: Endpoint): string {
  const { scenarios: _scenarios, ...rest } = endpoint
  return digest(canonicalJson(rest))
}

export const scenarioHash = (scenario: Scenario): string => digest(canonicalJson(scenario))

export interface CertifiedLoad {
  items: Record<string, Certification>
  /** O arquivo existe e não deu para ler: o lint avisa, e certificar não grava por cima. */
  issue?: string
}

export async function loadCertified(dir: string): Promise<CertifiedLoad> {
  let text: string
  try {
    text = await readFile(join(dir, CERTIFIED_FILE), 'utf8')
  } catch {
    return { items: {} }
  }
  try {
    const data = JSON.parse(text) as { items?: unknown }
    const items: Record<string, Certification> = {}
    if (!data || typeof data !== 'object' || !data.items || typeof data.items !== 'object') throw new Error('items')
    for (const [key, value] of Object.entries(data.items as Record<string, unknown>)) {
      const c = value as Partial<Certification> | null
      if (!refOfKey(key) || !c || typeof c.hash !== 'string' || typeof c.by !== 'string' || typeof c.at !== 'string') continue
      items[key] = { hash: c.hash, by: c.by, at: c.at }
    }
    return { items }
  } catch {
    return { items: {}, issue: t('{file} não é um JSON com items', { file: CERTIFIED_FILE }) }
  }
}

async function saveCertified(dir: string, items: Record<string, Certification>): Promise<void> {
  const sorted = Object.fromEntries(Object.entries(items).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
  await writeFile(join(dir, CERTIFIED_FILE), `${JSON.stringify({ version: 1, items: sorted }, null, 2)}\n`)
}

/** O conector do próprio projeto (o do Compartilhado ou de outro projeto se certifica lá). */
function ownConnector(ws: LoadedWorkspace, id: string): Connector | undefined {
  if (ws.shared?.has(id)) return undefined
  const file = ws.connectorFiles.get(id)
  if (!file || file.startsWith('../') || file.startsWith('shared:') || file.startsWith('project:')) return undefined
  return ws.unresolved?.get(id) ?? ws.connectors.get(id)
}

/** O hash de agora e o arquivo do item; null: o item não existe (mais) no projeto. */
export async function currentCertifiedHash(ws: LoadedWorkspace, ref: CertifiedRef): Promise<{ hash: string; file: string } | null> {
  if (ref.kind === 'page') {
    try {
      const text = await readFile(await resolveWorkspaceFile(ws.dir, ref.id), 'utf8')
      return { hash: pageHash(text), file: ref.id }
    } catch {
      return null
    }
  }
  const [connectorId, endpointId, scenarioId] = ref.id.split('/') as [string, string, string?]
  const connector = ownConnector(ws, connectorId)
  const endpoint = connector?.endpoints?.find((e) => e.id === endpointId)
  if (!endpoint) return null
  const file = ws.flowSources?.get(`${connectorId}/${endpointId}`) ?? ws.connectorFiles.get(connectorId)!
  if (ref.kind === 'endpoint') return { hash: endpointHash(endpoint), file }
  const scenario = endpoint.scenarios?.find((s) => s.id === scenarioId)
  return scenario ? { hash: scenarioHash(scenario), file } : null
}

/** O estado de cada item certificado do projeto, na ordem do arquivo. */
export async function certifiedStatuses(ws: LoadedWorkspace, loaded?: CertifiedLoad): Promise<CertifiedStatus[]> {
  const { items } = loaded ?? (await loadCertified(ws.dir))
  const out: CertifiedStatus[] = []
  for (const [key, certification] of Object.entries(items)) {
    const ref = refOfKey(key)!
    const now = await currentCertifiedHash(ws, ref)
    out.push({
      ...ref,
      certification,
      state: !now ? 'missing' : now.hash === certification.hash ? 'certified' : 'changed',
      ...(now && { file: now.file })
    })
  }
  return out
}

/** O estado de um item só: null quando ninguém o certificou. */
export async function certifiedStatus(ws: LoadedWorkspace, ref: CertifiedRef, loaded?: CertifiedLoad): Promise<CertifiedStatus | null> {
  const { items } = loaded ?? (await loadCertified(ws.dir))
  const certification = items[ref.key]
  if (!certification) return null
  const now = await currentCertifiedHash(ws, ref)
  return {
    ...ref,
    certification,
    state: !now ? 'missing' : now.hash === certification.hash ? 'certified' : 'changed',
    ...(now && { file: now.file })
  }
}

/** Quem certifica sem --by: o user.name do Git do projeto e, sem Git, o usuário do sistema. */
export function certifierName(dir: string): string {
  try {
    const name = execFileSync('git', ['config', 'user.name'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }).trim()
    if (name) return name
  } catch {
    // sem Git ou sem user.name
  }
  try {
    return userInfo().username
  } catch {
    return ''
  }
}

export interface CertifyInput {
  refs: readonly CertifiedRef[]
  by: string
  /** Dia de hoje (AAAA-MM-DD); os testes fixam. */
  at?: string
}

/**
 * Certifica os itens como estão agora (recertificar um item que mudou é o mesmo comando). Recusa o item que não existe
 * e não grava por cima de um arquivo que não deu para ler.
 */
export async function certify(ws: LoadedWorkspace, input: CertifyInput): Promise<CertifiedStatus[]> {
  const loaded = await loadCertified(ws.dir)
  if (loaded.issue) throw new Error(loaded.issue)
  const by = input.by.trim()
  if (!by) throw new Error(t('falta quem certifica (--by ou o user.name do Git)'))
  const at = input.at ?? new Date().toISOString().slice(0, 10)
  const items = { ...loaded.items }
  const done: CertifiedStatus[] = []
  for (const ref of input.refs) {
    const now = await currentCertifiedHash(ws, ref)
    if (!now) throw new Error(t('{ref} não existe no projeto; nada foi certificado', { ref: ref.id }))
    items[ref.key] = { hash: now.hash, by, at }
    done.push({ ...ref, certification: items[ref.key]!, state: 'certified', file: now.file })
  }
  await saveCertified(ws.dir, items)
  return done
}

/** Tira a certificação; devolve as chaves que de fato estavam lá. */
export async function uncertify(dir: string, refs: readonly CertifiedRef[]): Promise<string[]> {
  const loaded = await loadCertified(dir)
  if (loaded.issue) throw new Error(loaded.issue)
  const removed = refs.map((r) => r.key).filter((k) => k in loaded.items)
  if (!removed.length) return []
  const items = { ...loaded.items }
  for (const key of removed) delete items[key]
  await saveCertified(dir, items)
  return removed
}

/** A linha do endpoint (e depois dele, a do cenário) no arquivo, em JSON ou em .obk; sem achar, a primeira. */
async function itemLine(dir: string, file: string, id: string): Promise<number> {
  const lines = (await readFile(join(dir, file), 'utf8').catch(() => '')).split(/\r?\n/)
  const [, endpointId, scenarioId] = id.split('/') as [string, string, string?]
  const has = (line: string, name: string) => new RegExp(`(^|[^\\w-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\w-])`).test(line)
  let at = lines.findIndex((l) => has(l, endpointId))
  if (at >= 0 && scenarioId) {
    const next = lines.findIndex((l, i) => i > at && has(l, scenarioId))
    if (next >= 0) at = next
  }
  return at >= 0 ? at + 1 : 1
}

/** Achados do lint: o item certificado que mudou depois (`doc-certified-changed`) e o que não existe mais. */
export async function certifiedDrift(ws: LoadedWorkspace): Promise<DriftItem[]> {
  const loaded = await loadCertified(ws.dir)
  if (loaded.issue) return [{ code: 'doc-certified-changed', message: loaded.issue, file: CERTIFIED_FILE }]
  const out: DriftItem[] = []
  for (const s of await certifiedStatuses(ws, loaded)) {
    if (s.state === 'certified') continue
    const vars = { ref: s.id, by: s.certification.by, at: s.certification.at }
    if (s.state === 'changed') {
      out.push({
        code: 'doc-certified-changed',
        message: t('{ref} mudou depois da certificação de {by} em {at}', vars),
        hint: t('Revise a mudança (git log -p desde {at}) e certifique de novo: vvpost certify {ref}. Para deixar como rascunho: vvpost certify --remove {ref}.', vars),
        file: s.file!,
        line: s.kind === 'page' ? 1 : await itemLine(ws.dir, s.file!, s.id),
        label: s.key
      })
    } else {
      out.push({
        code: 'doc-certified-missing',
        message: t('{ref} não existe mais no projeto; a certificação de {by} em {at} ficou sem item', vars),
        hint: t('Tire a certificação: vvpost certify --remove {ref} (ou certifique o item com o nome novo).', vars),
        file: CERTIFIED_FILE,
        label: s.key
      })
    }
  }
  return out
}

export const CERTIFIED_KINDS = KINDS
