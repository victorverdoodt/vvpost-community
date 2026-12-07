import { execFile, spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { promisify } from 'node:util'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { codeRoot, repoRoot } from '@vvpost/core/docs/codemap'
import { specRoot } from './index'
import { isUrl, parseImportText } from './source'
import { t } from '../i18n'

/**
 * O sync num passo só (docs/openapi-sync.md): a spec que o código gera é regenerada pelo comando do próprio projeto
 * (`source.command` do conector vinculado, como `python exportar_spec.py vvpost/openapi/api.json` ou o build), e o
 * campo que mudou de nome na spec (um sai e outro entra no mesmo schema, com a mesma forma) vira a troca do nome nos
 * fluxos, exemplos e páginas. Sem IA: o mesmo passo serve ao agente (sync_code) e à pessoa (vvpost sync).
 */

const COMMAND_TIMEOUT_MS = 180_000
const MAX_OUTPUT = 4000

export interface SpecCommandRun {
  connector: string
  command: string
  ok: boolean
  /** O fim da saída, quando o comando falhou. */
  output?: string
}

export interface FieldRename {
  from: string
  to: string
  /** Os schemas da spec em que o campo mudou de nome. */
  schemas: string[]
}

export interface SpecRegeneration {
  ran: SpecCommandRun[]
  renames: FieldRename[]
}

interface SpecFile {
  connector: string
  location: string
  path: string
  command?: string
}

async function linkedSpecFiles(dir: string, only?: readonly string[]): Promise<SpecFile[]> {
  const ws = await loadWorkspace(dir)
  const out = new Map<string, SpecFile>()
  for (const c of ws.connectors.values()) {
    if (ws.shared?.has(c.id) || !c.source || specRoot(ws.connectors, c.id) !== c) continue
    if (only?.length && !only.some((id) => id === c.id || specRoot(ws.connectors, id) === c)) continue
    if (isUrl(c.source.location)) continue
    const path = isAbsolute(c.source.location) ? c.source.location : resolve(dir, c.source.location)
    out.set(c.id, { connector: c.id, location: c.source.location, path, ...(c.source.command && { command: c.source.command }) })
  }
  return [...out.values()]
}

function runCommand(command: string, cwd: string, signal?: AbortSignal): Promise<{ code: number | null; output: string }> {
  return new Promise((done) => {
    let output = ''
    const keep = (b: Buffer) => {
      output = (output + b.toString('utf8')).slice(-MAX_OUTPUT)
    }
    const child = spawn(command, { cwd, shell: true, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, ...(signal && { signal }) })
    const timer = setTimeout(() => child.kill('SIGTERM'), COMMAND_TIMEOUT_MS)
    child.stdout.on('data', keep)
    child.stderr.on('data', keep)
    child.once('error', (err) => {
      clearTimeout(timer)
      done({ code: -1, output: `${output}${err.message}` })
    })
    child.once('close', (code) => {
      clearTimeout(timer)
      done({ code, output })
    })
  })
}

async function gitText(root: string, path: string): Promise<string | null> {
  const rel = relative(root, path).split(sep).join('/')
  if (rel.startsWith('..')) return null
  try {
    const { stdout } = await promisify(execFile)('git', ['show', `HEAD:${rel}`], { cwd: root, maxBuffer: 64 * 1024 * 1024 })
    return stdout
  } catch {
    return null
  }
}

/**
 * Regenera as specs locais vinculadas (só as que têm `source.command`, cada comando uma vez, na raiz do repositório do código)
 * e devolve os campos renomeados entre a spec de antes e a de agora. A de antes é a do disco antes do comando; se o
 * comando não mudou nada (a spec já tinha sido regenerada), a do último commit.
 */
export async function regenerateSpecs(dir: string, options: { connectors?: readonly string[]; run?: boolean; signal?: AbortSignal } = {}): Promise<SpecRegeneration> {
  const files = await linkedSpecFiles(dir, options.connectors)
  // O comando roda no repositório do código (code.root, com a documentação num repositório separado); a spec de antes
  // sai do Git do repositório em que ela está.
  const root = codeRoot(dir)
  const before = new Map<string, string | null>()
  for (const f of files) before.set(f.path, await readFile(f.path, 'utf8').catch(() => null))
  const ran: SpecCommandRun[] = []
  if (options.run !== false) {
    const done = new Set<string>()
    for (const f of files) {
      if (!f.command || done.has(f.command)) continue
      done.add(f.command)
      const r = await runCommand(f.command, root, options.signal)
      ran.push({ connector: f.connector, command: f.command, ok: r.code === 0, ...(r.code !== 0 && { output: r.output.trim() || t('saiu com o código {code}', { code: String(r.code) }) }) })
    }
  }
  const renames: FieldRename[] = []
  for (const f of files) {
    const now = await readFile(f.path, 'utf8').catch(() => null)
    if (now === null) continue
    let old = before.get(f.path) ?? null
    if (old === now) old = (await gitText(root, f.path)) ?? (await gitText(repoRoot(dirname(f.path)), f.path))
    if (old === null || old === now) continue
    try {
      renames.push(...fieldRenames(parseImportText(old, f.path), parseImportText(now, f.path)))
    } catch {
      // spec de antes ou de agora ilegível: o sync da spec relata o erro
    }
  }
  return { ran, renames: mergeRenames(renames) }
}

type Json = Record<string, unknown>
const isObject = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v)

/** Os schemas nomeados da spec (OpenAPI 3 components.schemas, Swagger 2 definitions). */
function namedSchemas(spec: unknown): Map<string, Json> {
  const out = new Map<string, Json>()
  if (!isObject(spec)) return out
  const groups = [isObject(spec['components']) ? spec['components']['schemas'] : undefined, spec['definitions']]
  for (const g of groups) if (isObject(g)) for (const [name, s] of Object.entries(g)) if (isObject(s)) out.set(name, s)
  return out
}

/** As propriedades de um schema, com as do allOf. */
function propsOf(schema: Json): Map<string, unknown> {
  const out = new Map<string, unknown>()
  const walk = (s: unknown, depth: number) => {
    if (!isObject(s) || depth > 4) return
    if (isObject(s['properties'])) for (const [k, v] of Object.entries(s['properties'])) out.set(k, v)
    if (Array.isArray(s['allOf'])) for (const x of s['allOf']) walk(x, depth + 1)
  }
  walk(schema, 0)
  return out
}

const TEXT_KEYS = new Set(['description', 'title', 'example', 'examples', 'x-vvpost'])
/** A forma de um campo, sem os textos: dois campos com a mesma forma são o mesmo campo com outro nome. */
function shape(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(shape).join(',')}]`
  if (!isObject(v)) return JSON.stringify(v ?? null)
  return `{${Object.keys(v)
    .filter((k) => !TEXT_KEYS.has(k))
    .sort()
    .map((k) => `${JSON.stringify(k)}:${shape(v[k])}`)
    .join(',')}}`
}

/**
 * Os campos que mudaram de nome entre duas versões de uma spec: num schema que existe nas duas, saiu exatamente um
 * campo e entrou exatamente um, com a mesma forma (tipo, formato, limites; textos não contam), e o nome de antes não
 * aparece mais em schema nenhum da spec nova. Qualquer dúvida (dois saíram, a forma mudou) não é rename: o sync da
 * spec aplica o contrato e a pessoa decide o resto.
 */
export function fieldRenames(oldSpec: unknown, newSpec: unknown): FieldRename[] {
  const oldSchemas = namedSchemas(oldSpec)
  const newSchemas = namedSchemas(newSpec)
  const stillUsed = new Set<string>()
  for (const s of newSchemas.values()) for (const k of propsOf(s).keys()) stillUsed.add(k)
  const out: FieldRename[] = []
  for (const [name, before] of oldSchemas) {
    const after = newSchemas.get(name)
    if (!after) continue
    const a = propsOf(before)
    const b = propsOf(after)
    const removed = [...a.keys()].filter((k) => !b.has(k))
    const added = [...b.keys()].filter((k) => !a.has(k))
    if (removed.length !== 1 || added.length !== 1) continue
    const [from, to] = [removed[0]!, added[0]!]
    if (from.length < 2 || stillUsed.has(from) || shape(a.get(from)) !== shape(b.get(to))) continue
    out.push({ from, to, schemas: [name] })
  }
  return mergeRenames(out)
}

/** Junta o mesmo rename de vários schemas; um nome que foi para dois nomes diferentes não é rename. */
function mergeRenames(list: FieldRename[]): FieldRename[] {
  const by = new Map<string, FieldRename | null>()
  for (const r of list) {
    const cur = by.get(r.from)
    if (cur === null) continue
    if (!cur) by.set(r.from, { ...r, schemas: [...r.schemas] })
    else if (cur.to !== r.to) by.set(r.from, null)
    else cur.schemas.push(...r.schemas.filter((s) => !cur.schemas.includes(s)))
  }
  return [...by.values()].filter((r): r is FieldRename => !!r)
}
