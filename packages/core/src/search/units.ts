// Sem node:*: as unidades saem do texto das páginas e do workspace já carregado.
import type { Connector, Endpoint } from '@vvpost/schemas'
import type { LoadedWorkspace } from '../connectors/workspace'
import type { BackendFact } from '../docs/backend-facts'
import { sectionRanges } from '../docs/compose'
import { headerList, pageHeader } from '../docs/page-header'
import type { Field } from './bm25'

/**
 * O que a busca devolve: uma seção de página (`docs/pedidos.md#cancelamento`) ou um objeto do catálogo
 * (`endpoint:loja/criar-pedido`, `schema:Endereco`, `connector:loja`, `flow:checkout`). Cada unidade diz por que
 * chaves os outros a citam (keys) e quem ela cita (refs): é o grafo do mapa.
 */
export type UnitKind = 'section' | 'endpoint' | 'schema' | 'connector' | 'flow' | 'fact'

export interface Unit {
  id: string
  kind: UnitKind
  /** O título como o leitor vê: a seção com as de cima (`Pedidos › Cancelamento`), `POST /pedidos · Criar pedido`. */
  title: string
  file: string
  /** Linha do título da seção (a partir de 1). */
  line?: number
  fields: Record<Field, string>
  /** O texto de onde sai o trecho de cada resultado. */
  text: string
  keys: string[]
  refs: string[]
  /** Substituído: o id do sucessor (ou a URL), ou '' quando a página só diz que saiu. */
  supersededBy?: string
  /** Chaves que esta unidade diz substituir (`substitui:` no cabeçalho da página). */
  supersedes?: string[]
}

const SUPERSEDED_STATUS = /^(substitu[ií]d[ao]|superseded|obsolet[ao]|deprecated|revogad[ao]|descontinuad[ao])\b/i

/** A rota normalizada para casar citações: método em maiúsculas e parâmetros como {}. */
export const routeKey = (method: string, path: string): string => `route:${method.toUpperCase()} ${normPath(path)}`
export const pathKey = (path: string): string => `path:${normPath(path)}`
const normPath = (p: string) => `/${p.replace(/^\/+|\/+$/g, '')}`.replace(/\{[^}]*\}|:[A-Za-z_]\w*|<[^>]*>/g, '{}').toLowerCase()

const DIRECTIVE = /\{\{>\s*(endpoint|connector|request|include|schema|query|facts)\s+([^\s}]+)[^}]*\}\}/g
const LINK = /\]\(([^)\s#]*\.md)?(#[^)\s]+)?\)/g
const CODE_SPAN = /`([^`\n]{2,120})`/g
const ROUTE = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\/\S*)$/i

/** As seções de uma página (e o texto antes do primeiro título), cada uma com o próprio texto. */
export function pageUnits(file: string, markdown: string): Unit[] {
  const text = markdown.replace(/\r\n?/g, '\n')
  const header = pageHeader(text)
  const lines = text.split('\n')
  if (header) for (let i = header.start - 1; i < header.end; i++) lines[i] = ''
  const sections = sectionRanges(lines.join('\n'))
  // O título da página: o `# Título`, o `title:` do cabeçalho (Hugo, Docusaurus, MkDocs) ou o nome do arquivo.
  const page = sections.find((s) => s.level === 1)?.title ?? header?.fields['title'] ?? file.split('/').pop()!.replace(/\.md$/i, '')
  const dir = file.includes('/') ? file.slice(0, file.lastIndexOf('/') + 1) : ''
  const resolveFile = (rel: string) => {
    const parts = `${dir}${rel}`.split('/')
    const out: string[] = []
    for (const p of parts) p === '..' ? out.pop() : p !== '.' && out.push(p)
    return out.join('/')
  }

  const refsOf = (body: string): string[] => {
    const refs = new Set<string>()
    for (const m of body.matchAll(DIRECTIVE)) {
      const [kind, arg] = [m[1]!, m[2]!]
      if (kind === 'endpoint' || kind === 'request') refs.add(`endpoint:${arg.split('/').slice(0, 2).join('/')}`)
      else if (kind === 'connector') refs.add(`connector:${arg}`)
      else if (kind === 'include') refs.add(arg.includes('#') ? `section:${resolveFile(arg.split('#')[0]!)}#${arg.split('#')[1]}` : `page:${resolveFile(arg)}`)
      else refs.add(`${kind}:${arg}`)
    }
    for (const m of body.matchAll(LINK)) {
      const target = m[1] ? resolveFile(m[1]) : file
      refs.add(m[2] ? `section:${target}#${m[2].slice(1)}` : `page:${target}`)
    }
    for (const m of body.matchAll(CODE_SPAN)) {
      const code = m[1]!.trim()
      const r = ROUTE.exec(code)
      if (r) refs.add(routeKey(r[1]!, r[2]!))
      else if (code.startsWith('/') && !/\s/.test(code)) refs.add(pathKey(code))
      else if (/^[A-Za-z_][\w.-]*$/.test(code)) refs.add(`name:${code}`)
      // A citação de um fato do código (`table:pedidos`, `config:Smtp:Host`), como o validate a confere.
      else if (/^[a-z]+:\S+$/.test(code)) refs.add(code)
    }
    return [...refs]
  }

  const units: Unit[] = []
  const clean = (body: string) => body.replace(DIRECTIVE, ' ').replace(/<!--[\s\S]*?-->/g, ' ')
  const first = sections[0]?.start ?? lines.length
  const preamble = lines.slice(0, first).join('\n')
  const pageKeys = [`page:${file}`, ...(header?.fields['id'] ? [`id:${header.fields['id']}`] : [])]
  const affects = headerList(header?.fields['affects'])
  const status = header?.fields['status'] ?? ''
  const supersedes = headerList(header?.fields['supersedes']).map((s) => (/\.md$/i.test(s) ? `page:${resolveFile(s)}` : `id:${s}`))
  const pageMeta = (u: Unit, top: boolean): Unit => ({
    ...u,
    ...(top && { keys: [...u.keys, ...pageKeys], refs: [...u.refs, ...affects] }),
    ...(top && supersedes.length && { supersedes }),
    ...(top && SUPERSEDED_STATUS.test(status) && { supersededBy: '' })
  })
  if (preamble.trim() || !sections.length) {
    units.push(
      pageMeta({ id: file, kind: 'section', title: page, file, line: 1, fields: { title: page, ids: file, body: clean(preamble) }, text: preamble, keys: [], refs: refsOf(preamble) }, true)
    )
  }
  const trail: { level: number; title: string }[] = []
  sections.forEach((s, i) => {
    while (trail.length && trail[trail.length - 1]!.level >= s.level) trail.pop()
    const parents = trail.map((t) => t.title)
    trail.push({ level: s.level, title: s.title })
    const body = lines.slice(s.start + 1, s.body).join('\n')
    const crumbs = [...(s.level > 1 && !parents.length && page !== s.title ? [page] : []), ...parents, s.title]
    const top = i === 0 && !units.length
    units.push(
      pageMeta(
        {
          id: `${file}#${s.id}`,
          kind: 'section',
          title: crumbs.join(' › '),
          file,
          line: s.start + 1,
          fields: { title: s.title, ids: `${file} ${parents.join(' ')}`, body: clean(body) },
          text: body,
          keys: [`section:${file}#${s.id}`],
          // Um título que é um nome (`## pedidos`, `## expirar-pedidos`) descreve o fato do código de mesmo nome.
          refs: [...refsOf(body), ...(/^`?[A-Za-z_][\w.:-]*`?$/.test(s.title) ? [`name:${s.title.replace(/`/g, '')}`] : [])]
        },
        top
      )
    )
  })
  return units
}

/** Os nomes de propriedade, os enums e as descrições de um JSON Schema, e os schemas compartilhados que ele cita. */
function schemaText(schema: unknown, out: { ids: string[]; body: string[]; refs: Set<string> }, depth = 0): void {
  if (!schema || typeof schema !== 'object' || depth > 30) return
  if (Array.isArray(schema)) return schema.forEach((s) => schemaText(s, out, depth + 1))
  const o = schema as Record<string, unknown>
  if (typeof o['$ref'] === 'string' && o['$ref'].startsWith('schema:')) out.refs.add(`schema:${o['$ref'].slice(7).split('#')[0]}`)
  if (typeof o['description'] === 'string') out.body.push(o['description'])
  if (typeof o['title'] === 'string') out.body.push(o['title'])
  if (Array.isArray(o['enum'])) out.ids.push(...o['enum'].filter((e) => typeof e === 'string'))
  const props = o['properties']
  if (props && typeof props === 'object' && !Array.isArray(props)) out.ids.push(...Object.keys(props))
  for (const [k, v] of Object.entries(o)) if (k !== 'enum' && k !== 'examples' && k !== 'example' && k !== 'default') schemaText(v, out, depth + 1)
}

function endpointUnit(c: Connector, raw: Connector | undefined, e: Endpoint, file: string): Unit {
  const s = { ids: [] as string[], body: [] as string[], refs: new Set<string>() }
  const rawEndpoint = raw?.endpoints?.find((x) => x.id === e.id) ?? e
  schemaText(rawEndpoint.bodySchema, s)
  for (const ex of rawEndpoint.examples ?? []) schemaText((ex as { schema?: unknown }).schema, s)
  for (const q of e.queryParams ?? []) {
    s.ids.push(q.name)
    if (q.description) s.body.push(q.description)
  }
  const title = e.name && e.name !== `${e.method} ${e.path}` ? `${e.method} ${e.path} · ${e.name}` : `${e.method} ${e.path}`
  // Sem descrição, o trecho mostra os campos: é o que diz do que o endpoint trata.
  const fields = [...new Set(s.ids)].slice(0, 12)
  const successor = e.successor && !/^https?:/i.test(e.successor) ? `endpoint:${e.successor.includes('/') ? e.successor : `${c.id}/${e.successor}`}` : e.successor
  const full = `${(c.config?.basePath ?? '').replace(/\/+$/, '')}/${e.path.replace(/^\/+/, '')}`
  return {
    id: `endpoint:${c.id}/${e.id}`,
    kind: 'endpoint',
    title,
    file,
    fields: { title: `${e.name} ${e.method} ${e.path}`, ids: [e.id, c.id, e.path, ...s.ids].join(' '), body: [e.description ?? '', c.name, ...s.body].join('\n') },
    text: [e.description ?? '', ...s.body, ...(fields.length ? [`campos: ${fields.join(', ')}`] : [])].join('\n'),
    keys: [`endpoint:${c.id}/${e.id}`, routeKey(e.method, e.path), pathKey(e.path), routeKey(e.method, full), pathKey(full)],
    refs: [`connector:${c.id}`, ...s.refs, ...(successor && successor.startsWith('endpoint:') ? [successor] : [])],
    ...(e.deprecated && { supersededBy: successor ?? '' })
  }
}

/** Os objetos do catálogo: conectores, endpoints, schemas compartilhados e fluxos que não são de um conector. */
export function catalogUnits(ws: LoadedWorkspace, flows: { file: string; flow: { id: string; name: string; description?: string; nodes: unknown[] } }[] = []): Unit[] {
  const units: Unit[] = []
  for (const [id, c] of ws.connectors) {
    const file = ws.connectorFiles.get(id) ?? ''
    if (file.startsWith('project:') || file.startsWith('..')) continue
    units.push({
      id: `connector:${id}`,
      kind: 'connector',
      title: c.name,
      file,
      fields: { title: c.name, ids: [id, c.config?.baseUrl ?? ''].join(' '), body: c.description ?? '' },
      text: c.description ?? '',
      keys: [`connector:${id}`, `name:${id}`],
      refs: []
    })
    for (const e of c.endpoints ?? []) units.push(endpointUnit(c, ws.unresolved?.get(id), e, ws.flowSources?.get(`${id}/${e.id}`) ?? file))
  }
  for (const s of ws.schemas?.values() ?? []) {
    if (s.shared) continue
    const t = { ids: [] as string[], body: [] as string[], refs: new Set<string>() }
    schemaText(s.schema, t)
    units.push({
      id: `schema:${s.name}`,
      kind: 'schema',
      title: s.name,
      file: s.file,
      fields: { title: s.name, ids: t.ids.join(' '), body: t.body.join('\n') },
      text: [...t.body, ...(t.ids.length ? [`campos: ${[...new Set(t.ids)].slice(0, 12).join(', ')}`] : [])].join('\n'),
      keys: [`schema:${s.name}`, `name:${s.name}`],
      refs: [...t.refs].filter((r) => r !== `schema:${s.name}`)
    })
  }
  const sources = new Set(ws.flowSources?.values() ?? [])
  for (const { file, flow } of flows) {
    if (sources.has(file)) continue
    const nodes = flow.nodes as { id?: string; name?: string; description?: string }[]
    const body = [flow.description ?? '', ...nodes.map((n) => n.description ?? '')].join('\n')
    units.push({
      id: `flow:${flow.id}`,
      kind: 'flow',
      title: flow.name,
      file,
      fields: { title: flow.name, ids: [flow.id, ...nodes.map((n) => `${n.id ?? ''} ${n.name ?? ''}`)].join(' '), body },
      text: body,
      keys: [`flow:${flow.id}`],
      refs: []
    })
  }
  units.push(...envUnits(ws))
  return units
}

/**
 * As variáveis dos ambientes do VVPost (`env:BASE_URL`): o nome, a descrição, se é secreta e em que ambientes existe.
 * O valor nunca entra, nem o de uma variável comum: a busca responde onde a variável está, não o que ela vale.
 */
export function envUnits(ws: Pick<LoadedWorkspace, 'environments'>): Unit[] {
  const vars = new Map<string, { envs: string[]; description?: string; secret: boolean }>()
  for (const env of ws.environments.values()) {
    for (const [name, v] of Object.entries(env.variables ?? {})) {
      const meta = (v ?? {}) as { description?: string; isSecret?: boolean }
      const cur = vars.get(name) ?? { envs: [], secret: false }
      cur.envs.push(env.name ?? env.id)
      if (!cur.description && meta.description) cur.description = meta.description
      if (meta.isSecret) cur.secret = true
      vars.set(name, cur)
    }
  }
  return [...vars].map(([name, v]) => {
    const where = `${v.secret ? 'secreta, ' : ''}ambientes: ${v.envs.join(', ')}` // i18n-ignore
    return {
      id: `env:${name}`,
      kind: 'fact' as const,
      title: `Variável ${name}`, // i18n-ignore
      file: 'environments/',
      fields: { title: `${name} ${KIND_WORDS['config']}`, ids: `env ${name}`, body: [v.description ?? '', v.secret ? 'secret secreta' : ''].join(' ') },
      text: [`Variável ${name}`, v.description, where].filter(Boolean).join(' · '), // i18n-ignore
      keys: [`env:${name}`, `name:${name}`, `{{${name}}}`],
      refs: []
    }
  })
}

/** Os tipos de fato em que o nome sozinho entre crases (`pedidos`) também é citação: os outros têm nomes comuns demais. */
const NAMED_KINDS = new Set(['table', 'view', 'config', 'queue', 'job', 'permission'])

/**
 * Os fatos do código (tabelas, migrations, chaves de configuração, filas, jobs, permissões): `table:pedidos`, com o
 * arquivo e a linha de onde saiu. A página os cita como `table:pedidos` entre crases ou pelo `{{> facts table}}`.
 */
// As palavras de cada tipo nas duas línguas do manual: "which table" e "qual variável" acham o fato.
const KIND_WORDS: Record<string, string> = {
  table: 'table tabela',
  view: 'view visão', // i18n-ignore
  column: 'column coluna',
  migration: 'migration',
  config: 'configuration setting variable configuração variável', // i18n-ignore
  queue: 'queue fila',
  job: 'job worker',
  permission: 'permission permissão', // i18n-ignore
  database: 'database banco',
  infra: 'infrastructure resource terraform cloudformation infraestrutura recurso' // i18n-ignore
}

export function factUnits(facts: readonly BackendFact[], titles: Record<string, string> = {}): Unit[] {
  return facts.map((f) => {
    const kind = titles[f.kind] ?? f.kind
    const where = `${f.file}:${f.line}`
    // O objeto que só o contrato tem: o resumo, as ligações e onde o código o declara entram no texto e na busca.
    // O lugar já é o do código quando o objeto o guarda (mergeContract): o source só entra se for outro.
    const code = (f.source ?? []).map((s) => (s.line ? `${s.file}:${s.line}` : s.file)).filter((c) => c !== where)
    const links = (f.links ?? []).map((l) => `${l.rel}->${l.to}`)
    const extra = [f.summary, links.length ? links.join(' ') : '', code.length ? `código: ${code.join(', ')}` : ''].filter(Boolean)
    return {
      id: `${f.kind}:${f.name}`,
      kind: 'fact',
      title: `${kind} ${f.name}`,
      file: f.file,
      line: f.line,
      fields: { title: `${f.name} ${kind} ${KIND_WORDS[f.kind] ?? ''}`, ids: `${f.kind} ${f.name} ${f.file} ${code.join(' ')}`, body: [f.detail ?? '', ...extra].filter(Boolean).join(' ') },
      text: `${kind} ${f.name}${f.detail ? ` · ${f.detail}` : ''}${extra.length ? ` · ${extra.join(' · ')}` : ''} · ${where}`,
      keys: [`${f.kind}:${f.name}`, `facts:${f.kind}`, ...(NAMED_KINDS.has(f.kind) ? [`name:${f.name}`] : [])],
      refs: []
    }
  })
}
