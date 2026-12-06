import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = 'packages/core/src'
/**
 * O que o motor pode importar: Node, o próprio pacote, os schemas, o Open Backend, o undici e o marked (o
 * Markdown do "Enviar para…", JS puro e sem dependências).
 */
const ALLOWED = /^(node:|\.{1,2}\/|@vvpost\/schemas$|@vvpost\/open-backend(\/[\w-]+)?$|undici$|marked$)/

/** O Open Backend não importa nada de fora dele, nem o Node: é o que deixa o pacote virar um repositório próprio. */
const OB_ROOT = 'packages/open-backend/src'

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? sources(path) : path.endsWith('.ts') ? [path] : []
  })
}

/** Os imports que saem do pacote em `root`, ou que não passam em `allowed`. */
function offenders(root: string, allowed: RegExp): string[] {
  const out: string[] = []
  for (const file of sources(root)) {
    const text = readFileSync(file, 'utf8')
    for (const m of text.matchAll(/(?:from\s+|(?:^|[\s;(=])import\s*\(?\s*|require\(\s*)['"]([^'"]+)['"]/gm)) {
      const spec = m[1]!
      if (!allowed.test(spec)) out.push(`${file}: ${spec}`)
      // Um caminho relativo não pode sair do pacote.
      if (spec.startsWith('.') && !join(file, '..', spec).startsWith(join(root))) out.push(`${file}: ${spec}`)
    }
  }
  return out
}

describe('@vvpost/core', () => {
  it('só importa Node, o próprio pacote, @vvpost/schemas, @vvpost/open-backend, undici e marked (nada do app, do Electron ou do renderer)', () => {
    expect(offenders(ROOT, ALLOWED)).toEqual([])
  })
})

describe('@vvpost/open-backend', () => {
  it('só importa o próprio pacote', () => {
    expect(offenders(OB_ROOT, /^\.{1,2}\//)).toEqual([])
  })
})
