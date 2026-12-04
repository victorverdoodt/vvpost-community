import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { Connector, Flow } from '@vvpost/schemas'
import type { DriftItem } from './architecture'
import { parseTranslation } from './languages'
import { pageHeader } from './page-header'
import { similarVariable } from '../connectors/template'

/**
 * Requisito como objeto citável. Uma página de docs/ com `tipo: requisito` e `id` no cabeçalho é um requisito:
 *
 *   ---
 *   tipo: requisito
 *   id: req-login-bloqueio
 *   status: aceito
 *   ---
 *   # Bloquear o login depois de 5 senhas erradas
 *
 *   A sexta tentativa em 15 minutos devolve 429 e não confere a senha.
 *
 * Um cenário de endpoint, um caso de fluxo ou o fluxo inteiro prova o requisito com `requirements: [id]`. Outra página
 * cita com `{{> req id}}`, que monta o título, o enunciado e o que o prova. O lint acusa o requisito sem prova
 * (doc-req-unproven) e a citação de um id que não existe (doc-req-missing), na página ou no teste.
 */

export interface Requirement {
  id: string
  file: string
  /** A linha do `id:` no cabeçalho. */
  line: number
  /** O primeiro título da página, ou o id. */
  title: string
  status?: string
  /** O primeiro parágrafo depois do título: o enunciado. */
  statement?: string
}

/** O que prova um requisito: `conector/endpoint/cenário`, `fluxo#caso` ou `fluxo`. */
export interface RequirementProof {
  requirement: string
  kind: 'scenario' | 'case' | 'flow'
  ref: string
  /** O arquivo do teste, quando se sabe, e a linha do id nele. */
  file?: string
  line?: number
}

export const REQUIREMENT_TYPES = new Set(['requisito', 'requirement', 'req'])

const FENCE = /^\s{0,3}(`{3,}|~{3,})/
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/
const ANCHOR = /\s*\{#[^}]*\}\s*$/
/** `{{> req id}}`, fora de bloco de código. */
export const REQ_DIRECTIVE = /\{\{>\s*req\s+([^\s}]+)\s*\}\}/g

/** O requisito que a página declara no cabeçalho, ou null. */
export function requirementOf(file: string, text: string): Requirement | null {
  const header = pageHeader(text)
  if (!header || !REQUIREMENT_TYPES.has((header.fields.type ?? '').toLowerCase())) return null
  const id = header.fields.id
  if (!id) return null
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  let title: string | undefined
  const para: string[] = []
  let fence: string | null = null
  for (let i = header.end; i < lines.length; i++) {
    const line = lines[i]!
    const f = FENCE.exec(line)
    if (fence) {
      if (f && f[1]![0] === fence[0] && f[1]!.length >= fence.length) fence = null
      continue
    }
    if (f) {
      if (para.length) break
      fence = f[1]!
      continue
    }
    const h = HEADING.exec(line)
    if (h) {
      if (para.length || title) break
      title = h[2]!.replace(ANCHOR, '').trim()
      continue
    }
    if (!line.trim()) {
      if (para.length) break
      continue
    }
    if (/^\s*(>|\{\{>|<!--)/.test(line) && !para.length) continue
    para.push(line.trim())
  }
  return {
    id,
    file,
    line: header.lines.id ?? header.start,
    title: title || id,
    ...(header.fields.status && { status: header.fields.status }),
    ...(para.length && { statement: para.join(' ') })
  }
}

/** Os requisitos das páginas (as traduções ficam de fora: o requisito é o da página nativa). */
export function requirementsOf(pages: readonly { file: string; text: string }[]): Requirement[] {
  return pages.filter((p) => !parseTranslation(p.file)).flatMap((p) => requirementOf(p.file, p.text) ?? [])
}

const DOCS_DIR = 'docs'
const MAX_PAGES = 300
const MAX_PAGE_BYTES = 512 * 1024

/** As páginas de docs/ que declaram um requisito (só lê o começo de cada uma para achar o cabeçalho). */
export async function loadRequirements(dir: string): Promise<Requirement[]> {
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
  return requirementsOf(pages)
}

/** O que os testes do workspace dizem provar: cenários dos endpoints, casos de fluxo e fluxos. */
export function requirementProofs(
  connectors: Iterable<Connector>,
  flows: readonly { file: string; flow: Flow }[],
  connectorFile?: (id: string) => string | undefined
): RequirementProof[] {
  const proofs: RequirementProof[] = []
  for (const c of connectors) {
    const file = connectorFile?.(c.id)
    for (const e of c.endpoints ?? []) {
      for (const s of e.scenarios ?? []) {
        for (const r of s.requirements ?? []) proofs.push({ requirement: r, kind: 'scenario', ref: `${c.id}/${e.id}/${s.id}`, ...(file && { file }) })
      }
    }
  }
  for (const { file, flow } of flows) {
    for (const r of flow.requirements ?? []) proofs.push({ requirement: r, kind: 'flow', ref: flow.id, file })
    for (const k of flow.cases ?? []) {
      for (const r of k.requirements ?? []) proofs.push({ requirement: r, kind: 'case', ref: `${flow.id}#${k.id}`, file })
    }
  }
  return proofs
}

/** O requisito citado com `{{> req id}}`: o título, o enunciado e o que o prova (ou o aviso de que nada prova). */
export function renderRequirementMarkdown(req: Requirement, proofs: readonly RequirementProof[], lang = 'pt-BR'): string {
  const en = lang.toLowerCase().startsWith('en')
  const mine = proofs.filter((p) => p.requirement === req.id)
  const head = `**${escapeText(req.title)}** (\`${req.id}\`${req.status ? `, ${escapeText(req.status)}` : ''})`
  const proven = mine.length
    ? `${en ? 'Proven by' : 'Provado por'}: ${mine.map((p) => `\`${p.ref}\``).join(', ')}.`
    : en
      ? '_No scenario or flow proves this requirement yet._'
      : '_Nenhum cenário ou fluxo prova este requisito ainda._'
  return [`> ${head}`, ...(req.statement ? ['>', `> ${req.statement}`] : []), '>', `> ${proven}`].join('\n')
}

const escapeText = (s: string) => s.replace(/([*_`[\]])/g, '\\$1')

/** A mensagem do `{{> req id}}` cujo id não existe, com o parecido. */
export function missingRequirementMessage(id: string, reqs: readonly Requirement[]): string {
  const close = similarVariable(id, reqs.map((r) => r.id))
  return `requisito "${id}" não existe: nenhuma página de docs/ tem \`tipo: requisito\` e \`id: ${id}\` no cabeçalho${close ? ` (quis dizer "${close}"?)` : ''}`
}

/**
 * Os achados dos requisitos: o requisito sem prova (doc-req-unproven), o id repetido em duas páginas e a citação de
 * um id que não existe, numa página (`{{> req id}}`) ou num teste (`requirements`), como doc-req-missing.
 */
export function requirementsDrift(
  pages: readonly { file: string; text: string }[],
  proofs: readonly RequirementProof[]
): DriftItem[] {
  const reqs = requirementsOf(pages)
  const items: DriftItem[] = []
  const byId = new Map<string, Requirement>()
  for (const r of reqs) {
    const first = byId.get(r.id)
    if (first) {
      items.push({
        code: 'doc-req-missing',
        message: `o requisito "${r.id}" já é de ${first.file}; o id de um requisito é único no projeto`,
        hint: 'Dê outro id a um dos dois (e acerte o requirements dos testes e os {{> req}} que citam o antigo).',
        file: r.file,
        line: r.line,
        label: r.id
      })
    } else byId.set(r.id, r)
  }
  const proven = new Set(proofs.map((p) => p.requirement))
  for (const r of byId.values()) {
    if (proven.has(r.id)) continue
    items.push({
      code: 'doc-req-unproven',
      message: `o requisito "${r.id}" não tem cenário nem fluxo que o prove`,
      hint: `Ponha requirements: ["${r.id}"] no cenário do endpoint, no caso do fluxo ou no fluxo que confere o que ele pede.`,
      file: r.file,
      line: r.line,
      label: r.id
    })
  }
  for (const p of proofs) {
    if (byId.has(p.requirement)) continue
    items.push({
      code: 'doc-req-missing',
      message: `${p.kind === 'scenario' ? 'o cenário' : p.kind === 'case' ? 'o caso' : 'o fluxo'} ${p.ref} diz provar o requisito "${p.requirement}", que não existe`,
      hint: hintFor(p.requirement, reqs),
      file: p.file ?? '',
      ...(p.line !== undefined && { line: p.line }),
      label: p.ref
    })
  }
  for (const page of pages) {
    if (parseTranslation(page.file)) continue
    let fence: string | null = null
    const lines = page.text.replace(/\r\n?/g, '\n').split('\n')
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!
      const f = FENCE.exec(line)
      if (fence) {
        if (f && f[1]![0] === fence[0] && f[1]!.length >= fence.length) fence = null
        continue
      }
      if (f) {
        fence = f[1]!
        continue
      }
      for (const m of line.replace(/(`+)[\s\S]*?\1/g, '').matchAll(REQ_DIRECTIVE)) {
        if (byId.has(m[1]!)) continue
        items.push({ code: 'doc-req-missing', message: `a página cita o requisito "${m[1]}", que não existe`, hint: hintFor(m[1]!, reqs), file: page.file, line: i + 1, label: m[1]! })
      }
    }
  }
  return items
}

function hintFor(id: string, reqs: readonly Requirement[]): string {
  const close = similarVariable(id, reqs.map((r) => r.id))
  return close
    ? `Troque por "${close}", o requisito parecido que existe.`
    : `Crie a página do requisito (cabeçalho --- / tipo: requisito / id: ${id} / ---) ou tire a citação.`
}
