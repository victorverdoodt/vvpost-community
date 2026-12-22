import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { setPluginDocFolders, setPluginDocTypes, type PluginDocType } from '@vvpost/core/docs'
import { composeDocumentation } from '@vvpost/core/docs/compose'
import { mergeTypeOutput, readTypeOutput, typeOutputConfig } from '@vvpost/core/docs/type-output'
import { loadFlows } from '@vvpost/core/flows/workspace'
import { validatePluginManifest } from '@vvpost/schemas'
import { main, type Io } from '../src/main/cli'

// Saída por tipo de documento (L7): o formato que um tipo de plugin traz (contributes.docTypes[].output) fica por baixo
// do vvpost.docs.json quando o documento do projeto é uma página do tipo.

const dirs: string[] = []
afterEach(() => {
  setPluginDocFolders(null)
  setPluginDocTypes(null)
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

const MANUAL: PluginDocType = {
  pluginId: 'kit-teste',
  id: 'manual-usuario',
  title: 'Manual de usuário',
  base: 'plugin:kit-teste/tipos/manual.md',
  output: 'plugin:kit-teste/tipos/manual.saida.json'
}

const OUTPUT = {
  subtitle: 'Manual do usuário',
  cover: true,
  toc: false,
  page: { size: 'A4', orientation: 'portrait', margins: 'narrow' },
  footer: { left: '{{title}}', right: '{{page}}' },
  design: {
    css: 'manual/tema.css',
    frame: 'manual/pagina.html',
    icons: 'manual/icones',
    fonts: [{ family: 'Russo One', file: 'manual/fontes/RussoOne.ttf' }]
  }
}

function plugin(output: unknown = OUTPUT, types: PluginDocType[] = [MANUAL]): string {
  const dir = folder('vvpost-plugin-saida-', {
    'tipos/manual.md': '---\nrequires: Segurança\n---\n## Segurança\n\nLeia antes.\n',
    'tipos/manual.saida.json': typeof output === 'string' ? output : JSON.stringify(output),
    'manual/tema.css': '.page { color: black; }\n'
  })
  setPluginDocFolders(async () => ({ 'kit-teste': dir }))
  setPluginDocTypes(async () => types)
  return dir
}

const PAGE = '---\ntype: manual-usuario\n---\n## Segurança\n\nNão apoie mais peso que o indicado.\n'

describe('saída por tipo de documento', () => {
  it('o arquivo do tipo: só os campos de formato, com os caminhos do design na pasta do plugin', async () => {
    plugin({ ...OUTPUT, title: 'Do tipo', source: 'docs/outro.md' })
    const { config, issues } = await readTypeOutput(MANUAL.output!)
    expect(config.title).toBeUndefined()
    expect(config.source).toBeUndefined()
    expect(issues).toHaveLength(2)
    expect(issues[0]).toContain('"title" é do projeto')
    expect(config.design).toEqual({
      css: 'plugin:kit-teste/manual/tema.css',
      frame: 'plugin:kit-teste/manual/pagina.html',
      icons: 'plugin:kit-teste/manual/icones',
      fonts: [{ family: 'Russo One', file: 'plugin:kit-teste/manual/fontes/RussoOne.ttf' }]
    })
  })

  it('o que o vvpost.docs.json escreve vale mais, campo a campo, e o page dentro dele', () => {
    const { config, fields } = mergeTypeOutput(
      { cover: true, toc: false, subtitle: 'Do tipo', page: { size: 'A4', margins: 'narrow' } },
      { title: 'Ybytu', toc: true, page: { orientation: 'landscape' } }
    )
    expect(config).toEqual({ title: 'Ybytu', toc: true, cover: true, subtitle: 'Do tipo', page: { size: 'A4', margins: 'narrow', orientation: 'landscape' } })
    expect(fields.sort()).toEqual(['cover', 'page', 'subtitle'])
  })

  it('a página do tipo recebe o formato; página sem tipo, tipo sem output ou plugin desligado ficam como estão', async () => {
    plugin()
    const typed = await typeOutputConfig({ title: 'Ybytu' }, PAGE)
    expect(typed.type).toBe('kit-teste/manual-usuario')
    expect(typed.config.title).toBe('Ybytu')
    expect(typed.config.design?.css).toBe('plugin:kit-teste/manual/tema.css')
    expect(typed.config.page).toEqual({ size: 'A4', orientation: 'portrait', margins: 'narrow' })

    expect(await typeOutputConfig({ title: 'Ybytu' }, '## Sem tipo\n')).toEqual({ config: { title: 'Ybytu' }, fields: [], issues: [] })
    setPluginDocTypes(async () => [{ ...MANUAL, output: undefined }])
    expect((await typeOutputConfig({}, PAGE)).type).toBeUndefined()
    setPluginDocTypes(null)
    expect(await typeOutputConfig({ toc: true }, PAGE)).toEqual({ config: { toc: true }, fields: [], issues: [] })
  })

  it('arquivo de saída inválido: vale o modelo do projeto, com o problema nos diagnósticos da montagem', async () => {
    plugin({ page: { size: 'A9' } })
    const dir = folder('vvpost-ws-', { 'docs/manual.md': PAGE })
    const composed = await composeDocumentation(await loadWorkspace(dir), await loadFlows(dir), { source: PAGE, sourceFile: 'docs/manual.md', config: { title: 'Ybytu' } })
    expect(composed.output).toBeUndefined()
    expect(composed.diagnostics.some((d) => d.severity === 'warning' && d.message.includes('manual.saida.json'))).toBe(true)
  })

  it('a montagem do documento do projeto devolve o formato da saída e aplica o sumário e a capa do tipo', async () => {
    plugin({ cover: true, toc: false, subtitle: 'Manual do usuário', page: { size: 'Letter' } })
    const dir = folder('vvpost-ws-', { 'docs/manual.md': PAGE })
    const composed = await composeDocumentation(await loadWorkspace(dir), await loadFlows(dir), { source: PAGE, sourceFile: 'docs/manual.md', config: { title: 'Ybytu' } })
    expect(composed.output).toEqual({
      type: 'kit-teste/manual-usuario',
      fields: ['subtitle', 'cover', 'toc', 'page'],
      config: { title: 'Ybytu', subtitle: 'Manual do usuário', cover: true, toc: false, page: { size: 'Letter' } }
    })
    // toc: false do tipo: sem sumário; o subtítulo do tipo no bloco de título.
    expect(composed.markdown).toContain('_Manual do usuário_')
    expect(composed.markdown).not.toMatch(/Sumário|Conteúdo/)
    // A página do repositório (bare) sai como foi escrita, sem o formato do tipo.
    const bare = await composeDocumentation(await loadWorkspace(dir), await loadFlows(dir), { source: PAGE, sourceFile: 'docs/manual.md', config: {}, bare: true })
    expect(bare.output).toBeUndefined()
  })

  it('vvpost docs types mostra o arquivo e os campos da saída do tipo', async () => {
    plugin()
    const dir = folder('vvpost-ws-', {})
    let stdout = ''
    const io: Io = { stdout: (x) => (stdout += x), stderr: () => {}, env: { VVPOST_LOCALE: 'pt-BR', VVPOST_NO_PLUGINS: '1' }, cwd: dir, isTTY: false, appDir: dir }
    expect(await main(['docs', 'types', '--workspace', dir, '--json', '-'], io)).toBe(0)
    const [type] = JSON.parse(stdout).types
    expect(type.outputFile).toBe('plugin:kit-teste/tipos/manual.saida.json')
    expect(Object.keys(type.output)).toEqual(['subtitle', 'cover', 'toc', 'page', 'footer', 'design'])
    expect(type.output.design.css).toBe('plugin:kit-teste/manual/tema.css')
  })

  it('o manifesto: output do tipo é um .json dentro da pasta de docFiles', () => {
    const manifest = (output: string) => ({
      id: 'kit-teste',
      name: 'Kit',
      version: '1.0.0',
      main: 'index.js',
      apiVersion: 1,
      contributes: { docFiles: { folder: 'docs' }, docTypes: [{ id: 'manual-usuario', title: 'Manual', base: 'tipos/manual.md', output }] }
    })
    expect(validatePluginManifest(manifest('tipos/manual.saida.json')).ok).toBe(true)
    expect(validatePluginManifest(manifest('tipos/manual.saida.yaml')).ok).toBe(false)
    expect(validatePluginManifest(manifest('../fora.json')).ok).toBe(false)
  })
})
