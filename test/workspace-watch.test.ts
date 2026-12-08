import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { isWatchedPath, watchWorkspace, type WorkspaceWatcher } from '../src/main/workspace/watch'

describe('watcher do workspace', () => {
  let dir = ''
  let watcher: WorkspaceWatcher | null = null
  afterEach(() => {
    watcher?.close()
    if (dir) rmSync(dir, { recursive: true, force: true })
  })

  it('só os arquivos que o VVPost lê, fora de pastas de build, dependências e Git', () => {
    expect(isWatchedPath('docs/arquitetura.md')).toBe(true)
    expect(isWatchedPath('flows/erp/consultar.flow.vvpost.json')).toBe(true)
    // Regressão: o projeto em .obk não recarregava no app quando o MCP ou o Git mudavam o arquivo.
    expect(isWatchedPath('flows/erp/consultar.flow.obk')).toBe(true)
    expect(isWatchedPath('erp.connector.obk')).toBe(true)
    expect(isWatchedPath('environments/homolog.env.obk')).toBe(true)
    expect(isWatchedPath('contrato.obk')).toBe(true)
    expect(isWatchedPath('docs/diagramas/fila.mmd')).toBe(true)
    expect(isWatchedPath('src/index.ts')).toBe(false)
    expect(isWatchedPath('node_modules/x/package.json')).toBe(false)
    expect(isWatchedPath('.git/config.json')).toBe(false)
    expect(isWatchedPath('.vvpost/history.json')).toBe(false)
    expect(isWatchedPath('.vvpost/secrets.local.json')).toBe(false)
    // As marcas da revisão da IA: o agente marca sem mudar o fluxo, e o aviso de revisão do app precisa saber.
    expect(isWatchedPath('.vvpost/mcp-review.local.json')).toBe(true)
    expect(isWatchedPath('estoque/.vvpost/mcp-reviewed.local.json')).toBe(true)
    expect(isWatchedPath('node_modules/.vvpost/mcp-review.local.json')).toBe(false)
    expect(isWatchedPath('estoque/out/app.json')).toBe(false)
  })

  it('avisa, num lote só, o que mudou no disco, inclusive em pasta criada depois', async () => {
    dir = mkdtempSync(join(tmpdir(), 'vvpost-watch-'))
    mkdirSync(join(dir, 'docs'))
    mkdirSync(join(dir, 'node_modules/pacote'), { recursive: true })
    writeFileSync(join(dir, 'docs/a.md'), '# A\n')
    const batches: string[][] = []
    watcher = watchWorkspace(dir, (files) => batches.push(files))
    await new Promise((r) => setTimeout(r, 100))
    writeFileSync(join(dir, 'docs/a.md'), '# A mudou\n')
    writeFileSync(join(dir, 'node_modules/pacote/package.json'), '{}')
    writeFileSync(join(dir, 'leia.txt'), 'x')
    await new Promise((r) => setTimeout(r, 400))
    expect(batches).toEqual([['docs/a.md']])

    mkdirSync(join(dir, 'flows/erp'), { recursive: true })
    await new Promise((r) => setTimeout(r, 200))
    writeFileSync(join(dir, 'flows/erp/erp.flow.vvpost.json'), '{}')
    await expect.poll(() => batches.flat(), { timeout: 2000 }).toContain('flows/erp/erp.flow.vvpost.json')
  })

  it('a gravação atômica do MCP (.tmp renomeado por cima) avisa o arquivo final, não o temporário', async () => {
    dir = mkdtempSync(join(tmpdir(), 'vvpost-watch-'))
    mkdirSync(join(dir, 'docs'))
    writeFileSync(join(dir, 'docs/guia.md'), '# Guia\n')
    const batches: string[][] = []
    watcher = watchWorkspace(dir, (files) => batches.push(files))
    await new Promise((r) => setTimeout(r, 100))
    const tmp = join(dir, 'docs/guia.md.123.abcd.tmp')
    writeFileSync(tmp, '# Guia do agente\n')
    renameSync(tmp, join(dir, 'docs/guia.md'))
    await expect.poll(() => batches.flat(), { timeout: 2000 }).toContain('docs/guia.md')
    expect(batches.flat().every((f) => f === 'docs/guia.md')).toBe(true)
  })

  it('avisa a marca de revisão que o agente grava em .vvpost/, e nada mais de lá', async () => {
    dir = mkdtempSync(join(tmpdir(), 'vvpost-watch-'))
    mkdirSync(join(dir, '.vvpost'))
    const batches: string[][] = []
    watcher = watchWorkspace(dir, (files) => batches.push(files))
    await new Promise((r) => setTimeout(r, 100))
    writeFileSync(join(dir, '.vvpost/privacy.json'), '{}')
    writeFileSync(join(dir, '.vvpost/mcp-review.local.json'), '{"flow:pedido":{"at":"2026-12-01T00:00:00Z"}}')
    await expect.poll(() => batches.flat(), { timeout: 2000 }).toContain('.vvpost/mcp-review.local.json')
    expect(batches.flat()).not.toContain('.vvpost/privacy.json')
  })
})
