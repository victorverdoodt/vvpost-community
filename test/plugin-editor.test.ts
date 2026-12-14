import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { PluginPageEntry } from '@shared/ipc'
import { PluginManager } from '@vvpost/core/plugins/manager'
import { editorFor, templateFor } from '../src/renderer/src/app/workspace/editors/plugin-editor'

const page = (id: string, extensions?: string[], template?: string): PluginPageEntry => ({
  pluginId: `p-${id}`,
  pluginName: `P ${id}`,
  pluginVersion: '1.0.0',
  id,
  title: id,
  ...(extensions && { editor: { extensions, ...(template !== undefined && { newFile: { label: id, template } }) } })
})

describe('editor de arquivo por página de plugin (contributes.pages[].editor)', () => {
  const pages = [page('lista'), page('scad', ['.scad'], '// modelo\n'), page('gz', ['.gz']), page('targz', ['.tar.gz'])]

  it('escolhe a página pela extensão, sem caixa, e a mais longa ganha', () => {
    expect(editorFor(pages, 'models/peca.scad')?.id).toBe('scad')
    expect(editorFor(pages, 'models/PECA.SCAD')?.id).toBe('scad')
    expect(editorFor(pages, 'x/a.tar.gz')?.id).toBe('targz')
    expect(editorFor(pages, 'x/a.gz')?.id).toBe('gz')
    expect(editorFor(pages, 'notas.md')).toBeNull()
    expect(editorFor(pages, 'models/.scad')).toBeNull()
  })

  it('arquivo novo nasce com o modelo do editor, ou vazio', () => {
    expect(templateFor(pages, 'nova.scad')).toBe('// modelo\n')
    expect(templateFor(pages, 'a.gz')).toBe('')
    expect(templateFor(pages, 'a.txt')).toBe('')
  })

  describe('no manifesto', () => {
    let root = ''
    let manager: PluginManager | undefined
    afterEach(async () => {
      await manager?.shutdown()
      rmSync(root, { recursive: true, force: true })
    })
    const write = (path: string, data: unknown) => {
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, typeof data === 'string' ? data : JSON.stringify(data))
    }

    it('a página leva o editor, a permissão diz o que ela grava, e extensão sem ponto recusa o manifesto', async () => {
      root = mkdtempSync(join(tmpdir(), 'vvpost-editor-'))
      const plugin = (id: string, editor: unknown) => {
        write(join(root, 'plugins', id, 'vvpost-plugin.json'), { id, name: id, version: '1.0.0', main: 'index.js', apiVersion: 1, contributes: { pages: [{ id: 'editor', title: 'Editor', file: 'ui.html', editor }] } })
        write(join(root, 'plugins', id, 'index.js'), 'module.exports = {}')
      }
      plugin('scad', { extensions: ['.scad'], newFile: { label: 'Modelo OpenSCAD', template: 'cube(10);\n' } })
      plugin('ruim', { extensions: ['scad'] })
      manager = new PluginManager({ officialDir: join(root, 'oficiais'), userDir: join(root, 'plugins'), stateFile: join(root, 'plugins.json') })
      const pages = await manager.pages()
      expect(pages.map((p) => [p.pluginId, p.editor])).toEqual([['scad', { extensions: ['.scad'], newFile: { label: 'Modelo OpenSCAD', template: 'cube(10);\n' } }]])
      const info = (await manager.catalog()).plugins.find((p) => p.id === 'scad')!
      expect(info.pages?.[0]?.editor).toEqual(['.scad'])
      expect(info.permissions.summary).toEqual(expect.arrayContaining([expect.stringMatching(/abre e grava os arquivos \.scad/)]))
    })
  })
})
