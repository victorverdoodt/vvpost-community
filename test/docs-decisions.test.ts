import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { decisionsDrift } from '@vvpost/core/docs'
import { lintWorkspace } from '../src/main/lint'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function workspace(files: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-adr-'))
  dirs.push(dir)
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), typeof data === 'string' ? data : JSON.stringify(data, null, 2))
  }
  return dir
}

const catalog = {
  connectors: new Set(['frete']),
  endpoints: new Set(['frete/cotar']),
  flows: new Set(['checkout']),
  fact: (kind: string, name: string) => (kind === 'table' ? name === 'cotacoes' : undefined)
}
const found = (pages: Record<string, string>) =>
  decisionsDrift(Object.entries(pages).map(([file, text]) => ({ file, text })), catalog).map((f) => `${f.code} ${f.file}:${f.line} ${f.label}`)

describe('ADRs e o afeta: pelo cabeçalho', () => {
  it('substitui: o id que não existe e a substituída que segue aceita; pelo id ou pelo caminho', () => {
    expect(
      found({
        'docs/adr/1.md': '---\ntipo: adr\nid: adr-1\nstatus: aceita\n---\n# Um\n',
        'docs/adr/2.md': '---\ntipo: adr\nid: adr-2\nstatus: substituída (por adr-3)\n---\n# Dois\n',
        'docs/adr/3.md': '---\ntipo: adr\nid: adr-3\nstatus: aceita\nsubstitui: adr-2, ./1.md, adr-9\n---\n# Três\n'
      })
    ).toEqual(['doc-supersedes docs/adr/1.md:4 adr-1', 'doc-supersedes-missing docs/adr/3.md:5 adr-9'])
    expect(found({ 'docs/a.md': '---\nid: a\nstatus: superseded\n---\n', 'docs/b.md': '---\nsupersedes: a\n---\n' })).toEqual([])
  })

  it('afeta: o conector, o endpoint, o fluxo e o fato que não existem; tipo desconhecido e texto livre ficam', () => {
    expect(
      found({
        'docs/adr/5.md': '---\ntipo: adr\nid: adr-5\nafeta: connector:frete, connector:correio, endpoint:frete/cotar, endpoint:frete/rastrear, flow:checkout, fluxo:devolucao, table:cotacoes, table:entregas, queue:x, time de logística\n---\n# Cinco\n'
      })
    ).toEqual([
      'doc-affects-missing docs/adr/5.md:4 connector:correio',
      'doc-affects-missing docs/adr/5.md:4 endpoint:frete/rastrear',
      'doc-affects-missing docs/adr/5.md:4 fluxo:devolucao',
      'doc-affects-missing docs/adr/5.md:4 table:entregas'
    ])
  })

  it('entra no lint do workspace com os fatos do código', async () => {
    const dir = workspace({
      '.git/HEAD': 'ref: refs/heads/main\n',
      'src/db/migrations/0001.sql': 'CREATE TABLE cotacoes (id text);\n',
      'api/vvpost.workspace.json': { version: 1 },
      'api/docs/adr/1.md': '---\ntipo: adr\nid: adr-1\nstatus: aceita\nafeta: table:cotacoes, table:sumiu\n---\n# Um\n',
      'api/docs/adr/2.md': '---\ntipo: adr\nid: adr-2\nsubstitui: adr-1\n---\n# Dois\n'
    })
    const result = await lintWorkspace(join(dir, 'api'))
    const codes = result.findings.filter((f) => f.code === 'doc-supersedes' || f.code === 'doc-affects-missing').map((f) => `${f.code} ${f.severity} ${f.file}:${f.line} ${f.label}`)
    expect(codes.sort()).toEqual(['doc-affects-missing error docs/adr/1.md:5 table:sumiu', 'doc-supersedes warn docs/adr/1.md:4 adr-1'])
  })
})
