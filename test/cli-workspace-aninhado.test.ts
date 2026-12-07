import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { main, type Io } from '../src/main/cli'

// Na raiz de um repositório de código com o workspace em api/, o vvpost validate sem --workspace achava os fluxos de
// api/flows mas procurava os schemas em ./schemas: "o schema X não existe" em todo fluxo que cita um, e um erro de
// verdade (exemplo fora do schema) passava escondido. Benchmark de 07/12: o portão do braço disco e o do agente nativo
// rodavam assim.

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

async function validate(cwd: string, args: string[] = []) {
  let out = ''
  const io: Io = {
    openExternal: async () => {},
    stdout: (t) => (out += t),
    stderr: (t) => (out += t),
    env: { VVPOST_LOCALE: 'pt-BR', VVPOST_USER_DATA: join(cwd, '.user-data') },
    cwd,
    isTTY: false,
    appDir: join(cwd, '.app')
  }
  const code = await main([...args, 'validate'], io)
  return { code, out }
}

describe('vvpost validate na raiz do repositório de código', () => {
  it('usa o workspace em api/ e resolve os schemas compartilhados', async () => {
    const repo = mkdtempSync(join(tmpdir(), 'vvpost-aninhado-'))
    dirs.push(repo)
    cpSync(join(__dirname, '../bench/agentes/vvpost/api'), join(repo, 'api'), { recursive: true })
    const raiz = await validate(repo)
    expect(raiz.out).not.toMatch(/não existe/)
    // O mesmo resultado de quem passa o workspace.
    const explicito = await validate(repo, ['--workspace', 'api'])
    expect(raiz.code).toBe(explicito.code)
  })
})
