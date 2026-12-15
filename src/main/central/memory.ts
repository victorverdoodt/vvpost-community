// i18n-ignore-file: as recusas vão ao modelo da central; o que a pessoa vê passa por t() em session.ts e chat.ts.
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { claimsAuthority } from './guard'

/**
 * A memória de gestão da central (aprendizados do Claude Code, C8): o que a pessoa prefere na gestão deste workspace,
 * uma linha por preferência, como o índice de memória do Claude Code (até 200 linhas ou 25 KB carregados no começo).
 * Fica no disco, por workspace, e entra no prompt de sistema de cada sessão: sobrevive à compactação e à sessão nova.
 *
 * Não é estado de frente (isso vem de vvbuilder_jobs e vvbuilder_job) nem aprovação (só a pessoa, no chat, e as regras
 * gravadas pelas palavras dela, guard.ts): a linha que cita aprovação ou permissão é recusada, para um texto de frente
 * não virar "a pessoa já aprovou" lido em toda sessão.
 */

export const MEMORY_MAX_LINES = 200
export const MEMORY_MAX_BYTES = 25_000
export const MEMORY_LINE_MAX = 300

export interface MemoryChange {
  kind: 'memory-added' | 'memory-removed'
  text: string
}

/** O que a central manda em app_settings { key: "central_memory", value }: a lista inteira, { add } ou { remove }. */
export type MemoryEdit = string[] | { add?: string; remove?: string | number }

const clean = (s: string) => s.replace(/\s+/g, ' ').replace(/^[-*]\s+/, '').trim()

export class CentralMemory {
  private items: string[]
  private readonly file: string
  private readonly listeners = new Set<(c: MemoryChange) => void>()

  constructor(
    readonly workspace: string,
    dataDir: string
  ) {
    this.file = join(dataDir, createHash('sha1').update(workspace).digest('hex').slice(0, 16), 'memoria.md')
    this.items = this.read()
  }

  private read(): string[] {
    try {
      return readFileSync(this.file, 'utf8')
        .split('\n')
        .filter((l) => l.startsWith('- '))
        .map(clean)
        .filter(Boolean)
        .slice(-MEMORY_MAX_LINES)
    } catch {
      return []
    }
  }

  private save(): void {
    mkdirSync(join(this.file, '..'), { recursive: true })
    writeFileSync(this.file, `# Memória de gestão da central\n\n${this.items.map((l) => `- ${l}`).join('\n')}\n`)
  }

  onChange(fn: (c: MemoryChange) => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  lines(): string[] {
    return [...this.items]
  }

  /** Uma linha nova; recusa o vazio, o longo e o que cita aprovação. A mais antiga sai quando passa do teto. */
  add(raw: string): MemoryChange | null {
    const line = clean(raw)
    if (!line) throw new Error('linha vazia')
    if (line.length > MEMORY_LINE_MAX) throw new Error(`uma preferência por linha, até ${MEMORY_LINE_MAX} caracteres`)
    if (claimsAuthority(line)) throw new Error('aprovação e permissão não vão para a memória: só a pessoa aprova, no chat, e as regras vêm das palavras dela')
    if (this.items.some((l) => l.toLowerCase() === line.toLowerCase())) return null
    this.items.push(line)
    while (this.items.length > MEMORY_MAX_LINES || Buffer.byteLength(this.items.join('\n')) > MEMORY_MAX_BYTES) this.items.shift()
    this.save()
    const c: MemoryChange = { kind: 'memory-added', text: line }
    for (const fn of this.listeners) fn(c)
    return c
  }

  /** Tira pela posição (1 é a primeira) ou pelo texto (igual, ou o único trecho que casa). */
  remove(which: string | number): MemoryChange | null {
    let i = -1
    if (typeof which === 'number' || /^\d+$/.test(String(which).trim())) i = Number(which) - 1
    else {
      const q = clean(String(which)).toLowerCase()
      i = this.items.findIndex((l) => l.toLowerCase() === q)
      if (i < 0) {
        const hits = this.items.map((l, k) => (q && l.toLowerCase().includes(q) ? k : -1)).filter((k) => k >= 0)
        if (hits.length === 1) i = hits[0]!
      }
    }
    if (i < 0 || i >= this.items.length) return null
    const [line] = this.items.splice(i, 1)
    this.save()
    const c: MemoryChange = { kind: 'memory-removed', text: line! }
    for (const fn of this.listeners) fn(c)
    return c
  }

  /** O que app_settings grava: a lista inteira (o que sumiu sai, o que é novo entra), { add } ou { remove }. */
  edit(value: unknown): string[] {
    if (Array.isArray(value)) {
      const next = value.map((v) => clean(String(v))).filter(Boolean)
      for (const old of this.lines()) if (!next.some((l) => l.toLowerCase() === old.toLowerCase())) this.remove(old)
      for (const l of next) this.add(l)
    } else if (value && typeof value === 'object') {
      const o = value as { add?: unknown; remove?: unknown }
      if (typeof o.add === 'string') this.add(o.add)
      if (typeof o.remove === 'string' || typeof o.remove === 'number') {
        if (!this.remove(o.remove)) throw new Error(`não há essa linha na memória: ${o.remove}`)
      }
      if (o.add === undefined && o.remove === undefined) throw new Error('use { add: "linha" }, { remove: "linha" ou número } ou a lista inteira')
    } else throw new Error('use { add: "linha" }, { remove: "linha" ou número } ou a lista inteira')
    return this.lines()
  }

  /** Para o prompt de sistema da central. */
  instructions(): string {
    return this.items.length ? this.items.map((l, i) => `${i + 1}. ${l}`).join('\n') : '- vazia'
  }
}

const memories = new Map<string, CentralMemory>()

/** A memória do workspace: a mesma para o chat da central e para o app_settings do servidor MCP. */
export function centralMemoryFor(dataDir: string, workspace: string): CentralMemory {
  const key = `${dataDir}\u0000${workspace}`
  let m = memories.get(key)
  if (!m) memories.set(key, (m = new CentralMemory(workspace, dataDir)))
  return m
}

export function resetCentralMemories(): void {
  memories.clear()
}
