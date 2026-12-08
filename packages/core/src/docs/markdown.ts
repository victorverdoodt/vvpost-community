import type { ApiDocument, DocConnector, DocEndpoint, DocHeader, DocScenario } from './model'
import { docLocale, docText, type DocText } from './output-text'

/** Texto do documento no idioma dele: as funções de entrada trocam antes de montar (tudo síncrono). */
let T: DocText = docText()
let locale = docLocale(undefined)
/** Endpoints do documento por <conector>/<endpoint>, para o successor apontar pelo nome. */
let endpointsById = new Map<string, DocEndpoint>()

/** Partes escondidas pelo hide= da diretiva (DOC_HIDE_PARTS); o documento inteiro mostra tudo. */
let hidden: ReadonlySet<string> = new Set()
const shows = (part: string) => !hidden.has(part)

/** Origem dos headers do próprio endpoint (igual a ENDPOINT_ORIGIN do build). */
const ENDPOINT_ORIGIN = '(endpoint)'

/**
 * O documento em Markdown (GFM), com os diagramas em blocos ```mermaid: abre no GitHub,
 * no GitLab, no Azure DevOps e em qualquer editor que renderiza Mermaid. É a mesma fonte
 * do PDF do app.
 */
export function renderDocMarkdown(doc: ApiDocument): string {
  T = docText(doc.lang)
  hidden = new Set()
  index(doc)
  const out: string[] = []
  const names = new Map(doc.connectors.flatMap((c) => c.chain.map((x) => [x.id, x.name] as const)))
  const name = (id: string) => names.get(id) ?? id

  out.push(`# ${doc.title}`, '')
  out.push(
    `> ${doc.scope.kind === 'project' ? T('Projeto') : T('{scope} do projeto', { scope: doc.scopeLabel })} **${escapeInline(doc.project.name)}** · ${T('gerado em {when} por {generator}', { when: formatDate(doc.generatedAt), generator: escapeInline(doc.generator) })}.`,
    `> ${T('Variáveis secretas aparecem só pelo nome: nenhum valor de segredo entra neste documento.')}`,
    ''
  )

  // Sumário, com as âncoras no formato do GitHub (minúsculas, sem pontuação, repetidas ganham -1, -2...).
  const toc: string[] = []
  const headings: { level: number; text: string }[] = [{ level: 2, text: T('Projeto') }]
  for (const c of doc.connectors) {
    headings.push({ level: 2, text: connectorHeading(c) })
    for (const e of c.endpoints) headings.push({ level: 3, text: endpointHeading(e) })
  }
  if (doc.issues.length) headings.push({ level: 2, text: T('Avisos') })
  const tocSlugs = new Map<string, number>()
  for (const h of headings) {
    const base = slugBase(h.text)
    const n = tocSlugs.get(base) ?? 0
    tocSlugs.set(base, n + 1)
    toc.push(`${'  '.repeat(h.level - 2)}- [${escapeInline(h.text)}](#${n ? `${base}-${n}` : base})`)
  }
  out.push(`## ${T('Sumário')}`, '', ...toc, '')

  out.push(`## ${T('Projeto')}`, '')
  renderProject(doc, out, ['summary', 'map', 'environments', 'variables', 'flows'], name)

  for (const c of doc.connectors) renderConnector(c, out, name)

  if (doc.issues.length) {
    out.push(`## ${T('Avisos')}`, '')
    for (const i of doc.issues) out.push(`- ${code(i.file)}: ${escapeInline(i.message)}`)
    out.push('')
  }
  return `${out.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`
}

/** Partes da seção "Projeto" do documento, também usadas como trechos no documento do projeto. */
type ProjectPart = 'summary' | 'map' | 'c4' | 'environments' | 'variables' | 'flows'

function renderProject(doc: ApiDocument, out: string[], parts: ProjectPart[], name: (id: string) => string) {
  const p = doc.project
  for (const part of parts) {
    if (part === 'summary') {
      out.push(
        `| ${T('Conectores')} | ${T('Endpoints')} | ${T('Requests (cenários)')} | ${T('Fluxos')} | ${T('Ambientes')} |`,
        '| ---: | ---: | ---: | ---: | ---: |',
        `| ${p.connectors} | ${p.endpoints} | ${p.scenarios} | ${p.flows} | ${p.environments.length} |`,
        ''
      )
    } else if (part === 'map') {
      if (p.map && shows('diagrams')) {
        out.push(`### ${T('Mapa do projeto')}`, '', mermaid(p.map), '')
        // Projeto grande: os endpoints de cada conector, um diagrama por conector.
        for (const part of p.mapParts ?? []) out.push(`#### ${T('Endpoints de {name}', { name: escapeHeading(part.title) })}`, '', mermaid(part.diagram), '')
      }
    } else if (part === 'c4') {
      if (p.c4 && shows('diagrams')) out.push(mermaid(p.c4), '')
    } else if (part === 'environments') {
      if (!p.environments.length) continue
      out.push(`### ${T('Ambientes')}`, '', `| ${T('Ambiente')} | ${T('Id')} | ${T('Variáveis')} | ${T('Segredos')} |`, '| --- | --- | ---: | ---: |')
      for (const env of p.environments) {
        out.push(`| ${cell(env.name)} | ${code(env.id)} | ${env.variables} | ${env.secrets} |`)
      }
      out.push('')
    } else if (part === 'variables') {
      if (!doc.variables.length) continue
      out.push(
        `### ${T('Variáveis usadas')}`,
        '',
        `| ${T('Variável')} | ${T('Tipo')} | ${T('Valor por ambiente')} | ${T('Ausente em')} |`,
        '| --- | --- | --- | --- |'
      )
      for (const v of doc.variables) {
        const values = v.secret
          ? T('valor guardado no vault, nunca exportado')
          : Object.entries(v.values)
              .map(([env, value]) => `${code(env)}: ${code(value)}`)
              .join('<br>') || '—'
        out.push(
          `| ${code(`{{${v.name}}}`)}${v.description && shows('description') ? `<br>${cell(v.description)}` : ''} | ${v.secret ? T('🔒 Segredo') : T('Valor')} | ${values} | ${v.missingIn.map(code).join(', ') || '—'} |`
        )
      }
      out.push('')
    } else if (p.flowList.length) {
      // O documento é do projeto: o fluxo e os conectores pelo nome, nunca pelo arquivo do workspace.
      out.push(`### ${T('Fluxos')}`, '', `| ${T('Fluxo')} | ${T('Nós')} | ${T('Conectores')} |`, '| --- | ---: | --- |')
      for (const f of p.flowList) {
        out.push(
          `| ${cell(f.name)}${f.description && shows('description') ? `<br>${cell(f.description)}` : ''} | ${f.nodes} | ${f.connectors.map((c) => cell(name(c))).join(', ') || '—'} |`
        )
      }
      out.push('')
    }
  }
}

/**
 * Trecho do documento gerado, para o documento do projeto ({{> ...}} no Markdown): as partes da
 * seção Projeto, um conector, um endpoint, uma request ou a referência inteira. Os títulos saem
 * nos níveis do documento gerado (## conector, ### endpoint); quem inclui ajusta. null: o item
 * não existe no documento.
 */
export type DocFragment =
  | { kind: ProjectPart | 'reference' | 'issues' | 'deprecations' }
  | { kind: 'connector'; connectorId: string }
  | { kind: 'endpoint'; connectorId: string; endpointId: string }
  | { kind: 'request'; connectorId: string; endpointId: string; scenarioId: string }

export function renderDocFragment(doc: ApiDocument, fragment: DocFragment, hide: readonly string[] = []): string | null {
  T = docText(doc.lang)
  hidden = new Set(hide)
  index(doc)
  const out: string[] = []
  const names = new Map(doc.connectors.flatMap((c) => c.chain.map((x) => [x.id, x.name] as const)))
  const name = (id: string) => names.get(id) ?? id
  switch (fragment.kind) {
    case 'summary':
    case 'map':
    case 'c4':
    case 'environments':
    case 'variables':
    case 'flows':
      renderProject(doc, out, [fragment.kind], name)
      break
    case 'reference':
      for (const c of doc.connectors) renderConnector(c, out, name)
      break
    case 'issues':
      for (const i of doc.issues) out.push(`- ${code(i.file)}: ${escapeInline(i.message)}`)
      break
    case 'deprecations':
      renderDeprecations(doc, out, name)
      break
    default: {
      const c = doc.connectors.find((x) => x.id === fragment.connectorId)
      if (!c) return null
      if (fragment.kind === 'connector') {
        renderConnector(c, out, name)
        break
      }
      const e = c.endpoints.find((x) => x.id === fragment.endpointId)
      if (!e) return null
      if (fragment.kind === 'endpoint') {
        renderEndpoint(e, c, out, name)
        break
      }
      const sc = e.scenarios.find((x) => x.id === fragment.scenarioId)
      if (!sc) return null
      renderScenario(sc, out)
    }
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

function index(doc: ApiDocument) {
  locale = docLocale(doc.lang)
  endpointsById = new Map(doc.connectors.flatMap((c) => c.endpoints.map((e) => [`${c.id}/${e.id}`, e] as const)))
}

/** O dia AAAA-MM-DD no formato do idioma do documento (30/06/2027, June 30, 2027). */
function day(date: string): string {
  const d = new Date(`${date}T00:00:00Z`)
  return Number.isNaN(d.getTime()) ? date : d.toLocaleDateString(locale, { timeZone: 'UTC', day: 'numeric', month: locale === 'pt-BR' ? '2-digit' : 'long', year: 'numeric' })
}

/** O substituto: o endpoint do catálogo pelo método, caminho e nome, ou a URL como link. */
function successorText(successor: string): string {
  const e = endpointsById.get(successor)
  if (e) return `${code(`${e.method} ${e.path}`)} (${cell(e.name)}, ${code(successor)})`
  return /^https?:\/\//.test(successor) ? `<${successor.replace(/[<>\s]/g, '')}>` : code(successor)
}

function deprecationText(e: DocEndpoint): string {
  const parts = [e.sunset ? T('Sai do ar em {date}.', { date: day(e.sunset) }) : T('Ainda funciona, mas vai sair.')]
  if (e.successor) parts.push(T('Migre para {to}.', { to: successorText(e.successor) }))
  return parts.join(' ')
}

/** {{> deprecations}}: os endpoints obsoletos do catálogo, com o dia em que saem e para onde migrar. */
function renderDeprecations(doc: ApiDocument, out: string[], name: (id: string) => string) {
  const rows = doc.connectors.flatMap((c) => c.endpoints.filter((e) => e.deprecated === true).map((e) => ({ c, e })))
  if (!rows.length) {
    out.push(T('Nenhum endpoint obsoleto.'))
    return
  }
  rows.sort((a, b) => (a.e.sunset ?? '9999').localeCompare(b.e.sunset ?? '9999'))
  out.push(`| ${T('Endpoint')} | ${T('Conector')} | ${T('Sai do ar')} | ${T('Migrar para')} |`, '| --- | --- | --- | --- |')
  for (const { c, e } of rows) {
    out.push(`| ${code(`${e.method} ${e.path}`)}<br>${cell(e.name)} | ${cell(name(c.id))} | ${e.sunset ? day(e.sunset) : '—'} | ${e.successor ? successorText(e.successor) : '—'} |`)
  }
}

/** Âncora de um título no formato do GitHub, sem o sufixo -1, -2... das repetidas. */
export function slugBase(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-')
}

export function connectorHeading(c: DocConnector): string {
  return T('Conector {name}', { name: c.name })
}

export function endpointHeading(e: DocEndpoint): string {
  // O endpoint que ainda não ganhou nome (o que sync_code { create } deriva do código) chama-se pelo método e caminho:
  // o título não repete.
  return e.name === `${e.method} ${e.path}` ? e.name : `${e.method} ${e.path} · ${e.name}`
}

function renderConnector(c: DocConnector, out: string[], name: (id: string) => string) {
  out.push(`## ${escapeHeading(connectorHeading(c))}`, '')
  const meta: [string, string][] = [
    [T('Id'), code(c.id)],
    [T('Versão'), code(`v${c.version}`)],
    [T('Herda de'), c.extends ? `${cell(name(c.extends))} (${code(c.extends)})` : T('nenhum (raiz)')],
    [T('Cadeia de herança'), c.chain.map((x) => cell(x.name)).join(' → ')]
  ]
  if (c.children.length) meta.push([T('Filhos'), c.children.map(cell).join(', ')])
  if (c.shared) meta.push([T('Origem'), T('catálogo compartilhado {name} (somente leitura)', { name: code(c.shared) })])
  out.push('| | |', '| --- | --- |', ...meta.map(([k, v]) => `| ${k} | ${v} |`), '')
  if (c.error) out.push(`> **${T('Herança quebrada:')}** ${escapeInline(c.error)}`, '')
  const description = shows('description') ? c.description : undefined
  const overview = shows('docs') ? c.overview : undefined
  if (description || overview) {
    out.push(`### ${T('Documentação escrita')}`, '')
    if (description) out.push(demote(description, 4), '')
    if (overview) out.push(demote(overview, 4), '')
  }

  out.push(`### ${T('Hierarquia e herança')}`, '')
  if (shows('diagrams')) out.push(mermaid(c.diagrams.hierarchy), '')
  const r = c.effective
  if (r) {
    const origin = (from: string) => (from === c.id ? T('local') : T('herdado de {name}', { name: cell(name(from)) }))
    out.push(`| ${T('Campo')} | ${T('Valor efetivo')} | ${T('Origem')} |`, '| --- | --- | --- |')
    out.push(`| ${T('URL base')} | ${r.baseUrl ? code(r.baseUrl.value) : '—'} | ${r.baseUrl ? origin(r.baseUrl.from) : T('nenhum conector da cadeia define')} |`)
    out.push(`| basePath | ${r.basePath ? code(r.basePath) : '—'} | ${T('acumulado na cadeia')} |`)
    for (const h of r.headers) out.push(`| ${T('Header')} ${code(h.name)} | ${code(h.value)} | ${headerOrigin(h, c.id, name)} |`)
    out.push(
      `| Auth | ${r.auth ? cell(r.auth.summary) : r.authDisabledBy ? T('desligada') : T('nenhuma')} | ${r.auth ? origin(r.auth.from) : r.authDisabledBy ? origin(r.authDisabledBy) : '—'} |`
    )
    out.push(`| mTLS | ${r.tlsFrom ? T('certificado de cliente') : T('nenhum')} | ${r.tlsFrom ? origin(r.tlsFrom) : '—'} |`)
    out.push('', T('O filho sobrescreve headers pelo nome e troca auth e mTLS inteiros; o basePath acumula.'), '')
  }

  if (r?.auth) {
    out.push(`### ${T('Autenticação')}`, '')
    out.push(`${cell(r.auth.summary)}, ${r.auth.from === c.id ? T('definida neste conector') : T('herdada de {name}', { name: cell(name(r.auth.from)) })}.`, '')
    if (r.auth.details.length) {
      out.push(`| ${T('Campo')} | ${T('Valor')} |`, '| --- | --- |', ...r.auth.details.map((d) => `| ${code(d.name)} | ${code(d.value)} |`), '')
    }
    if (c.diagrams.auth && shows('diagrams')) out.push(mermaid(c.diagrams.auth), '')
  }

  if (!shows('endpoints')) return
  out.push(`### ${T('Endpoints')}`, '')
  if (c.endpoints.length === 0) out.push(T('Este conector não declara endpoints.'), '')
  else {
    out.push(`| ${T('Método')} | ${T('Caminho')} | ${T('Nome')} | ${T('Requests')} |`, '| --- | --- | --- | ---: |')
    for (const e of c.endpoints) out.push(`| ${code(e.method)} | ${code(e.path)} | ${cell(e.name)} | ${e.scenarios.length} |`)
    out.push('')
  }
  if (c.omittedEndpoints > 0) out.push(`_${T('Mais {n} endpoint(s) do conector fora deste documento.', { n: c.omittedEndpoints })}_`, '')
  for (const e of c.endpoints) renderEndpoint(e, c, out, name)
}

function renderEndpoint(
  e: DocEndpoint,
  c: DocConnector,
  out: string[],
  name: (id: string) => string
) {
  out.push(`### ${escapeHeading(endpointHeading(e))}`, '')
  out.push(`${code(e.method)} ${code(e.url ?? e.path)}`, '')
  if (e.requiresAuth === true) out.push(`**${T('Exige autenticação.')}** ${T('Sem credencial, a API responde 401 ou 403.')}`, '')
  if (e.requiresAuth === false) out.push(`**${T('Público.')}** ${T('Funciona sem credencial.')}`, '')
  if (e.deprecated === true) out.push(`**${T('Obsoleto.')}** ${deprecationText(e)}`, '')
  if (e.description && shows('description')) out.push(demote(e.description, 5), '')
  if (e.docs && shows('docs')) out.push(demote(e.docs, 5), '')

  if (shows('diagrams')) out.push(`#### ${T('Sequência')}`, '', mermaid(e.diagrams.sequence), '')

  if (e.pathParams.length) {
    out.push(`#### ${T('Parâmetros de rota')}`, '', ...e.pathParams.map((p) => `- ${code(`{${p}}`)}`), '')
  }
  out.push(`#### ${T('Headers efetivos')}`, '')
  if (e.headers.length === 0) out.push(T('Nenhum header além dos da auth.'), '')
  else {
    out.push(`| ${T('Header')} | ${T('Valor')} | ${T('Origem')} |`, '| --- | --- | --- |')
    for (const h of e.headers) out.push(`| ${code(h.name)} | ${code(h.value)} | ${headerOrigin(h, c.id, name)} |`)
    out.push('')
  }
  if (c.effective?.auth && e.requiresAuth !== false) out.push(T('A auth ({auth}) entra em cada chamada, depois dos headers.', { auth: cell(c.effective.auth.summary) }), '')
  if (e.query.length) {
    out.push(`#### ${T('Query')}`, '', `| ${T('Parâmetro')} | ${T('Valor')} |`, '| --- | --- |')
    for (const q of e.query) out.push(`| ${code(q.name)} | ${code(q.value)} |`)
    out.push('')
  }
  if (e.queryParams?.length) {
    out.push(`#### ${T('Parâmetros de query opcionais')}`, '', `| ${T('Parâmetro')} | ${T('Tipo')} | ${T('Descrição')} |`, '| --- | --- | --- |')
    for (const q of e.queryParams) out.push(`| ${code(q.name)} | ${queryParamType(q.schema)} | ${cell(q.description ?? '')} |`)
    out.push('')
  }
  if (e.fields.length || e.bodySchema || e.body !== undefined) {
    out.push(`#### ${T('Corpo')}`, '')
    if (e.sharedSchema) out.push(T('Schema compartilhado {name}, o mesmo em todos os endpoints que o citam.', { name: code(e.sharedSchema.name) }), '')
    if (e.fields.length) {
      out.push(`| ${T('Campo')} | ${T('Tipo')} | ${T('Obrigatório')} | ${T('Descrição')} |`, '| --- | --- | --- | --- |')
      for (const f of e.fields) {
        out.push(`| ${code(f.path)} | ${code(f.values ? f.values.join(' | ') : f.type)} | ${f.required ? T('sim') : ''} | ${cell(f.description ?? '')} |`)
      }
      out.push('')
    }
    if (e.bodySchema) out.push(`<details><summary>${T('JSON Schema do corpo')}</summary>`, '', fence(e.bodySchema, 'json'), '', '</details>', '')
    if (e.body !== undefined) out.push(T('Exemplo (corpo padrão):'), '', fence(e.body, guessLanguage(e.body)), '')
  }
  if (e.checks.length) {
    out.push(`#### ${T('Validação dos corpos com o schema')}`, '')
    for (const k of e.checks) {
      out.push(`- ${k.issues.length ? '✗' : '✓'} ${escapeInline(k.label)}${k.issues.length ? ':' : ''}`)
      for (const i of k.issues) out.push(`  - ${code(i.path || '/')} ${escapeInline(i.message)}`)
    }
    out.push('')
  }
  if (e.scenarios.length && shows('scenarios')) {
    out.push(`#### ${T('Requests (cenários de teste)')}`, '')
    for (const s of e.scenarios) renderScenario(s, out)
  }
  if (e.flows.length && shows('flows')) {
    out.push(`#### ${T('Fluxos que usam este endpoint')}`, '')
    for (const f of e.flows) {
      out.push(`**${escapeInline(f.name)}**, ${T('nós {nodes}', { nodes: f.nodes.map(code).join(', ') })}.`, '')
      if (f.description && shows('description')) out.push(escapeInline(f.description), '')
      if (shows('diagrams')) out.push(mermaid(f.diagram), '')
    }
  }
}

function renderScenario(s: DocScenario, out: string[]) {
  out.push(`##### ${escapeHeading(s.name)}`, '')
  out.push(`Id ${code(s.id)}${s.expectedStatus !== undefined ? ` · ${T('espera HTTP {status}', { status: s.expectedStatus })}` : ''}`, '')
  if (s.description && shows('description')) out.push(demote(s.description, 6), '')
  const o = s.overrides
  const rows: string[] = []
  if (o.headers === null) rows.push(`| ${T('Headers')} | ${T('todos os herdados removidos')} |`)
  for (const h of o.headers ?? []) rows.push(`| ${T('Header')} ${code(h.name)} | ${h.value === null ? T('removido') : code(h.value)} |`)
  for (const q of o.query ?? []) rows.push(`| ${T('Query')} ${code(q.name)} | ${q.value === null ? T('removido') : code(q.value)} |`)
  for (const p of o.pathParams ?? []) rows.push(`| ${T('Rota')} ${code(`{${p.name}}`)} | ${code(p.value)} |`)
  if (rows.length) out.push(`| ${T('Override')} | ${T('Valor')} |`, '| --- | --- |', ...rows, '')
  if (o.body !== undefined) out.push(T('Corpo:'), '', fence(o.body, guessLanguage(o.body)), '')
  if (s.check?.issues.length) {
    out.push(T('Corpo fora do schema ({n}):', { n: s.check.issues.length }), ...s.check.issues.map((i) => `- ${code(i.path || '/')} ${escapeInline(i.message)}`), '')
  }
  out.push(`| ${T('Asserção')} | ${T('Operador')} | ${T('Esperado')} |`, '| --- | --- | --- |')
  for (const a of s.assertions) out.push(`| ${code(a.target)} | ${code(a.operator)} | ${a.expected === undefined ? '—' : code(a.expected)} |`)
  out.push('')
}

function headerOrigin(h: DocHeader, self: string, name: (id: string) => string): string {
  const from = h.from === ENDPOINT_ORIGIN ? T('endpoint') : h.from === self ? T('local') : T('herdado de {name}', { name: cell(name(h.from)) })
  return h.overrides.length
    ? `${from}, ${T('substitui {names}', { names: h.overrides.map((o) => (o === ENDPOINT_ORIGIN ? T('endpoint') : cell(name(o)))).join(', ') })}`
    : from
}

function mermaid(source: string): string {
  return fence(source, 'mermaid')
}

/** Bloco de código com uma cerca maior que qualquer sequência de crases do conteúdo. */
function fence(text: string, lang: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length))
  const f = '`'.repeat(longest + 1)
  return `${f}${lang}\n${text.replace(/\n+$/, '')}\n${f}`
}

/** Código inline seguro dentro de uma célula de tabela. */
function code(text: string): string {
  const clean = text.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|')
  const longest = Math.max(0, ...[...clean.matchAll(/`+/g)].map((m) => m[0].length))
  const f = '`'.repeat(longest + 1)
  const pad = clean.startsWith('`') || clean.endsWith('`') ? ' ' : ''
  return `${f}${pad}${clean}${pad}${f}`
}

function cell(text: string): string {
  return escapeInline(text).replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>')
}

/** Texto do workspace como texto, não como HTML nem marcação. */
function escapeInline(text: string): string {
  return text.replace(/[<>]/g, (c) => (c === '<' ? '&lt;' : '&gt;'))
}

function escapeHeading(text: string): string {
  return escapeInline(text).replace(/[\r\n]+/g, ' ').replace(/#+\s*$/, '')
}

/** Markdown escrito pelo usuário dentro de uma seção: títulos ficam abaixo do nível dela. */
function demote(markdown: string, minLevel: number): string {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n')
  let fenceMark: string | null = null
  const headings = lines.filter((l) => /^#{1,6}\s/.test(l)).map((l) => /^(#+)/.exec(l)![1]!.length)
  const top = headings.length ? Math.min(...headings) : minLevel
  const shift = Math.max(0, minLevel - top)
  return lines
    .map((line) => {
      const f = /^\s*(`{3,}|~{3,})/.exec(line)
      if (fenceMark) {
        if (f && f[1]!.startsWith(fenceMark)) fenceMark = null
        return line
      }
      if (f) {
        fenceMark = f[1]!
        return line
      }
      const h = /^(#{1,6})(\s.*)$/.exec(line)
      // Títulos {#id} do arquivo de documentação perdem o marcador (o documento tem as próprias âncoras).
      return h ? `${'#'.repeat(Math.min(6, h[1]!.length + shift))}${h[2]!.replace(/\s*\{#[A-Za-z0-9_][A-Za-z0-9_.-]*\}\s*$/, '')}` : line
    })
    .join('\n')
    .trim()
}

function guessLanguage(text: string): string {
  const t = text.trim()
  return t.startsWith('{') || t.startsWith('[') ? 'json' : t.startsWith('<') ? 'xml' : 'text'
}

function formatDate(iso: string): string {
  return iso.replace('T', ' ').replace(/\.\d+Z$/, ' UTC').replace(/Z$/, ' UTC')
}

/** O tipo de um parâmetro de query documentado, numa célula: type, format e os valores do enum. */
function queryParamType(schema: Record<string, unknown> | undefined): string {
  if (!schema) return ''
  const type = [schema['type'], schema['format']].filter((x) => typeof x === 'string').join(' · ')
  const values = Array.isArray(schema['enum']) ? schema['enum'].map((v) => code(String(v))).join(', ') : ''
  return [type && code(type), values].filter(Boolean).join(' ')
}
