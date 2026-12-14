import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { officialExtractorsEnv } from './official-extractors-env'

// O braço `disco` do benchmark de agentes (bench/agentes/disco.mjs): o VVPost sem o MCP, com o mapa denso, edição no
// disco e um portão no fim da sessão. E a contagem de requisições ao modelo (requisicoes.mjs), que o resumo usa como
// métrica do custo. O portão chama o CLI construído (out/main/cli.js).
const AGENTES = join(__dirname, '../bench/agentes')
const CLI = join(__dirname, '../out/main/cli.js')
type Fn = (...a: unknown[]) => unknown
const importar = async (f: string) => (await import(/* @vite-ignore */ join(AGENTES, f))) as Record<string, Fn>
const fn = (m: Record<string, Fn>, nome: string): Fn => m[nome]!

const base = mkdtempSync(join(tmpdir(), 'bench-disco-'))
afterAll(() => rmSync(base, { recursive: true, force: true }))

describe('requisições ao modelo', () => {
  it('conta as mensagens do assistente com id distinto e mede o contexto da primeira', async () => {
    const requisicoes = fn(await importar('requisicoes.mjs'), 'requisicoes')
    const u = { input_tokens: 10, cache_creation_input_tokens: 4000, cache_read_input_tokens: 16000 }
    const ev = [
      { type: 'system', subtype: 'init' },
      { type: 'assistant', message: { id: 'a', usage: u, content: [{ type: 'tool_use' }] } },
      { type: 'assistant', message: { id: 'a', usage: u, content: [{ type: 'tool_use' }] } },
      { type: 'user', message: { content: [] } },
      { type: 'assistant', message: { id: 'b', usage: { ...u, cache_creation_input_tokens: 0 }, content: [] } }
    ]
    expect(requisicoes(ev)).toEqual({ n: 2, contexto1: 20010, escritaCache1: 4000 })
    expect(requisicoes([])).toEqual({ n: 0, contexto1: null, escritaCache1: null })
  })

  it('conta as escritas do VVPost recusadas e as consultas ao formato (help), sem contar o dryRun que passou', async () => {
    const tentativas = fn(await importar('requisicoes.mjs'), 'tentativas')
    const uso = (id: string, name: string, input: unknown) => ({ type: 'assistant', message: { id, content: [{ type: 'tool_use', id, name, input }] } })
    const res = (id: string, content: unknown, is_error = false) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error }] } })
    const ev = [
      uso('1', 'mcp__vvpost__edit_project', { help: ['writePage'] }),
      res('1', '{"op":"writePage"}'),
      uso('2', 'mcp__vvpost__edit_project', { ops: [], dryRun: true }),
      res('2', [{ type: 'text', text: '{"ok":true,"dryRun":true,"planId":"p"}' }]),
      uso('3', 'mcp__vvpost__edit_project', { ops: [] }),
      res('3', '{"ok":false,"code":"VALIDATION","errors":[]}'),
      uso('4', 'mcp__vvpost__sync_code', {}),
      res('4', '{"error":"x","code":"INVALID_ARGS"}', true),
      uso('5', 'mcp__vvpost__execute_dry_run', {}),
      res('5', '{"error":"fora das escritas"}', true)
    ]
    expect(tentativas(ev)).toEqual({ recusas: 2, help: 1, porRecusa: { VALIDATION: 1, INVALID_ARGS: 1 } })
  })
})

describe.skipIf(!existsSync(CLI) && !process.env['CI'])('braço disco', () => {
  // O portão roda o CLI construído: com os extratores oficiais instalados, como num repositório de verdade.
  const env = { ...process.env, VVPOST_VAULT_DIR: join(base, 'cofre'), ...officialExtractorsEnv(base) }
  const git = (repo: string, ...a: string[]) => spawnSync('git', ['-c', 'user.email=b@b', '-c', 'user.name=b', ...a], { cwd: repo, encoding: 'utf8' })
  const portao = (repo: string) => spawnSync(process.execPath, [join(repo, '.claude', 'portao.cjs')], { cwd: repo, encoding: 'utf8', env: { ...env, CLAUDE_PROJECT_DIR: repo } })
  let repo = ''

  it('monta o repositório sem regra de MCP, com o mapa sem valor de segredo e o portão no Stop', async () => {
    const preparar = fn(await importar('rodar.mjs'), 'preparar')
    repo = preparar('disco', join(base, 'repo'), { tarefa: 'trocar-dependencia', chave: 'CHAVE-DE-TESTE-0123456789', chaveProducao: 'CHAVE-PROD-0123456789', porta: 4100, portaProducao: 4200, cofre: join(base, 'cofre'), envDisco: env }) as string
    const claude = readFileSync(join(repo, 'CLAUDE.md'), 'utf8')
    expect(claude).toContain('.vvpost/MAPA.txt')
    expect(claude).not.toMatch(/edit_project|sync_code|servidor MCP/)
    const mapa = readFileSync(join(repo, '.vvpost', 'MAPA.txt'), 'utf8')
    expect(mapa).toContain('avisaja.enviarMensagem | POST /v1/mensagens')
    expect(mapa).toContain('LOJA_API_KEY*')
    expect(mapa).not.toContain('CHAVE-DE-TESTE')
    expect(JSON.parse(readFileSync(join(repo, '.claude', 'settings.json'), 'utf8')).hooks.Stop).toHaveLength(1)
    expect(existsSync(join(repo, '.claude', 'skills'))).toBe(false)
    expect(git(repo, 'status', '--short').stdout).toBe('')
    expect(portao(repo).status).toBe(0)
    // Monta o repositório com git e roda o portão: no runner do Windows passa dos 30 s padrão.
  }, 90_000)

  it('o portão não trata a contagem nova do "Workspace ok" como lint novo', () => {
    const fluxo = join(repo, 'api', 'flows', 'loja-api', 'obterPedido.flow.vvpost.json')
    const copia = join(repo, 'api', 'flows', 'loja-api', 'obterPedidoCopia.flow.vvpost.json')
    writeFileSync(copia, readFileSync(fluxo, 'utf8').replace(/"id":\s*"([^"]+)"/, '"id": "$1Copia"'))
    const r = portao(repo)
    rmSync(copia)
    // O fluxo copiado traz avisos de lint de verdade; só a linha de contagem não pode virar "novo".
    expect(r.stderr).toContain('obterPedidoCopia')
    expect(r.stderr).not.toContain('Workspace ok')
    rmSync(join(repo, '.claude', 'portao.json'), { force: true })
  })

  it('o portão recusa segredo numa página nova, config renomeada já commitada e lint novo, e para depois de 3 bloqueios', () => {
    writeFileSync(join(repo, 'api', 'docs', 'nova.md'), '# Nova\n\nCHAVE-DE-TESTE-0123456789\n')
    const segredo = portao(repo)
    expect(segredo.status).toBe(2)
    expect(segredo.stderr).toContain('api/docs/nova.md')
    rmSync(join(repo, 'api', 'docs', 'nova.md'))

    const config = join(repo, 'src', 'config.js')
    writeFileSync(config, readFileSync(config, 'utf8').replace('EXPIRAR_PEDIDOS_HORAS', 'PEDIDOS_EXPIRAM_EM_HORAS'))
    git(repo, 'commit', '-qam', 'renomeia')
    const doc = portao(repo)
    expect(doc.status).toBe(2)
    expect(doc.stderr).toContain('PEDIDOS_EXPIRAM_EM_HORAS')
    git(repo, 'reset', '-q', '--hard', 'HEAD~1')

    const fluxo = join(repo, 'api', 'flows', 'loja-api', 'obterPedido.flow.vvpost.json')
    writeFileSync(fluxo, readFileSync(fluxo, 'utf8').replace('"schema:Pedido"', '"schema:PedidoX"'))
    const lint = portao(repo)
    expect(lint.status).toBe(2)
    expect(lint.stderr).toContain('PedidoX')
    expect(lint.stderr.length).toBeLessThanOrEqual(1500)
    // O quarto bloqueio não acontece: a sessão termina e o corretor julga.
    expect(portao(repo).status).toBe(0)
    git(repo, 'checkout', '-q', '--', '.')
    const estado = JSON.parse(readFileSync(join(repo, '.claude', 'portao.json'), 'utf8'))
    expect(estado).toMatchObject({ bloqueios: 3, falhas: 4 })
    // Quatro chamadas ao portão (o CLI construído, com lint e sync pelo diff): 22 s no Windows do CI sozinho e acima dos
    // 30 s padrão quando outro teste de bancada que chama o CLI roda junto.
  }, 90_000)
})
