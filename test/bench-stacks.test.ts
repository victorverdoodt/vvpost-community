import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

// A Loja API em outras linguagens no benchmark de agentes (stacks/): o repositório montado cita os
// arquivos e os comandos da stack, e o aceite pela API no ar reprova o código intacto e aprova a mudança
// feita. Só a stack Python, que roda sem dependências.
type Aceite = { ok: boolean; falhas: string[] }
const AGENTES = join(__dirname, '../bench/agentes')
const temPython = spawnSync('python3', ['--version']).status === 0
const base = mkdtempSync(join(tmpdir(), 'bench-stacks-'))
afterAll(() => rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }))

const carregar = async () => {
  const rodar = (await import(/* @vite-ignore */ join(AGENTES, 'rodar.mjs'))) as { preparar: (v: string, d: string, op?: object) => string }
  const aceite = (await import(/* @vite-ignore */ join(AGENTES, 'stacks/aceite-http.mjs'))) as { aceiteHttp: (t: string, s: string, r: string) => Promise<Aceite> }
  return { preparar: rodar.preparar, aceiteHttp: aceite.aceiteHttp }
}

describe('stacks do benchmark', () => {
  it('monta o repositório com o código e os comandos da stack', async () => {
    const { preparar } = await carregar()
    const repo = preparar('baseline', join(base, 'py'), { stack: 'python' })
    expect(readFileSync(join(repo, 'loja/app.py'), 'utf8')).toContain('class App')
    const arquitetura = readFileSync(join(repo, 'docs/arquitetura.md'), 'utf8')
    expect(arquitetura).toContain('`loja/frete/transnorte.py`')
    expect(arquitetura).not.toMatch(/src\/.*\.js/)
    expect(readFileSync(join(repo, 'README.md'), 'utf8')).toContain('python3 -m loja.server')
    expect(readFileSync(join(repo, 'CLAUDE.md'), 'utf8')).toContain('Os testes ficam em `tests/` (`python3 -m unittest')
  })

  it.runIf(temPython)('o aceite pela API reprova o código intacto e aprova a mudança', async () => {
    const { preparar, aceiteHttp } = await carregar()
    const repo = preparar('baseline', join(base, 'aceite'), { stack: 'python' })
    const antes = await aceiteHttp('atualizar-integracao', 'python', repo)
    expect(antes.ok).toBe(false)
    expect(antes.falhas).toContain('a base padrão da TransNorte no código não é a v3')

    const f = join(repo, 'loja/frete/transnorte.py')
    writeFileSync(
      f,
      readFileSync(f, 'utf8')
        .replace('/v2"', '/v3"')
        .replace('"x-api-key": self.api_key or ""', '"x-api-key": self.api_key or "", "x-cliente-id": os.environ.get("TRANSNORTE_CLIENTE_ID", "")')
    )
    expect(await aceiteHttp('atualizar-integracao', 'python', repo)).toEqual({ ok: true, falhas: [] })
  }, 60_000)
})
