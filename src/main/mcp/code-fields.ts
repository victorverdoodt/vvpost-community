import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { promisify } from 'node:util'
import type { LoadedWorkspace } from '@vvpost/core/connectors/workspace'

/**
 * Campo do catálogo que saiu do código: com a spec escrita à mão (sem source.command), o sync_code não tem spec nova
 * para comparar, e um campo renomeado no código (cep → cepEntrega) ficava no catálogo com o sync dizendo que estava
 * tudo em dia (medido no benchmark da Loja). Aqui o diff do código mostra o nome que saiu, e o pending diz o que fazer.
 */

export interface CodeFieldGone {
  field: string
  /** O nome novo: o único que entrou no lugar (contém o antigo, ou o antigo o contém). */
  to: string
  files: string[]
}

const WORD = /[A-Za-z_][A-Za-z0-9_]*/g

/** Os nomes de propriedade dos schemas do catálogo (bodySchema, respostas, schemas compartilhados). */
export function catalogFields(ws: LoadedWorkspace): Set<string> {
  const out = new Set<string>()
  const walk = (v: unknown, depth: number) => {
    if (!v || typeof v !== 'object' || depth > 40) return
    if (Array.isArray(v)) return v.forEach((x) => walk(x, depth + 1))
    const o = v as Record<string, unknown>
    const props = o['properties']
    if (props && typeof props === 'object' && !Array.isArray(props)) for (const k of Object.keys(props)) out.add(k)
    for (const x of Object.values(o)) walk(x, depth + 1)
  }
  for (const c of ws.connectors.values()) walk(c.endpoints, 0)
  for (const s of ws.schemas?.values() ?? []) walk(s.schema, 0)
  return out
}

/** Os nomes que saíram de cada arquivo do diff (-U0) e não entraram em nenhuma linha nova dele. */
export function removedWords(diff: string): Map<string, { removed: Set<string>; added: Set<string> }> {
  const files = new Map<string, { removed: Set<string>; added: Set<string> }>()
  let cur: { removed: Set<string>; added: Set<string> } | undefined
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) {
      const path = line.slice(4).replace(/^b\//, '')
      cur = path === '/dev/null' ? undefined : { removed: new Set(), added: new Set() }
      if (cur) files.set(path, cur)
      continue
    }
    if (!cur || line.startsWith('--- ')) continue
    if (line.startsWith('-')) for (const w of line.slice(1).match(WORD) ?? []) cur.removed.add(w)
    else if (line.startsWith('+')) for (const w of line.slice(1).match(WORD) ?? []) cur.added.add(w)
  }
  return files
}

/** Os campos do catálogo que saíram do código desde `base`, fora do workspace do VVPost. */
export async function codeFieldsGone(root: string, workspaceDir: string, base: string, fields: Set<string>): Promise<CodeFieldGone[]> {
  const ws = relative(root, workspaceDir).split(sep).join('/')
  let diff: string
  try {
    const args = ['diff', '-U0', '--no-color', '--no-ext-diff', base, '--', '.', ...(ws && !ws.startsWith('..') ? [`:(exclude)${ws}`] : [])]
    diff = (await promisify(execFile)('git', args, { cwd: root, maxBuffer: 32 * 1024 * 1024 })).stdout
  } catch {
    return []
  }
  const gone = new Map<string, { field: string; files: string[] }>()
  const news = new Map<string, Set<string>>()
  for (const [file, { removed, added }] of removedWords(diff)) {
    const now = await readFile(join(root, file), 'utf8').catch(() => '')
    const present = new Set(now.match(WORD) ?? [])
    for (const w of removed) {
      // Segue no arquivo (em outra linha): não saiu.
      if (w.length < 2 || !fields.has(w) || added.has(w) || present.has(w)) continue
      const g = gone.get(w) ?? { field: w, files: [] }
      g.files.push(file)
      gone.set(w, g)
      const lw = w.toLowerCase()
      const set = news.get(w) ?? new Set()
      // O nome novo tem 3 letras ou mais: "s" (uma variável curta do teste) cabia em "precoCentavos" e virava um rename falso.
      for (const a of added) if (a.length >= 3 && !removed.has(a) && a !== w && (a.toLowerCase().includes(lw) || lw.includes(a.toLowerCase())) && !fields.has(a)) set.add(a)
      news.set(w, set)
    }
  }
  // Só o rename (um nome novo no lugar): um campo que só saiu pode ser de uma integração removida, que segue no catálogo.
  return [...gone.values()].flatMap((g) => {
    const n = news.get(g.field)
    return n?.size === 1 ? [{ ...g, to: [...n][0]! }] : []
  })
}
