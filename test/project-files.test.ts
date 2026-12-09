import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { afterEach, describe, expect, it } from 'vitest'
import { changedFiles, codeRoot, listCodeDir, readCodeFile, writeCodeFile } from '../src/main/workspace/project-files'
import { changesByGroup, groupOfFile } from '../src/renderer/src/app/workspace/explorer-status'
import { listDocsFiles } from '@vvpost/core/docs'

const dirs: string[] = []
const temp = () => {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-code-'))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

describe('grupo Código do Explorador', () => {
  it('lista uma pasta por vez, pastas primeiro, sem .git nem o que o .gitignore ignora', async () => {
    const root = temp()
    execFileSync('git', ['init', '-q'], { cwd: root })
    writeFileSync(join(root, '.gitignore'), 'dist/\n*.log\n')
    mkdirSync(join(root, 'src'))
    mkdirSync(join(root, 'dist'))
    writeFileSync(join(root, 'src', 'a.ts'), 'export const a = 1\n')
    writeFileSync(join(root, 'README.md'), '# x\n')
    writeFileSync(join(root, 'erro.log'), 'x')
    const top = await listCodeDir(root)
    expect(top.entries.map((e) => `${e.dir ? 'd' : 'f'}:${e.path}`)).toEqual(['d:src', 'f:.gitignore', 'f:README.md'])
    const src = await listCodeDir(root, 'src')
    expect(src.entries).toEqual([{ name: 'a.ts', path: 'src/a.ts', dir: false }])
  })

  it('sem Git, deixa de fora node_modules e as pastas de build', async () => {
    const root = temp()
    mkdirSync(join(root, 'node_modules'))
    mkdirSync(join(root, 'lib'))
    expect((await listCodeDir(root)).entries.map((e) => e.name)).toEqual(['lib'])
  })

  it('lê e grava com a versão; mudança de fora não é sobrescrita', async () => {
    const root = temp()
    writeFileSync(join(root, 'x.ts'), 'um\n')
    const file = await readCodeFile(root, 'x.ts')
    expect(file.text).toBe('um\n')
    const saved = await writeCodeFile(root, { file: 'x.ts', text: 'dois\n', version: file.version })
    expect(readFileSync(join(root, 'x.ts'), 'utf8')).toBe('dois\n')
    writeFileSync(join(root, 'x.ts'), 'de fora\n')
    await expect(writeCodeFile(root, { file: 'x.ts', text: 'três\n', version: saved.version })).rejects.toThrow(/mudou fora do app/)
    // Sem versão, só cria: um arquivo que existe não é sobrescrito.
    await expect(writeCodeFile(root, { file: 'x.ts', text: '' })).rejects.toThrow(/já existe/)
    await writeCodeFile(root, { file: 'novo/pasta/y.py', text: 'print(1)\n' })
    expect(readFileSync(join(root, 'novo', 'pasta', 'y.py'), 'utf8')).toBe('print(1)\n')
  })

  it('binário e grande demais abrem só com o tamanho', async () => {
    const root = temp()
    writeFileSync(join(root, 'img.png'), Buffer.from([137, 80, 78, 71, 0, 1, 2]))
    writeFileSync(join(root, 'grande.txt'), 'x'.repeat(1024 * 1024 + 1))
    expect(await readCodeFile(root, 'img.png')).toMatchObject({ binary: true, text: '', version: null })
    expect(await readCodeFile(root, 'grande.txt')).toMatchObject({ tooLarge: true, text: '' })
  })

  it('nada sai da pasta do código: .., absoluto, .git e link para fora', async () => {
    const root = temp()
    const outside = temp()
    writeFileSync(join(outside, 'segredo.txt'), 'x')
    // No Windows, junction: o link de pasta comum pede privilégio de administrador.
    symlinkSync(outside, join(root, 'fora'), process.platform === 'win32' ? 'junction' : 'dir')
    for (const file of ['../x', '/var/fora.txt', '.git/config', 'a/../../x']) {
      await expect(readCodeFile(root, file)).rejects.toThrow(/fora da pasta do código/)
      await expect(writeCodeFile(root, { file, text: '' })).rejects.toThrow(/fora da pasta do código/)
    }
    await expect(readCodeFile(root, 'fora/segredo.txt')).rejects.toThrow(/fora da pasta do código/)
    await expect(writeCodeFile(root, { file: 'fora/novo.txt', text: '' })).rejects.toThrow(/fora da pasta do código/)
    await expect(listCodeDir(root, 'fora')).rejects.toThrow(/fora da pasta do código/)
  })

  it('a pasta do código é a do Git próprio do projeto, ou a do projeto', () => {
    const root = temp()
    writeFileSync(join(root, 'vvpost.workspace.json'), JSON.stringify({ name: 'W' }))
    mkdirSync(join(root, 'api'))
    writeFileSync(join(root, 'api', 'vvpost.project.json'), JSON.stringify({ id: 'api', name: 'API', git: { pasta: 'codigo' } }))
    mkdirSync(join(root, 'web'))
    writeFileSync(join(root, 'web', 'vvpost.project.json'), JSON.stringify({ id: 'web', name: 'Web' }))
    expect(codeRoot(join(root, 'api'))).toBe(join(root, 'api', 'codigo'))
    expect(codeRoot(join(root, 'web'))).toBe(join(root, 'web'))
  })

  it('mudanças não commitadas da pasta, relativas a ela, sem o resto do repositório', async () => {
    const root = temp()
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: root })
    git('init', '-q')
    mkdirSync(join(root, 'api', 'docs'), { recursive: true })
    writeFileSync(join(root, 'api', 'docs', 'a.md'), 'a\n')
    writeFileSync(join(root, 'fora.txt'), 'x')
    git('add', '-A')
    git('commit', '-qm', 'base')
    writeFileSync(join(root, 'api', 'docs', 'a.md'), 'b\n')
    writeFileSync(join(root, 'api', 'novo.ts'), 'x')
    writeFileSync(join(root, 'fora.txt'), 'y')
    expect((await changedFiles(join(root, 'api'))).sort()).toEqual(['docs/a.md', 'novo.ts'])
    expect(await changedFiles(temp())).toEqual([])
  })
})

describe('contadores e herança dos grupos do Explorador', () => {
  it('cada arquivo mudado conta no grupo em que aparece', () => {
    const contract = new Set(['flows/api/api.flow.obk'])
    expect(groupOfFile('flows/api/api.flow.obk', contract)).toBe('connectors')
    expect(groupOfFile('flows/rotina.flow.obk', contract)).toBe('flows')
    expect(groupOfFile('docs/guia.md', contract)).toBe('docs')
    expect(groupOfFile('docs/diagramas/c4.mmd', contract)).toBe('diagrams')
    expect(groupOfFile('brand/marca.tokens.json', contract)).toBe('brand')
    expect(groupOfFile('environments/dev.env.obk', contract)).toBe('environments')
    expect(groupOfFile('databases/loja/vendas.sql', contract)).toBe('databases')
    expect(groupOfFile('src/app.ts', contract)).toBe('code')
    // Pasta do código igual à do projeto: conta uma vez; Git próprio numa subpasta: os dele vão para Código.
    expect(changesByGroup({ project: ['docs/a.md', 'src/x.ts'], code: ['docs/a.md', 'src/x.ts'] }, contract)).toEqual({ docs: 1, code: 1 })
    expect(changesByGroup({ project: ['docs/a.md'], code: ['main.go', 'go.mod'] }, contract)).toEqual({ docs: 1, code: 2 })
  })

  it('a página com extends leva a base, como caminho do workspace', async () => {
    const root = temp()
    mkdirSync(join(root, 'docs'))
    writeFileSync(join(root, 'docs', 'guia.md'), '---\nextends: /docs/base.md\n---\n\n# Guia\n')
    writeFileSync(join(root, 'docs', 'local.md'), '---\nextends: ./outra.md\n---\n')
    writeFileSync(join(root, 'docs', 'solta.md'), '# Solta\n')
    const files = await listDocsFiles(root)
    const byFile = Object.fromEntries(files.markdown.map((m) => [m.file, m.extends]))
    expect(byFile).toEqual({ 'docs/guia.md': '/docs/base.md', 'docs/local.md': 'docs/outra.md', 'docs/solta.md': undefined })
  })
})
