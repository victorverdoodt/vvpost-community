import { readdir, readFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import type { Connector } from '@vvpost/schemas'
import { findInCode } from './rename'
import { load, type ToolContext } from './tools'

/**
 * O que o edit_project aponta para revisar depois do lote, além do catálogo: o conector apagado que
 * ainda aparece em páginas do projeto e no código (o README que cita a transportadora que saiu), e as
 * páginas que citam os endpoints vizinhos de um endpoint novo (o guia que lista as rotas de pedidos).
 * Só leitura: o agente decide o que muda.
 */

type Op = Record<string, unknown>
const MAX_PAGES = 8
const MAX_LINES = 5

export interface Review {
  stillMentioned?: { connector: string; docs?: { file: string; lines: number[] }[]; catalog?: { file: string; lines: number[] }[]; code?: { file: string; lines: number[] }[]; moreInCode?: number }[]
  docsToReview?: { endpoint: string; pages: string[] }[]
  /** O contrato da API deste código mudou: os cenários contra a API local, que os testes unitários não cobrem. */
  runAgainstCode?: { connectors: string[]; how: string; untested?: string[]; waitingReview?: string[] }
  /** Quebras de contrato desde a última tag do Git que nenhuma página registra: o que vai na nota de versão. */
  breaking?: { since: string; changes: string[]; how: string }
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** As páginas .md e os arquivos do catálogo (.json ou .obk) do projeto, fora de pastas ocultas, com o texto. */
async function pages(dir: string): Promise<{ file: string; text: string }[]> {
  const out: { file: string; text: string }[] = []
  const walk = async (d: string, depth: number): Promise<void> => {
    if (depth > 6) return
    for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue
      const p = join(d, e.name)
      if (e.isDirectory()) await walk(p, depth + 1)
      else if (/\.(md|json|obk)$/.test(e.name)) out.push({ file: relative(dir, p).split(sep).join('/'), text: await readFile(p, 'utf8').catch(() => '') })
    }
  }
  await walk(dir, 0)
  return out.sort((a, b) => a.file.localeCompare(b.file))
}

const linesMatching = (text: string, re: RegExp) => text.split('\n').flatMap((line, n) => (re.test(line) ? [n + 1] : [])).slice(0, MAX_LINES)

/** `before` é o workspace antes do lote (o nome do conector apagado e os endpoints que já existiam). */
export async function reviewAfterBatch(ctx: ToolContext, before: { connectors: Map<string, Connector> }, ops: readonly Op[]): Promise<Review> {
  const review: Review = {}
  // O conector que saiu: deleteConnector, ou o deleteFlow de um conector guardado como fluxo-base. O que
  // só mudou de id (moveConnector, rename) não conta: o recibo do rename já diz onde o nome antigo ficou.
  const moved = new Set(ops.filter((o) => o['op'] === 'moveConnector').map((o) => o['id']))
  const removing = ops.some((o) => o['op'] === 'deleteConnector' || o['op'] === 'deleteFlow')
  const after = removing ? await load(ctx) : undefined
  const deleted = after ? [...before.connectors.values()].filter((c) => !after.connectors.has(c.id) && !moved.has(c.id)) : []
  const added = ops.flatMap((o) => {
    if (o['op'] !== 'upsertEndpoint' || typeof o['connectorId'] !== 'string') return []
    const e = o['endpoint'] as { id?: unknown; path?: unknown } | undefined
    const connector = before.connectors.get(o['connectorId'])
    if (!connector || typeof e?.id !== 'string' || connector.endpoints?.some((x) => x.id === e.id)) return []
    return [{ connector, id: e.id, path: typeof e.path === 'string' ? e.path : undefined }]
  })
  await contractTouched(ctx, ops, review)
  if (!deleted.length && !added.length) return review
  const all = await pages(ctx.workspaceDir)

  for (const c of deleted) {
    const terms = [...new Set([c.name, c.id].filter((t) => t.length >= 3))]
    const re = new RegExp(terms.map(escape).join('|'), 'i')
    const found = all.flatMap((p) => {
      const lines = linesMatching(p.text, re)
      return lines.length ? [{ file: p.file, lines }] : []
    })
    // Nas páginas e no catálogo (a descrição de um endpoint que ainda cita a integração que saiu).
    const docs = found.filter((h) => h.file.endsWith('.md'))
    const catalog = found.filter((h) => h.file.endsWith('.json') || h.file.endsWith('.obk'))
    const code = ctx.codeRepo ? await findInCode(ctx.codeRepo, ctx.workspaceDir, terms, 'i') : {}
    if (docs.length || catalog.length || code.inCode?.length) {
      ;(review.stillMentioned ??= []).push({
        connector: c.id,
        ...(docs.length && { docs: docs.slice(0, MAX_PAGES) }),
        ...(catalog.length && { catalog: catalog.slice(0, MAX_PAGES) }),
        ...(code.inCode?.length && { code: code.inCode.map((h) => ({ file: h.file, lines: h.lines.slice(0, MAX_LINES) })) }),
        ...(code.moreInCode && { moreInCode: code.moreInCode })
      })
    }
  }

  for (const e of added) {
    // Páginas que citam um endpoint vizinho (pela diretiva ou pelo caminho) e não citam o novo.
    const siblings = (e.connector.endpoints ?? []).flatMap((x) => [`{{> endpoint ${e.connector.id}/${x.id}}}`, ...(x.path.length > 1 ? [`\`${x.path}`, `${x.method} ${x.path}`] : [])])
    const mentionsNew = (t: string) => t.includes(`${e.connector.id}/${e.id}`) || (!!e.path && e.path.length > 1 && t.includes(e.path))
    const hits = all.filter((p) => p.file.endsWith('.md') && !mentionsNew(p.text) && siblings.some((s) => p.text.includes(s))).map((p) => p.file)
    if (hits.length) (review.docsToReview ??= []).push({ endpoint: `${e.connector.id}/${e.id}`, pages: hits.slice(0, MAX_PAGES) })
  }
  return review
}

const BREAKING_MAX = 8

/**
 * Quebra de contrato (endpoint que saiu, campo obrigatório novo, campo que sumiu da resposta, outro
 * Content-Type) desde a última tag do Git, quando nenhuma página tem a nota de versão: a quebra que não
 * entra na documentação pega o integrador de surpresa. {{> changes <tag>}} monta a nota pelo catálogo.
 */
async function breakingSinceTag(ctx: ToolContext, repo: string, review: Review): Promise<void> {
  const { execFile } = await import('node:child_process')
  const tag = await new Promise<string | undefined>((resolve) =>
    execFile('git', ['describe', '--tags', '--abbrev=0'], { cwd: repo }, (err, out) => resolve(err ? undefined : String(out).trim() || undefined))
  )
  if (!tag) return
  const { connectorsAtRef, connectorsOnDisk, contractChanges } = await import('@vvpost/core/docs/changes')
  const changes = contractChanges(await connectorsAtRef(repo, ctx.workspaceDir, tag), await connectorsOnDisk(ctx.workspaceDir)).filter((c) => c.breaking)
  if (!changes.length) return
  const all = await pages(ctx.workspaceDir)
  if (all.some((p) => p.file.endsWith('.md') && (p.text.includes('{{> changes') || /quebra de contrato|breaking change/i.test(p.text)))) return
  const fill = (c: (typeof changes)[number]) => c.detail.replace(/\{(\w+)\}/g, (_m, k: string) => String(c.vars?.[k] ?? ''))
  review.breaking = {
    since: tag,
    changes: changes.slice(0, BREAKING_MAX).map((c) => `${c.connector}${c.endpoint ? ` ${c.endpoint}` : ''}: ${fill(c)}`),
    how: `registre as quebras numa página (a nota de versão ou a visão geral): {{> changes ${tag}}} monta a tabela pelo catálogo, com as quebras separadas`
  }
}

const CONTRACT_OPS = new Set(['upsertEndpoint', 'upsertExample', 'deleteExample', 'setSchemaField', 'deprecateEndpoint', 'moveEndpoint', 'patchConnector', 'upsertFlow', 'patchFlow', 'upsertFlowNode', 'rename'])

/**
 * Um lote que mexe no contrato da API que o próprio repositório implementa pede os cenários contra a
 * API local: o teste unitário chama o handler direto e não vê o servidor HTTP (header duplicado,
 * Content-Type, status trocado no caminho).
 */
async function contractTouched(ctx: ToolContext, ops: readonly Op[], review: Review): Promise<void> {
  if (!ctx.codeRepo || !ops.some((o) => CONTRACT_OPS.has(String(o['op'])))) return
  await breakingSinceTag(ctx, ctx.codeRepo, review).catch(() => undefined)
  const [{ catalogEndpoints, ownConnectors, readCodeHttp }, { resolveConnector }] = await Promise.all([import('@vvpost/core/docs/code-http'), import('@vvpost/core/connectors/resolve')])
  const ws = await load(ctx)
  const http = await readCodeHttp(ctx.codeRepo, [ctx.workspaceDir])
  if (!http.routes.length) return
  const own = [...ownConnectors(http, catalogEndpoints(ws.connectors, (id) => resolveConnector(id, ws.connectors), () => ''))]
  if (!own.length) return
  const untested = untestedExamples(ops, own, (id) => resolveConnector(id, ws.connectors))
  // Sem cenário nenhum na API do repositório, e sem resposta nova que peça um: não há o que rodar (o pedido só
  // gastava uma chamada que voltava "nenhum cenário encontrado").
  const hasScenarios = own.some((id) => {
    try {
      return resolveConnector(id, ws.connectors).endpoints.some((e) => (e.scenarios ?? []).length > 0)
    } catch {
      return false
    }
  })
  if (!hasScenarios && !untested.length) return
  // Auth, destino ou credencial mudados pela IA: o execute_dry_run recusa até a pessoa revisar no app. Pedir para
  // rodar só gastava a chamada recusada (e o agente ia subir a API à mão).
  const { readReviewMarks } = await import('../project/review')
  const marks = await readReviewMarks(ctx.workspaceDir).catch(() => ({}) as Record<string, unknown>)
  const waiting = own.filter((id) => marks[id])
  if (waiting.length) {
    review.runAgainstCode = {
      connectors: own,
      ...(untested.length && { untested }),
      waitingReview: waiting,
      how: `${waiting.join(', ')} espera a revisão da pessoa no app (auth, destino ou credencial mudou): rodar os cenários, mesmo com startApi, fica para depois dela, e não suba a API à mão para conferir. ${untested.length ? 'Agora, um upsertScenario por resposta em untested (os overrides que levam ao status, asserção de status e { target: "body", operator: "matchesExample" }); ' : ''}diga à pessoa que os cenários rodam depois da revisão`
    }
    return
  }
  review.runAgainstCode = {
    connectors: own,
    ...(untested.length && { untested }),
    how: `rode os cenários contra a API do repositório antes de terminar: execute_dry_run { connectorId: "${own[0]}", environmentIds: [<ambiente>], startApi: true } sobe a API (npm start), roda e para; com a API já no ar, baseUrl: "http://localhost:<porta>". O teste unitário não passa pelo servidor HTTP; resposta ou header novo ganha asserção no cenário (headers.Content-Type, status)${untested.length ? '. Em untested, as respostas que mudaram sem cenário que chegue nelas: um upsertScenario por resposta (os overrides que levam a esse status, asserção de status e { target: "body", operator: "matchesExample" }, que confere o Content-Type e o schema do exemplo), antes de rodar' : ''}`
  }
}

const UNTESTED_MAX = 12

/**
 * As respostas que o lote mudou (upsertExample, os exemplos de um upsertEndpoint) e que nenhum cenário
 * do endpoint confere pelo status: rodar contra a API não pega o erro de uma resposta que nenhum
 * cenário provoca.
 */
function untestedExamples(ops: readonly Op[], own: readonly string[], resolve: (id: string) => { endpoints: { id: string; examples?: { status?: number; headers?: Record<string, string> }[]; scenarios?: { assertions?: { target?: string; expected?: unknown }[] }[] }[] }): string[] {
  const touched: { connectorId: string; endpointId: string; status: number; contentType?: string }[] = []
  const contentType = (h?: Record<string, string>) => Object.entries(h ?? {}).find(([k]) => k.toLowerCase() === 'content-type')?.[1]
  for (const o of ops) {
    const connectorId = String(o['connectorId'] ?? '')
    if (!own.includes(connectorId)) continue
    if (o['op'] === 'upsertExample') {
      const x = o['example'] as { status?: number; headers?: Record<string, string> } | undefined
      if (typeof x?.status === 'number') touched.push({ connectorId, endpointId: String(o['endpointId']), status: x.status, contentType: contentType(x.headers) })
    } else if (o['op'] === 'upsertEndpoint') {
      const e = o['endpoint'] as { id?: string; examples?: { status?: number; headers?: Record<string, string> }[] } | undefined
      for (const x of e?.examples ?? []) if (e?.id && typeof x.status === 'number') touched.push({ connectorId, endpointId: e.id, status: x.status, contentType: contentType(x.headers) })
    }
  }
  const out = new Set<string>()
  for (const t of touched) {
    let endpoint
    try {
      endpoint = resolve(t.connectorId).endpoints.find((e) => e.id === t.endpointId)
    } catch {
      continue
    }
    if (!endpoint) continue
    const covered = (endpoint.scenarios ?? []).some((sc) => (sc.assertions ?? []).some((a) => a.target === 'status' && Number(a.expected) === t.status))
    if (!covered) out.add(`${t.connectorId}/${t.endpointId} ${t.status}${t.contentType ? ` ${t.contentType}` : ''}`)
  }
  return [...out].slice(0, UNTESTED_MAX)
}
