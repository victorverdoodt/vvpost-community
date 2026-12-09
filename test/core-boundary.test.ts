import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = 'packages/core/src'
/**
 * O que o motor pode importar: Node, o próprio pacote, os schemas, o Open Backend, o undici e o marked (o
 * Markdown do "Enviar para…", JS puro e sem dependências) e o ML-DSA-65 e o ML-KEM-768 do @noble/post-quantum (a
 * assinatura e o envelope pós-quânticos onde o node:crypto não tem, no Node 22 e no Electron; JS puro, dependências só do
 * próprio @noble).
 */
const ALLOWED = /^(node:|\.{1,2}\/|@vvpost\/schemas$|@vvpost\/open-backend(\/[\w-]+)?$|undici$|marked$|@noble\/post-quantum\/ml-(dsa|kem)\.js$)/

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
  it('só importa Node, o próprio pacote, @vvpost/schemas, @vvpost/open-backend, undici, marked e o ML-DSA e o ML-KEM do @noble (nada do app, do Electron ou do renderer)', () => {
    expect(offenders(ROOT, ALLOWED)).toEqual([])
  })
})
