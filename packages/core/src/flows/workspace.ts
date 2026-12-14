import { readFileSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, normalize, relative, sep } from 'node:path'
import { SchemaId, validateFlow, type Connector, type Flow } from '@vvpost/schemas'
import type { FlowCatalog } from '../types'
import { recordWrite } from '../write-ledger'
import { findProjectFiles, retiredJsonMessage } from '../connectors/workspace'
import { isObkFile, isRetiredJson, newProjectFile, parseProjectFile, PROJECT_FILE_KINDS, projectFileText } from '../open-backend/files'
import { isSensitiveName } from '../secrets'
import { literalSecrets } from '../connectors/literal-secrets'
import { t } from '../i18n'

export const FLOW_SUFFIX = '.flow.vvpost.json'
const FLOW_OBK = '.flow.obk'
const FLOWS_DIR = 'flows'

/** Todo *.flow.vvpost.json do workspace (mesma busca dos conectores). Arquivo inválido vira issue. */
export async function loadFlows(dir: string): Promise<FlowCatalog> {
  const catalog: FlowCatalog = { dir, flows: [], issues: [] }
  const seen = new Map<string, string>()
  const retired: string[] = []
  const paths = await findProjectFiles(dir, PROJECT_FILE_KINDS.find((k) => k.kind === 'flow')!, catalog.issues, retired)
  if (retired.length) {
    catalog.retiredJson = retired
    catalog.issues.push({ file: retired[0]!, message: retiredJsonMessage(retired.length) })
  }
  for (const path of paths) {
    const file = relative(dir, path).split(sep).join('/')
    let doc: unknown
    try {
      // Leitura síncrona de propósito: com uma requisição por arquivo, um projeto tem centenas
      // de fluxos, e o readFile assíncrono (um salto pelo pool de threads por arquivo) leva ~10x
      // mais que ler todos de uma vez. Mil arquivos pequenos são poucos ms de bloqueio.
      doc = parseProjectFile(path, readFileSync(path, 'utf8'))
    } catch (err) {
      catalog.issues.push({ file, message: err instanceof SyntaxError && !isObkFile(path) ? t('JSON inválido ({message})', { message: err.message }) : (err as Error).message })
      continue
    }
    const result = validateFlow(doc)
    if (!result.ok) {
      for (const i of result.issues) catalog.issues.push({ file, message: `${i.path || '/'}: ${i.message}` })
      continue
    }
    const first = seen.get(result.value.id)
    if (first) {
      catalog.issues.push({ file, message: t('id "{id}" já usado em {first}; ignorado', { id: result.value.id, first }) })
      continue
    }
    seen.set(result.value.id, file)
    catalog.flows.push({ file, flow: result.value })
  }
  return catalog
}

/**
 * Valida e grava um fluxo. Sem `file`, cria flows/<id>.flow.vvpost.json; com `file`,
 * regrava esse arquivo, que precisa ser um *.flow.vvpost.json dentro do workspace.
 * Um id já usado por outro arquivo é recusado.
 */
export async function saveFlow(dir: string, flow: Flow, file?: string): Promise<{ file: string }> {
  const result = validateFlow(flow)
  if (!result.ok) {
    throw new Error(t('fluxo inválido: {x1}', { x1: result.issues.slice(0, 5).map((i) => `${i.path || '/'}: ${i.message}`).join('; ') }))
  }
  const target = file ?? newProjectFile(`${FLOWS_DIR}/${flow.id}${FLOW_SUFFIX}`)
  if (isRetiredJson(target)) throw new Error(t('{target} é JSON, que o VVPost não abre mais: converta o projeto para .obk (vvpost migrate --obk)', { target }))
  const clean = normalize(target)
  if (isAbsolute(target) || clean.startsWith('..') || !(clean.endsWith(FLOW_SUFFIX) || clean.endsWith(FLOW_OBK))) {
    throw new Error(t('caminho de fluxo inválido: {target}', { target }))
  }
  const rel = clean.split(sep).join('/')
  const existing = (await loadFlows(dir)).flows.find((f) => f.flow.id === flow.id)
  if (existing && existing.file !== rel) throw new Error(t('o id "{id}" já é do fluxo em {file}', { id: flow.id, file: existing.file }))
  const path = join(dir, clean)
  if (!file) {
    const taken = await readFile(path).then(() => true, () => false)
    if (taken) throw new Error(t('{rel} já existe', { rel }))
  }
  // "$schema" primeiro, como nos outros arquivos do workspace (autocomplete nos editores).
  const { $schema: _, ...rest } = result.value
  await mkdir(dirname(path), { recursive: true })
  // No .obk o $schema não vai: o tipo do arquivo já diz o que ele é.
  const text = isObkFile(clean) ? projectFileText(clean, rest) : `${JSON.stringify({ $schema: SchemaId.Flow, ...rest }, null, 2)}\n`
  recordWrite(path, text)
  await writeFile(path, text)
  return { file: rel }
}

/**
 * Credenciais digitadas direto no fluxo (Authorization: Bearer abc...), em vez de um {{NOME}} do
 * ambiente ou de um {{ $nodes... }}: nos headers dos nós e dos cenários e, numa base, nos mesmos
 * campos de um conector (auth, nó OAuth2, mTLS, headers). O arquivo vai para o Git. Devolve onde, sem o valor.
 */
export function literalFlowSecrets(flow: Flow): string[] {
  const found: string[] = []
  const headers = (where: string, h: Record<string, unknown> | undefined) => {
    for (const [name, value] of Object.entries(h ?? {})) {
      if (typeof value === 'string' && value.trim() && !value.includes('{{') && isSensitiveName(name)) found.push(`header ${name} ${where}`)
    }
  }
  for (const node of flow.nodes) {
    if (node.type === 'request') headers(t('do nó {name}', { name: node.name }), node.request.headers)
  }
  for (const s of flow.scenarios ?? []) {
    const h = s.overrides?.headers ?? undefined
    headers(t('do cenário {name}', { name: s.name }), rejectsAuth(s) ? Object.fromEntries(Object.entries(h ?? {}).filter(([, v]) => !isPlaceholderCredential(v))) : h)
  }
  const oauth2 = flow.nodes.find((n) => n.type === 'oauth2')
  const d = flow.defaults
  if (d || oauth2) {
    const auth = d?.auth ?? (oauth2?.type === 'oauth2' ? oauth2.oauth2 : undefined)
    const base = { id: flow.id, name: flow.name, version: '0.0.0', config: { ...(auth && { auth }), ...(d?.tls && { tls: d.tls }), ...(d?.headers && { headers: d.headers }) } }
    found.push(...literalSecrets(base as Connector).map((field) => t('{field} da base', { field })))
  }
  return found
}

/**
 * O cenário que confere a recusa da auth (status 401 ou 403): o token errado de propósito ("Bearer invalido") não é
 * credencial. Benchmark de 14/12, mudar-auth: o teste do 401 voltava recusado em 3 de 4 rodadas.
 */
function rejectsAuth(s: { assertions?: readonly unknown[] }): boolean {
  return (s.assertions ?? []).some((a) => {
    const x = a as { target?: unknown; operator?: unknown; expected?: unknown }
    return x.target === 'status' && (x.operator === undefined || x.operator === 'equals') && (x.expected === 401 || x.expected === 403 || x.expected === '401' || x.expected === '403')
  })
}

/** Valor que não tem como ser uma chave: só letras, hífen ou sublinhado, até 24, sem dígito (invalido, token-errado, xxx). */
function isPlaceholderCredential(value: unknown): boolean {
  if (typeof value !== 'string') return false
  const token = value.trim().replace(/^(bearer|basic|token|apikey)\s+/i, '')
  return /^[\p{L}_-]{0,24}$/u.test(token)
}

/**
 * Os fluxos comuns do catálogo: sem os fluxos-base e os de requisição, que o workspace já tem como
 * os conectores e endpoints que eles são (`flowSources` de loadWorkspace).
 */
export function plainFlows(catalog: FlowCatalog, flowSources: ReadonlyMap<string, string> | undefined): FlowCatalog['flows'] {
  const compiled = new Set(flowSources?.values())
  return catalog.flows.filter((f) => !compiled.has(f.file))
}
