import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { parseTranslation } from './languages'
import { headerKey, headerList, pageHeader, type PageHeader } from './page-header'

/**
 * As páginas de docs/ como objetos: cada uma com o cabeçalho (`tipo`, `id`, `status`, `data`...) e o título. A
 * diretiva `{{> pages tipo=adr status=aceita}}` monta a tabela das que casam com os filtros, e os requisitos
 * (docs/requirements.ts) partem da mesma leitura.
 *
 *   {{> pages tipo=adr}}                              os ADRs, pelo arquivo
 *   {{> pages tipo=adr status=aceita|proposta ordem=-data}}
 *   {{> pages tipo=requisito provado=não}}            os requisitos que nenhum teste prova
 *   {{> pages arquivo=docs/servicos/ colunas=id,afeta,arquivo}}
 *
 * Filtro é `chave=valor` (a chave do cabeçalho em português ou inglês; `a|b` é um ou outro, `*` é ter a chave),
 * `chave!=valor` tira. `arquivo=` casa pelo começo do caminho. Os valores não diferenciam maiúsculas, e a lista do
 * cabeçalho (`afeta: a, b`) casa com qualquer um dos itens.
 */

export interface HeaderPage {
  file: string
  header: PageHeader
  title: string
}

const FENCE = /^\s{0,3}(`{3,}|~{3,})/
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/
const ANCHOR = /\s*\{#[^}]*\}\s*$/

/** O primeiro título da página depois do cabeçalho, fora dos blocos de código. */
export function pageTitle(text: string, header: PageHeader | null = pageHeader(text)): string | undefined {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  let fence: string | null = null
  for (let i = header?.end ?? 0; i < lines.length; i++) {
    const f = FENCE.exec(lines[i]!)
    if (fence) {
      if (f && f[1]![0] === fence[0] && f[1]!.length >= fence.length) fence = null
      continue
    }
    if (f) {
      fence = f[1]!
      continue
    }
    const h = HEADING.exec(lines[i]!)
    if (h) return h[2]!.replace(ANCHOR, '').trim() || undefined
  }
  return undefined
}

const DOCS_DIR = 'docs'
const MAX_PAGES = 300
const MAX_PAGE_BYTES = 512 * 1024

/** As páginas de docs/ com cabeçalho e o texto de cada uma (as traduções ficam de fora: o objeto é a página nativa). */
export async function loadHeaderPages(dir: string): Promise<{ file: string; text: string }[]> {
  const files: string[] = []
  const walk = async (rel: string, depth: number) => {
    if (depth > 6 || files.length >= MAX_PAGES) return
    const entries = await readdir(join(dir, rel), { withFileTypes: true }).catch(() => [])
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const path = `${rel}/${entry.name}`
      if (entry.isDirectory()) {
        if (path !== `${DOCS_DIR}/export` && !entry.name.startsWith('.') && entry.name !== 'node_modules') await walk(path, depth + 1)
      } else if (entry.isFile() && /\.md$/i.test(entry.name) && !parseTranslation(path) && files.length < MAX_PAGES) files.push(path)
    }
  }
  await walk(DOCS_DIR, 0)
  const pages: { file: string; text: string }[] = []
  for (const file of files) {
    try {
      if ((await stat(join(dir, file))).size > MAX_PAGE_BYTES) continue
      const text = await readFile(join(dir, file), 'utf8')
      if (/^\s*---/.test(text)) pages.push({ file, text })
    } catch {
      // sumiu ou sem permissão: fica de fora
    }
  }
  return pages
}

/** As páginas com cabeçalho, com o título (o primeiro título ou o nome do arquivo). */
export function headerPages(pages: readonly { file: string; text: string }[]): HeaderPage[] {
  return pages.flatMap((p) => {
    if (parseTranslation(p.file)) return []
    const header = pageHeader(p.text)
    if (!header) return []
    return [{ file: p.file, header, title: pageTitle(p.text, header) ?? p.file.replace(/^.*\//, '').replace(/\.md$/i, '') }]
  })
}

// ---- A diretiva {{> pages}} -------------------------------------------------------------------

export class PageListError extends Error {}

/** Chaves que não estão no cabeçalho: o arquivo, o título e, num requisito, se algum teste o prova. */
const VIRTUAL: Record<string, string> = {
  arquivo: 'file',
  file: 'file',
  titulo: 'title',
  título: 'title',
  title: 'title',
  provado: 'proven',
  proven: 'proven'
}
const OPTIONS: Record<string, string> = { ordem: 'sort', sort: 'sort', colunas: 'columns', columns: 'columns' }
/** Valores de `tipo` que querem dizer o mesmo. */
const TYPE_SYNONYMS: Record<string, string> = {
  requisito: 'requirement',
  req: 'requirement',
  requirement: 'requirement',
  decisao: 'adr',
  decisão: 'adr',
  adr: 'adr',
  guia: 'guide',
  guide: 'guide',
  'how-to': 'guide',
  receita: 'guide',
  tutorial: 'tutorial',
  // Diátaxis: explicação; arc42: conceito transversal. A mesma coisa.
  explicacao: 'explanation',
  explicação: 'explanation',
  explanation: 'explanation',
  conceito: 'explanation',
  concept: 'explanation',
  modelo: 'template',
  template: 'template',
  proposta: 'proposal',
  proposal: 'proposal'
}
const YES = new Set(['sim', 'yes', 'true', '1'])
const NO = new Set(['não', 'nao', 'no', 'false', '0'])

interface Filter {
  key: string
  values: string[]
  negate: boolean
}

export interface PageListQuery {
  filters: Filter[]
  sort?: { key: string; desc: boolean }
  columns?: string[]
}

const normKey = (k: string) => VIRTUAL[k.trim().toLowerCase()] ?? headerKey(k)
const fold = (v: string) => v.trim().toLowerCase()
const typeValue = (v: string) => TYPE_SYNONYMS[fold(v)] ?? fold(v)

/** `tipo=adr status!=rejeitada ordem=-data colunas=id,status`. */
export function parsePageListQuery(arg: string): PageListQuery {
  const query: PageListQuery = { filters: [] }
  // Um valor com espaço vai entre aspas: status="em uso".
  for (const token of arg.match(/[^\s=!]+!?="[^"]*"|\S+/g) ?? []) {
    const m = /^([^=!]+)(!?=)(.*)$/.exec(token)
    if (!m || !m[1]!.trim()) throw new PageListError(`"${token}" não é filtro nem opção: use chave=valor, chave!=valor, ordem=<chave> ou colunas=<a,b>`)
    const raw = m[1]!.trim().toLowerCase()
    const value = m[3]!.replace(/^"|"$/g, '')
    if (OPTIONS[raw] && m[2] === '=') {
      if (!value) throw new PageListError(`${raw}= sem valor`)
      if (OPTIONS[raw] === 'sort') query.sort = { key: normKey(value.replace(/^-/, '')), desc: value.startsWith('-') }
      else query.columns = value.split(',').map(normKey).filter(Boolean)
      continue
    }
    if (!value) throw new PageListError(`${raw}${m[2]} sem valor (use * para "tem a chave")`)
    query.filters.push({ key: normKey(raw), values: value.split('|').map((v) => v.trim()).filter(Boolean), negate: m[2] === '!=' })
  }
  return query
}

/** O valor de uma chave numa página: do cabeçalho, ou virtual (arquivo, título, provado). */
function valueOf(page: HeaderPage, key: string, proven: (id: string) => boolean | undefined): string | undefined {
  if (key === 'file') return page.file
  if (key === 'title') return page.title
  if (key === 'proven') {
    if (typeValue(page.header.fields.type ?? '') !== 'requirement' || !page.header.fields.id) return undefined
    return proven(page.header.fields.id) ? 'sim' : 'não'
  }
  return page.header.fields[key]
}

function matches(page: HeaderPage, f: Filter, proven: (id: string) => boolean | undefined): boolean {
  const value = valueOf(page, f.key, proven)
  let hit: boolean
  if (value === undefined || value === '') hit = false
  else if (f.values.includes('*')) hit = true
  else if (f.key === 'file') hit = f.values.some((v) => value.toLowerCase().startsWith(fold(v).replace(/^\.?\//, '')))
  else if (f.key === 'type') hit = f.values.some((v) => typeValue(v) === typeValue(value))
  else if (f.key === 'proven') hit = f.values.some((v) => (YES.has(fold(v)) ? value === 'sim' : NO.has(fold(v)) ? value === 'não' : false))
  else {
    const items = headerList(value).map(fold)
    hit = f.values.some((v) => fold(v) === fold(value) || items.includes(fold(v)))
  }
  return f.negate ? !hit : hit
}

/** As páginas que casam com a consulta, na ordem pedida (pelo arquivo, sem ordem). */
export function selectPages(pages: readonly HeaderPage[], query: PageListQuery, proven: (id: string) => boolean | undefined = () => undefined): HeaderPage[] {
  const picked = pages.filter((p) => query.filters.every((f) => matches(p, f, proven)))
  const sort = query.sort
  return picked.sort((a, b) => {
    if (sort) {
      const va = valueOf(a, sort.key, proven)
      const vb = valueOf(b, sort.key, proven)
      // Sem a chave vai para o fim, nos dois sentidos.
      if (va === undefined && vb !== undefined) return 1
      if (vb === undefined && va !== undefined) return -1
      const c = (va ?? '').localeCompare(vb ?? '', undefined, { numeric: true, sensitivity: 'base' })
      if (c) return sort.desc ? -c : c
    }
    return a.file.localeCompare(b.file)
  })
}

const LABELS: Record<string, [string, string]> = {
  title: ['Página', 'Page'],
  file: ['Arquivo', 'File'],
  proven: ['Provado', 'Proven'],
  type: ['Tipo', 'Type'],
  id: ['Id', 'Id'],
  status: ['Status', 'Status'],
  date: ['Data', 'Date'],
  affects: ['Afeta', 'Affects'],
  supersedes: ['Substitui', 'Supersedes'],
  extends: ['Herda', 'Extends']
}

/** A tabela das páginas: o título e, sem colunas=, o id, o status e a data quando alguma página tem. */
export function renderPageList(pages: readonly HeaderPage[], query: PageListQuery, lang = 'pt-BR', proven: (id: string) => boolean | undefined = () => undefined): string {
  const en = lang.toLowerCase().startsWith('en')
  if (!pages.length) return en ? '_No page matches._' : '_Nenhuma página casa com o filtro._'
  const columns = query.columns ?? ['title', ...['id', 'status', 'date'].filter((k) => pages.some((p) => p.header.fields[k]))]
  const label = (k: string) => LABELS[k]?.[en ? 1 : 0] ?? k
  const cell = (s: string | undefined) => (s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ')
  const yes = (v: string | undefined) => (v === undefined ? '' : en ? (v === 'sim' ? 'yes' : 'no') : v)
  const rows = pages.map((p) => `| ${columns.map((k) => (k === 'file' || k === 'id' ? (valueOf(p, k, proven) ? `\`${valueOf(p, k, proven)}\`` : '') : k === 'proven' ? yes(valueOf(p, k, proven)) : cell(valueOf(p, k, proven)))).join(' | ')} |`)
  return [`| ${columns.map(label).join(' | ')} |`, `| ${columns.map(() => '---').join(' | ')} |`, ...rows].join('\n')
}
