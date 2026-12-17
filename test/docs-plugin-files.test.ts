import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { composeDocumentation, extendsPath, listDocTemplates, setPluginDocFolders } from '@vvpost/core/docs'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { loadFlows } from '@vvpost/core/flows/workspace'
import { lintWorkspace, loadRuleset } from '../src/main/lint'

const dirs: string[] = []
afterEach(() => {
  setPluginDocFolders(null)
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function folder(prefix: string, files: Record<string, string>): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)))
  dirs.push(dir)
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  return dir
}

const BASE = '## Segurança\n\nLeia antes de usar.\n\n{{> include ./trechos/garantia.md}}\n\n## Montagem\n\nPasso a passo.\n'

/** O plugin `kit-teste` com a pasta de documentação ligada. */
function plugin(files: Record<string, string> = {}): string {
  const dir = folder('vvpost-plugin-docs-', {
    'modelos/manual.md': BASE,
    'modelos/trechos/garantia.md': 'Garantia de 90 dias.\n',
    'widgets/previa.html': '<div id="p">prévia</div>',
    ...files
  })
  setPluginDocFolders(async () => ({ 'kit-teste': dir }))
  return dir
}

async function compose(dir: string, source: string) {
  const ws = await loadWorkspace(dir)
  return composeDocumentation(ws, await loadFlows(dir), { projectName: 'Ybytu', source, sourceFile: 'docs/manual.md', config: { toc: false } })
}

describe('arquivos de documentação dos plugins nas páginas (plugin:<id>/...)', () => {
  it('a página herda a base do plugin, com o include relativo resolvido dentro do plugin e a origem das seções', async () => {
    plugin()
    const dir = folder('vvpost-ws-', {})
    const composed = await compose(dir, '---\nextends: plugin:kit-teste/modelos/manual.md\n---\n## Montagem\n\nEncaixe a tampa.\n')
    expect(composed.diagnostics).toEqual([])
    expect(composed.markdown).toContain('Leia antes de usar.')
    expect(composed.markdown).toContain('Garantia de 90 dias.')
    expect(composed.markdown).toContain('Encaixe a tampa.')
    expect(composed.markdown).not.toContain('Passo a passo.')
    expect(composed.sections?.map((s) => `${s.origin} ${s.title} ${s.file}`)).toEqual([
      'inherited Segurança plugin:kit-teste/modelos/manual.md',
      'overridden Montagem docs/manual.md'
    ])
    expect(composed.includes).toContain('plugin:kit-teste/modelos/trechos/garantia.md')
  })

  it('o lint aceita a página que herda do plugin, sem achado sobre o caminho plugin:', async () => {
    plugin()
    const dir = folder('vvpost-ws-', {
      'vvpost.docs.json': JSON.stringify({ source: 'docs/manual.md' }),
      'docs/manual.md': '---\nextends: plugin:kit-teste/modelos/manual.md\n---\n## Montagem\n\nEncaixe a tampa.\n'
    })
    const { findings } = await lintWorkspace(dir, { noHistory: true })
    expect(findings.filter((f) => /plugin:/.test(`${f.message} ${f.file ?? ''}`)).map((f) => `${f.code} ${f.message}`)).toEqual([])
  })

  it('include e widget do plugin entram na página; o widget só de uma pasta widgets/', async () => {
    plugin({ 'outros/solto.html': '<p>x</p>' })
    const dir = folder('vvpost-ws-', {})
    const ok = await compose(dir, '# Manual\n\n{{> include plugin:kit-teste/modelos/trechos/garantia.md}}\n\n{{> widget plugin:kit-teste/widgets/previa.html escala=2}}\n')
    expect(ok.diagnostics).toEqual([])
    expect(ok.markdown).toContain('Garantia de 90 dias.')
    expect(ok.markdown).toContain('<div id="p">prévia</div>')
    const bad = await compose(dir, '# Manual\n\n{{> widget plugin:kit-teste/outros/solto.html}}\n')
    expect(bad.diagnostics.map((d) => d.message).join('\n')).toMatch(/widget lê arquivos de docs\/widgets\//)
  })

  it('sair da pasta do plugin, plugin desligado e arquivo que não existe viram erro com o caminho', async () => {
    expect(extendsPath('../../fora.md', 'plugin:kit-teste/modelos/manual.md')).toMatch(/^\.\./)
    expect(extendsPath('./trechos/a.md', 'plugin:kit-teste/modelos/manual.md')).toBe('plugin:kit-teste/modelos/trechos/a.md')
    expect(extendsPath('../a.md', 'plugin:kit-teste/modelos/manual.md')).toBe('plugin:kit-teste/a.md')
    const outside = folder('vvpost-fora-', { 'segredo.md': 'não pode' })
    const root = plugin()
    symlinkSync(join(outside, 'segredo.md'), join(root, 'modelos', 'link.md'))
    const dir = folder('vvpost-ws-', {})
    const messages = async (source: string) => (await compose(dir, source)).diagnostics.map((d) => d.message).join('\n')
    expect(await messages('# M\n\n{{> include plugin:kit-teste/modelos/link.md}}\n')).toMatch(/sai da pasta do plugin kit-teste/)
    expect(await messages('# M\n\n{{> include plugin:kit-teste/modelos/nada.md}}\n')).toMatch(/não existe no plugin kit-teste/)
    expect(await messages('# M\n\n{{> include plugin:kit-teste/../x.md}}\n')).toMatch(/caminho inválido dentro do plugin/)
    expect(await messages('# M\n\n{{> include plugin:outro/a.md}}\n')).toMatch(/o plugin outro não está instalado e ligado/)
    setPluginDocFolders(null)
    expect(await messages('---\nextends: plugin:kit-teste/modelos/manual.md\n---\n## A\n\nb\n')).toMatch(/o plugin kit-teste não está instalado e ligado/)
  })

  it('os modelos de documento do plugin (templates/*.doc-template.vvpost.json) entram na lista com a origem plugin', async () => {
    plugin({
      'templates/manual.doc-template.vvpost.json': JSON.stringify({ name: 'Manual de usuário', description: 'O manual do kit', config: { cover: true }, source: '---\nextends: plugin:kit-teste/modelos/manual.md\n---\n' }),
      'templates/quebrado.doc-template.vvpost.json': '{'
    })
    const dir = folder('vvpost-ws-', {})
    const { templates, issues } = await listDocTemplates(dir)
    const mine = templates.filter((t) => t.origin === 'plugin')
    expect(mine.map((t) => `${t.id} ${t.name}`)).toEqual(['plugin:kit-teste/templates/manual.doc-template.vvpost.json Manual de usuário'])
    expect(issues.map((i) => i.file)).toEqual(['plugin:kit-teste/templates/quebrado.doc-template.vvpost.json'])
  })

  it('o ruleset do projeto estende o do plugin, que só estende os do próprio plugin ou os embutidos', async () => {
    plugin({
      'regras/ruleset.yaml': 'extends: ./base.yaml\nrules:\n  c4-connector-missing: error\n',
      'regras/base.yaml': 'extends: vvpost:recommended\n',
      'regras/fora.yaml': 'extends: ../../../x.yaml\n'
    })
    const dir = folder('vvpost-ws-', { '.vvpost/ruleset.yaml': 'extends: plugin:kit-teste/regras/ruleset.yaml\n' })
    const { ruleset } = await loadRuleset(dir)
    expect(ruleset.files).toEqual(expect.arrayContaining(['plugin:kit-teste/regras/ruleset.yaml', 'plugin:kit-teste/regras/base.yaml']))
    expect(ruleset.severity.get('c4-connector-missing')).toBe('error')
    const bad = folder('vvpost-ws-', { '.vvpost/ruleset.yaml': 'extends: plugin:kit-teste/regras/fora.yaml\n' })
    await expect(loadRuleset(bad)).rejects.toThrow(/só estende os do próprio plugin/)
  })
})
