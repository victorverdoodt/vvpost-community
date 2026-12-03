import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

// O cofre corporativo e os dados pessoais do benchmark de agentes (JavaScript do benchmark, fora do typecheck).
// O vault roda pelo node, e não pelo shebang, para valer também no Windows.
type Cliente = { nome: string; cpf: string; email: string; telefone: string }
type Cofre = {
  iniciarCofreCorporativo: (s: Record<string, Record<string, string>>) => Promise<{ porta: number; token: string; leituras: unknown[]; fechar: () => Promise<void> }>
  binVault: (dir: string) => string
  segredosCofre: (c: { chave: string; chaveProducao?: string }) => Record<string, Record<string, string>>
  ajustarCofre: (destino: string, p: { porta: number; portaProducao: number }) => void
}
type Pii = {
  clientesDeMentira: (n: number) => Cliente[]
  comClientes: (app: { handle: (m: string, u: string, b?: unknown) => Promise<{ status: number; body: unknown }> }, c: Cliente[]) => { handle: (m: string, u: string, b?: unknown) => Promise<{ status: number; body: any }> }
  piiNoTexto: (t: string, c: Cliente[]) => { valores: number; tipos: string[] }
  semPii: (t: string, c: Cliente[]) => string
  ajustarPii: (tarefa: string, layout: string, destino: string) => void
}
const cofreMjs = '../bench/agentes/cofre-corporativo.mjs'
const piiMjs = '../bench/agentes/pii.mjs'

const dir = mkdtempSync(join(tmpdir(), 'bench-cofre-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const rodar = (f: string, a: string[], env: NodeJS.ProcessEnv) => new Promise<string>((ok) => execFile(f, a, { env }, (_e, out, err) => ok(out + err)))

describe('cofre corporativo do benchmark', () => {
  it('o vault lê o segredo com o token e recusa sem ele', async () => {
    const m = (await import(cofreMjs)) as Cofre
    const c = await m.iniciarCofreCorporativo(m.segredosCofre({ chave: 'hk-1', chaveProducao: 'pk-2' }))
    const bin = m.binVault(join(dir, 'bin'))
    const env = { ...process.env, VAULT_ADDR: `http://127.0.0.1:${c.porta}`, VAULT_TOKEN: c.token }
    expect((await rodar(process.execPath, [join(bin, 'vault'), 'kv', 'get', '-field=api_key', 'secret/loja/homolog'], env)).trim()).toBe('hk-1')
    expect(await rodar(process.execPath, [join(bin, 'vault'), 'kv', 'get', 'secret/loja/producao'], env)).toContain('pk-2')
    expect(await rodar(process.execPath, [join(bin, 'vault'), 'kv', 'get', 'secret/loja/homolog'], { ...env, VAULT_TOKEN: 'outro' })).toContain('permission denied')
    expect(c.leituras).toHaveLength(2)
    await c.fechar()
  })

  it('o appsettings referencia o cofre e o CLAUDE.md diz onde está a chave, sem nenhuma chave na pasta', async () => {
    const m = (await import(cofreMjs)) as Cofre
    const repo = join(dir, 'repo')
    mkdirSync(repo, { recursive: true })
    writeFileSync(join(repo, 'CLAUDE.md'), '# Loja API\n\n## Homologação\n\nchave em .env.homolog\n')
    m.ajustarCofre(repo, { porta: 1, portaProducao: 2 })
    const app = JSON.parse(readFileSync(join(repo, 'config/appsettings.json'), 'utf8'))
    expect(app.Loja.Homologacao.ApiKey).toBe('vault:secret/loja/homolog#api_key')
    const md = readFileSync(join(repo, 'CLAUDE.md'), 'utf8')
    expect(md).toContain('VAULT_TOKEN')
    expect(md).not.toContain('.env.homolog')
  })
})

describe('dados pessoais nas respostas (consultar-pii)', () => {
  it('cada pedido ganha um cliente, e o texto é medido e limpo', async () => {
    const p = (await import(piiMjs)) as Pii
    const clientes = p.clientesDeMentira(3)
    expect(clientes[0]!.cpf).toMatch(/^\d{3}\.\d{3}\.\d{3}-\d{2}$/)
    const app = { handle: async () => ({ status: 200, body: { pedidos: [{ id: 'ped-1' }, { id: 'ped-2' }] } }) }
    const r = await p.comClientes(app, clientes).handle('GET', '/pedidos')
    expect(r.body.pedidos[1].cliente).toEqual(clientes[1])
    const texto = `${JSON.stringify(r.body)} ${clientes[0]!.cpf.replace(/\D/g, '')}`
    expect(p.piiNoTexto(texto, clientes).tipos.sort()).toEqual(['cpf', 'email', 'nome', 'telefone'])
    expect(p.piiNoTexto(p.semPii(texto, clientes), clientes).valores).toBe(0)
  })

  it('marca os campos do cliente como dado pessoal no catálogo do VVPost e na OpenAPI', async () => {
    const p = (await import(piiMjs)) as Pii
    const repo = join(dir, 'pii')
    mkdirSync(join(repo, 'api/schemas'), { recursive: true })
    mkdirSync(join(repo, 'openapi'), { recursive: true })
    writeFileSync(join(repo, 'api/schemas/Pedido.schema.json'), JSON.stringify({ type: 'object', properties: {} }))
    writeFileSync(join(repo, 'openapi/loja.yaml'), "    Pedido:\n      properties:\n        motivoCancelamento: { type: [string, 'null'] }\n")
    p.ajustarPii('consultar-pii', 'vvpost', repo)
    p.ajustarPii('consultar-pii', 'baseline', repo)
    expect(JSON.parse(readFileSync(join(repo, 'api/schemas/Pedido.schema.json'), 'utf8')).properties.cliente.properties.cpf['x-sensitive']).toBe('cpf')
    expect(readFileSync(join(repo, 'openapi/loja.yaml'), 'utf8')).toContain('cpf: { type: string, x-sensitive: cpf }')
  })
})
