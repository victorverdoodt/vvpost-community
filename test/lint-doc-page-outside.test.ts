import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { loadFlows } from '@vvpost/core/flows/workspace'
import { buildLintDocument } from '@vvpost/core/lint/document'

// Página criada em docs/ que nada inclui no documento do projeto: não sai no PDF nem no site (benchmark #127).
const base = mkdtempSync(join(tmpdir(), 'vvpost-outside-'))
afterAll(() => rmSync(base, { recursive: true, force: true }))

let hints: string[] = []

async function fora(files: Record<string, string>): Promise<string[]> {
  const dir = mkdtempSync(join(base, 'ws-'))
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, f)), { recursive: true })
    writeFileSync(join(dir, f), text)
  }
  const ws = await loadWorkspace(dir)
  const flows = await loadFlows(dir)
  const drift = ((await buildLintDocument(ws, flows)).data as { drift: { code: string; file: string; hint?: string }[] }).drift
  hints = drift.filter((d) => d.code === 'doc-page-outside').map((d) => d.hint ?? '')
  return drift.filter((d) => d.code === 'doc-page-outside').map((d) => d.file).sort()
}

describe('doc-page-outside', () => {
  it('acusa a página que nada inclui e aceita a incluída, a citada por cell, a tradução e o modelo', async () => {
    expect(
      await fora({
        'docs/projeto.md': '# Projeto\n\n{{> include docs/guia.md}}\n\n{{> cell docs/erros.md CODIGO}}\n',
        'docs/guia.md': '# Guia\n\n{{> include ./guias/passo.md#Começo}}\n',
        'docs/guias/passo.md': '# Passo\n\n## Começo\n\nTexto.\n',
        'docs/erros.md': '| Código | Texto |\n| --- | --- |\n| CODIGO | x |\n',
        'docs/guia.en.md': '# Guide\n',
        'docs/templates/pagina.md': '# Modelo\n',
        'docs/visao-geral.md': '# Visão geral\n\n[link](guia.md)\n'
      })
    ).toEqual(['docs/visao-geral.md'])
    // A dica traz a diretiva pronta, com o arquivo (antes saía {file} sem trocar).
    expect(hints[0]).toContain('{{> include docs/visao-geral.md}}')
  })

  it('o vvpost.publish.json também leva a página ao leitor, e sem documento-fonte nada é acusado', async () => {
    const publish = { targets: [{ id: 'pasta', provider: 'folder', destination: 'saida', structure: [{ page: 'Guias', children: [{ pages: 'docs/guias/*.md' }] }, { page: 'Solta', source: 'docs/solta.md' }] }] }
    expect(
      await fora({
        'docs/projeto.md': '# Projeto\n',
        'docs/guias/a.md': '# A\n',
        'docs/solta.md': '# Solta\n',
        'docs/outra.md': '# Outra\n',
        'vvpost.publish.json': JSON.stringify(publish)
      })
    ).toEqual(['docs/outra.md'])
    expect(await fora({ 'docs/guia.md': '# Guia\n' })).toEqual([])
  })
})
