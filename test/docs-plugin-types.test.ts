import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { composeDocumentation, listDocTemplates, setPluginDocFolders, setPluginDocTypes, type PluginDocType } from '@vvpost/core/docs'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { loadFlows } from '@vvpost/core/flows/workspace'
import { validatePluginManifest } from '@vvpost/schemas'
import { main, type Io } from '../src/main/cli'
import { lintWorkspace } from '../src/main/lint'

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

const BASE = '---\nrequires: Montagem\n---\n## Segurança\n\nLeia antes de usar.\n\n## Montagem\n\nPasso a passo.\n'

const MANUAL: PluginDocType = {
  pluginId: 'kit-teste',
  id: 'manual-usuario',
  title: 'Manual de usuário',
  base: 'plugin:kit-teste/tipos/manual.md',
  guide: 'plugin:kit-teste/tipos/manual.guia.md',
  figures: { min: { explodida: 1 } }
}

/** O plugin `kit-teste` com a pasta de documentação e os tipos ligados. */
function plugin(types: PluginDocType[] = [MANUAL]): string {
  const dir = folder('vvpost-plugin-tipos-', { 'tipos/manual.md': BASE, 'tipos/manual.guia.md': 'Escreva para quem nunca viu o produto.\n' })
  setPluginDocFolders(async () => ({ 'kit-teste': dir, outro: dir }))
  setPluginDocTypes(async () => types)
  return dir
}

async function compose(dir: string, source: string) {
  const ws = await loadWorkspace(dir)
  return composeDocumentation(ws, await loadFlows(dir), { projectName: 'Ybytu', source, sourceFile: 'docs/manual.md', config: { toc: false } })
}

async function lint(page: string) {
  const dir = folder('vvpost-ws-', { 'vvpost.docs.json': JSON.stringify({ source: 'docs/manual.md' }), 'docs/manual.md': page })
  const { findings } = await lintWorkspace(dir, { noHistory: true })
  return findings.filter((f) => /^doc-(type|template|extends)/.test(f.code)).map((f) => `${f.code} ${f.line} ${f.message}`)
}

describe('tipos de documento vindos de plugin (contributes.docTypes)', () => {
  it('a página com type: <id> herda a base do tipo sem extends: escrito', async () => {
    plugin()
    const dir = folder('vvpost-ws-', {})
    const composed = await compose(dir, '---\ntype: manual-usuario\n---\n## Montagem\n\nEncaixe a tampa.\n\n{{> figura vista=explodida}}\n')
    expect(composed.markdown).toContain('Leia antes de usar.')
    expect(composed.markdown).toContain('Encaixe a tampa.')
    expect(composed.markdown).not.toContain('Passo a passo.')
    expect(composed.sections?.map((s) => `${s.origin} ${s.title} ${s.file}`)).toEqual([
      'inherited Segurança plugin:kit-teste/tipos/manual.md',
      'overridden Montagem docs/manual.md'
    ])
  })

  it('o extends: escrito na página vale mais que a base do tipo', async () => {
    plugin()
    const dir = folder('vvpost-ws-', { 'docs/outra.md': '## Outra\n\nDa base local.\n' })
    const composed = await compose(dir, '---\ntype: manual-usuario\nextends: docs/outra.md\n---\n## Fim\n\nx\n')
    expect(composed.markdown).toContain('Da base local.')
    expect(composed.markdown).not.toContain('Leia antes de usar.')
  })

  it('sem o plugin ligado o type: fica como um valor qualquer e a página sai como está', async () => {
    const dir = folder('vvpost-ws-', {})
    const composed = await compose(dir, '---\ntype: manual-usuario\n---\n## Montagem\n\nEncaixe a tampa.\n')
    expect(composed.markdown).not.toContain('Leia antes de usar.')
    expect(composed.markdown).toContain('Encaixe a tampa.')
  })

  it('o lint cobra as seções que a base exige e as figuras do tipo, na linha do type:', async () => {
    plugin()
    expect(await lint('---\ntype: manual-usuario\n---\n## Segurança\n\nNovo.\n')).toEqual([
      'doc-type-figures 2 o tipo Manual de usuário pede 1 figura com vista=explodida, e a página tem 0',
      'doc-template-unfilled 2 plugin:kit-teste/tipos/manual.md exige que a página reescreva a seção "Montagem", que ficou com o texto da base'
    ])
    expect(await lint('---\ntype: manual-usuario\n---\n## Montagem\n\nEncaixe.\n\n{{> figura vista=explodida}}\n')).toEqual([])
  })

  it('tipo de dois plugins pede <plugin>/<id>; <plugin>/<id> sem o plugin é tipo desconhecido', async () => {
    plugin([MANUAL, { ...MANUAL, pluginId: 'outro', base: 'plugin:outro/tipos/manual.md', figures: {} }])
    const ambiguous = await lint('---\ntype: manual-usuario\n---\n## Montagem\n\nx\n')
    expect(ambiguous).toEqual(['doc-type-unknown 2 os plugins kit-teste e outro trazem o tipo "manual-usuario"'])
    expect(await lint('---\ntype: outro/manual-usuario\n---\n## Montagem\n\nx\n')).toEqual([])
    expect(await lint('---\ntype: sumiu/manual-usuario\n---\n## A\n\nx\n')).toEqual(['doc-type-unknown 2 nenhum plugin ligado traz o tipo "sumiu/manual-usuario"'])
  })

  it('a base do tipo que sumiu do plugin vira doc-extends-broken com o nome do tipo', async () => {
    plugin([{ ...MANUAL, base: 'plugin:kit-teste/tipos/nada.md' }])
    const found = await lint('---\ntype: manual-usuario\n---\n## A\n\nx\n')
    expect(found).toHaveLength(1)
    expect(found[0]).toMatch(/^doc-extends-broken 2 a página-base do tipo kit-teste\/manual-usuario: .*não existe no plugin kit-teste/)
  })

  it('vvpost docs types lista os tipos com as seções exigidas, as figuras e o guia', async () => {
    plugin()
    const dir = folder('vvpost-ws-', {})
    let stdout = ''
    const io: Io = { stdout: (t) => (stdout += t), stderr: () => {}, env: { VVPOST_LOCALE: 'pt-BR', VVPOST_NO_PLUGINS: '1' }, cwd: dir, isTTY: false, appDir: dir }
    expect(await main(['docs', 'types', '--workspace', dir, '--json', '-'], io)).toBe(0)
    expect(JSON.parse(stdout).types).toEqual([
      {
        id: 'manual-usuario',
        plugin: 'kit-teste',
        title: 'Manual de usuário',
        base: 'plugin:kit-teste/tipos/manual.md',
        requires: ['Montagem'],
        figures: { explodida: 1 },
        guideFile: 'plugin:kit-teste/tipos/manual.guia.md',
        guide: 'Escreva para quem nunca viu o produto.\n'
      }
    ])
    stdout = ''
    expect(await main(['docs', 'types', '--workspace', dir], io)).toBe(0)
    expect(stdout).toMatch(/manual-usuario +Manual de usuário \(kit-teste\)/)
    expect(stdout).toContain('exige: Montagem')
  })

  it('no app o tipo entra no menu de modelos, com a página que leva o type: dele', async () => {
    plugin()
    const { templates } = await listDocTemplates(folder('vvpost-ws-', {}))
    const typed = templates.filter((t) => t.id.startsWith('doctype:'))
    expect(typed.map((t) => `${t.id} ${t.origin} ${t.name}`)).toEqual(['doctype:kit-teste/manual-usuario plugin Manual de usuário'])
    expect(typed[0]!.source).toBe('---\ntype: manual-usuario\n---\n')
  })

  it('o manifesto: docTypes precisa de docFiles, id que não é do VVPost e caminhos dentro da pasta', () => {
    const manifest = (contributes: Record<string, unknown>) => ({ id: 'kit-teste', name: 'Kit', version: '1.0.0', main: 'index.js', apiVersion: 1, contributes })
    const type = { id: 'manual-usuario', title: 'Manual', base: 'tipos/manual.md', figures: { min: { explodida: 1 } } }
    expect(validatePluginManifest(manifest({ docFiles: { folder: 'docs' }, docTypes: [type] }))).toMatchObject({ ok: true })
    const messages = (contributes: Record<string, unknown>) => {
      const r = validatePluginManifest(manifest(contributes))
      return r.ok ? '' : r.issues.map((i) => i.message).join('\n')
    }
    expect(messages({ docTypes: [type] })).toMatch(/docTypes precisa de docFiles/)
    expect(messages({ docFiles: { folder: 'docs' }, docTypes: [{ ...type, id: 'adr' }] })).toMatch(/adr é um tipo de página do VVPost/)
    expect(messages({ docFiles: { folder: 'docs' }, docTypes: [type, type] })).toMatch(/tipo manual-usuario repetido/)
    expect(messages({ docFiles: { folder: 'docs' }, docTypes: [{ ...type, base: '../fora.md' }] })).toMatch(/base precisa ficar dentro da pasta/)
  })
})
