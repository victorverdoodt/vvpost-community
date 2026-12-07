import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type Anthropic from '@anthropic-ai/sdk'
import { argumentos, Ferramentas, globParaRegex } from '../src/main/agent/ferramentas'
import { Sessao } from '../src/main/agent/nucleo'
import { lacoApi, type ClienteModelo } from '../src/main/agent/loop-api'
import { custo } from '../src/main/agent/precos'
import { acharExecutavel, citarArgumento, comandoWindows } from '../src/main/agent/comando-windows'
import { mapaDoProjeto, ModoVvpost, SEM_LINHA } from '../src/main/agent/vvpost'
import { projectFileText } from '@vvpost/core/open-backend/files'

function repo(arquivos: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'agente-'))
  for (const [f, t] of Object.entries(arquivos)) {
    mkdirSync(join(dir, f, '..'), { recursive: true })
    writeFileSync(join(dir, f), t)
  }
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir })
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'add', '-A'], { cwd: dir })
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'i'], { cwd: dir })
  return dir
}

describe('ferramentas do agente próprio', () => {
  it('não sai do repositório', () => {
    const f = new Ferramentas(repo({ 'a.txt': 'oi' }), [])
    expect(f.ler([{ caminho: '../fora.txt' }]).texto).toMatch(/fora do repositório/)
    expect(f.ler([{ caminho: '/etc/passwd' }]).texto).toMatch(/relativo/)
  })

  it('lê vários arquivos e trechos numa chamada', () => {
    const f = new Ferramentas(repo({ 'a.txt': '1\n2\n3\n4', 'src/b.js': 'x' }), [])
    const r = f.ler([{ caminho: 'a.txt', de: 2, ate: 3 }, { caminho: 'src' }])
    expect(r.texto).toContain('== a.txt (linhas 2-3 de 4) ==\n2\n3')
    expect(r.texto).toContain('== src/ ==\nb.js')
  })

  it('o lote de edição é atômico: uma mudança que falha não grava nenhuma', async () => {
    const dir = repo({ 'a.txt': 'alfa beta', 'b.txt': 'gama' })
    const f = new Ferramentas(dir, [])
    const r = await f.editar([
      { caminho: 'a.txt', antigo: 'alfa', novo: 'ALFA' },
      { caminho: 'b.txt', antigo: 'não existe', novo: 'x' }
    ])
    expect(r.erro).toBe(true)
    expect(r.texto).toMatch(/Nada gravado[\s\S]*mudança 2/)
    expect(readFileSync(join(dir, 'a.txt'), 'utf8')).toBe('alfa beta')
    const ok = await f.editar([
      { caminho: 'a.txt', antigo: 'alfa', novo: 'ALFA' },
      { caminho: 'a.txt', antigo: 'beta', novo: 'BETA' },
      { caminho: 'novo/c.txt', antigo: null, novo: 'c' },
      { caminho: 'b.txt', apagar: true }
    ])
    expect(ok.erro).toBe(false)
    expect(readFileSync(join(dir, 'a.txt'), 'utf8')).toBe('ALFA BETA')
    expect(readFileSync(join(dir, 'novo/c.txt'), 'utf8')).toBe('c')
    expect(existsSync(join(dir, 'b.txt'))).toBe(false)
  })

  it('recusa trecho ambíguo', async () => {
    const f = new Ferramentas(repo({ 'a.txt': 'x x' }), [])
    expect((await f.editar([{ caminho: 'a.txt', antigo: 'x', novo: 'y' }])).texto).toMatch(/aparece 2 vezes/)
  })

  it('roda só os comandos permitidos e sem shell', async () => {
    const f = new Ferramentas(repo({ 'a.txt': 'oi' }), ['git status', 'node -e'])
    expect((await f.rodar('git status --short')).erro).toBe(false)
    expect((await f.rodar('rm -rf .')).texto).toMatch(/não permitido/)
    expect((await f.rodar('git status && rm -rf .')).texto).toMatch(/sem shell/)
    expect((await f.rodar('node -e "process.exit(3)"')).texto).toMatch(/^saída 3/)
    expect(argumentos(`node -e "console.log('a b')"`)).toEqual(['node', '-e', "console.log('a b')"])
  })

  it('busca sem caixa com (?i) e roda um apelido sem depender do PATH', async () => {
    const dir = repo({ 'a.txt': 'CEP' })
    const f = new Ferramentas(dir, ['vvpost'], {}, process.env, { vvpost: [process.execPath, '-e', 'console.log(process.argv.slice(1).join(" "))'] })
    expect(f.buscar('(?i)cep', null).texto).toBe('a.txt:1: CEP')
    writeFileSync(join(dir, 'b.md'), 'Cota com a EntregaJá')
    expect(f.buscar('(?i)entregaja', '*.md').texto).toBe('b.md:1: Cota com a EntregaJá')
    expect((await f.rodar('vvpost validate --lint')).texto).toBe('saída 0\nvalidate --lint')
  })

  it('busca com glob', () => {
    const f = new Ferramentas(repo({ 'src/a.js': 'const cep = 1', 'docs/a.md': 'cep', 'src/sub/b.js': 'cep' }), [])
    expect(f.buscar('cep', 'src/**/*.js').texto.split('\n')).toEqual(['src/a.js:1: const cep = 1', 'src/sub/b.js:1: cep'])
    expect(globParaRegex('*.md').test('docs/a.md')).toBe(true)
    expect(globParaRegex('{a,b}.js').test('b.js')).toBe(true)
  })
})

describe('modo VVPost do agente próprio', () => {
  const schema = projectFileText('api/schemas/Pedido.schema.obk', { type: 'object', properties: { cep: { type: 'string' } } })

  it('valida o .obk antes de gravar e devolve a linha', async () => {
    const dir = repo({ 'api/schemas/Pedido.schema.obk': schema, 'api/vvpost.docs.json': '{}' })
    const modo = new ModoVvpost({ raiz: dir, workspace: 'api', cli: join(dir, 'sem-cli.js') })
    const f = new Ferramentas(dir, [], modo.ganchos())
    const r = await f.editar([{ caminho: 'api/schemas/Pedido.schema.obk', antigo: null, novo: 'schema Pedido {\n  type: [\n' }])
    expect(r.erro).toBe(true)
    expect(r.texto).toMatch(/linha \d+/)
    expect(r.texto).toMatch(/Formato \.obk/)
    expect(readFileSync(join(dir, 'api/schemas/Pedido.schema.obk'), 'utf8')).toBe(schema)
    const json = await f.editar([{ caminho: 'api/schemas/Pedido.schema.json', antigo: null, novo: '{}' }])
    expect(json.texto).toMatch(/está em \.obk: edite api\/schemas\/Pedido\.schema\.obk/)
  })

  it('o portão compara só achados: o resumo do workspace muda quando a tarefa apaga um fluxo', () => {
    const saida = [
      'Workspace ok: 2 conectores, 2 ambientes, 15 fluxos',
      'flows/loja-api/listarPedidos.flow.obk:12: listarPedidos: response example "200" doesn\'t match its schema',
      'warning: src/app.js: [endpoint-scenario] sem cenário',
      'warning: src/app.js: [doc-code-pending] coberto pelo sync',
      '4 problems in workspace /tmp/x'
    ].join('\n')
    expect(SEM_LINHA(saida)).toEqual(['flows/loja-api/listarPedidos.flow.obk: listarPedidos: response example "200" doesn\'t match its schema', 'warning: src/app.js: [endpoint-scenario] sem cenário'])
  })

  it('o mapa lista schemas, ambientes e páginas sem valores secretos', () => {
    const env = projectFileText('api/environments/homolog.env.obk', { id: 'homolog', variables: { LOJA_API_KEY: { value: 'segredo-123', isSecret: true }, URL: { value: 'x' } } })
    const dir = repo({ 'api/schemas/Pedido.schema.obk': schema, 'api/environments/homolog.env.obk': env, 'api/docs/frete.md': '# Frete\n\n## Cotação\n' })
    const m = mapaDoProjeto(dir, join(dir, 'api'))
    expect(m).toContain('api/schemas/Pedido.schema.obk')
    expect(m).toContain('homolog | LOJA_API_KEY*, URL | api/environments/homolog.env.obk')
    expect(m).toContain('api/docs/frete.md | Frete | Cotação')
    expect(m).not.toContain('segredo-123')
  })
})

/** Um modelo de mentira: devolve as respostas na ordem e guarda os pedidos. */
function roteiro(respostas: Partial<Anthropic.Message>[]): ClienteModelo & { pedidos: Anthropic.MessageCreateParamsNonStreaming[] } {
  const pedidos: Anthropic.MessageCreateParamsNonStreaming[] = []
  let i = 0
  return {
    pedidos,
    criar: async (p) => {
      pedidos.push(structuredClone(p))
      const r = respostas[i++]
      if (!r) throw new Error('roteiro acabou')
      return { id: `msg_${i}`, type: 'message', role: 'assistant', model: p.model, usage: { input_tokens: 1000, output_tokens: 100, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }, ...r } as Anthropic.Message
    }
  }
}

describe('laço pela Messages API', () => {
  it('lê, edita, roda e passa pelo portão dos testes; a transcrição tem a forma do stream-json', async () => {
    const dir = repo({ 'a.txt': 'velho', 'CLAUDE.md': '# Projeto\nRegra X.' })
    const sessao = new Sessao({ raiz: dir, modo: 'controle', permitidos: ['node -e'], testes: `node -e "process.exit(require('fs').readFileSync('a.txt','utf8')==='quebrado'?1:0)"` })
    await sessao.preparar()
    const eventos: Record<string, unknown>[] = []
    const modelo = roteiro([
      { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'ler', input: { itens: [{ caminho: 'a.txt', de: null, ate: null }] } }] as never },
      // Quebra o teste e termina: o portão recusa e o modelo corrige.
      { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't0', name: 'editar', input: { mudancas: [{ caminho: 'a.txt', antigo: null, novo: 'quebrado', apagar: null }] } }] as never },
      { stop_reason: 'end_turn', content: [{ type: 'text', text: 'pronto' }] as never },
      { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't2', name: 'editar', input: { mudancas: [{ caminho: 'a.txt', antigo: 'quebrado', novo: 'novo', apagar: null }] } }] as never },
      { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Troquei velho por novo.' }] as never }
    ])
    const fim = await lacoApi(sessao, 'troque velho por novo', { modelo: 'claude-haiku-5-5', esforco: 'low', maxRequisicoes: 10, tetoUsd: 1, emitir: (e) => eventos.push(e), cliente: modelo })
    expect(fim).toMatchObject({ terminou: true, requisicoes: 5, resposta: 'Troquei velho por novo.' })
    expect(readFileSync(join(dir, 'a.txt'), 'utf8')).toBe('novo')
    expect(sessao.eventosPortao.map((p) => p.recusou)).toEqual([true, false])
    // O pedido: ferramentas strict, prefixo em cache, thinking adaptativo e esforço baixo; o CLAUDE.md no sistema.
    const p = modelo.pedidos[0]!
    expect(p.tools!.map((t) => (t as Anthropic.Tool).name)).toEqual(['ler', 'buscar', 'editar', 'rodar'])
    expect((p.tools![0] as Anthropic.Tool).strict).toBe(true)
    expect(p).toMatchObject({ cache_control: { type: 'ephemeral' }, thinking: { type: 'adaptive' }, output_config: { effort: 'low' } })
    expect((p.system as Anthropic.TextBlockParam[])[0]!.text).toContain('Regra X.')
    expect(JSON.stringify(modelo.pedidos[3]!.messages)).toContain('O portão recusou o fim')
    const fimEv = eventos.at(-1)!
    expect(fimEv).toMatchObject({ type: 'result', subtype: 'success', num_turns: 5 })
    expect(fimEv.total_cost_usd).toBeCloseTo(5 * custo('claude-haiku-5-5', { input_tokens: 1000, output_tokens: 100 }))
    expect(eventos.filter((e) => e.type === 'assistant')).toHaveLength(5)
  })

  it('teste que já falhava antes do agente não segura o fim', async () => {
    const dir = repo({ 'a.txt': 'x' })
    const sessao = new Sessao({ raiz: dir, modo: 'controle', permitidos: ['node -e'], testes: 'node -e "process.exit(1)"' })
    await sessao.preparar()
    const fim = await lacoApi(sessao, 'x', { modelo: 'claude-haiku-5-5', esforco: 'low', maxRequisicoes: 3, tetoUsd: 1, emitir: () => {}, cliente: roteiro([{ stop_reason: 'end_turn', content: [{ type: 'text', text: 'ok' }] as never }]) })
    expect(fim.terminou).toBe(true)
  })

  it('para no teto de requisições', async () => {
    const dir = repo({ 'a.txt': 'x' })
    const sessao = new Sessao({ raiz: dir, modo: 'controle', permitidos: [] })
    const volta = { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't', name: 'buscar', input: { padrao: 'x', glob: null } }] as never } as const
    const fim = await lacoApi(sessao, 'x', { modelo: 'claude-haiku-5-5', esforco: 'low', maxRequisicoes: 2, tetoUsd: 1, emitir: () => {}, cliente: roteiro([volta, volta, volta]) })
    expect(fim).toMatchObject({ terminou: false, motivo: 'error_max_turns', requisicoes: 2 })
  })
})

describe('agente próprio: rodar no Windows', () => {
  const env = { Path: 'C:\\curl\\bin;C:\\node', PATHEXT: '.COM;.EXE;.BAT;.CMD', ComSpec: 'C:\\Windows\\cmd.exe' }
  const arquivos = new Set(['C:\\curl\\bin\\curl.exe', 'C:\\node\\npm.cmd', 'C:\\repo\\node_modules\\.bin\\vitest.cmd'])
  const existe = (p: string) => arquivos.has(p)

  it('regressão: .exe roda sem shell, o cabeçalho com espaço e a URL com & chegam inteiros', () => {
    const argv = ['curl', '-H', 'Authorization: Token abc', 'http://x/a?l=1&offset=0']
    expect(comandoWindows(argv, env, 'C:\\repo', existe)).toEqual({ cmd: 'C:\\curl\\bin\\curl.exe', args: argv.slice(1), verbatim: false })
  })

  it('.cmd vai por cmd /d /s /c com cada argumento citado e os metacaracteres escapados', () => {
    const w = comandoWindows(['npm', 'test', '--', '-t', 'a & b'], env, 'C:\\repo', existe)
    expect(w.cmd).toBe('C:\\Windows\\cmd.exe')
    expect(w.verbatim).toBe(true)
    expect(w.args).toEqual(['/d', '/s', '/c', '"C:\\node\\npm.cmd ^"test^" ^"--^" ^"-t^" ^"a^ ^&^ b^""'])
  })

  it('o shim de node_modules/.bin escapa duas vezes; aspas e barras seguem a regra do cmd', () => {
    expect(citarArgumento('a"b\\')).toBe('^"a\\^"b\\\\^"')
    expect(citarArgumento('x&y', true)).toBe('^^^"x^^^&y^^^"')
    const w = comandoWindows(['node_modules\\.bin\\vitest', '-t', 'a b'], env, 'C:\\repo', existe)
    expect(w.args[3]).toBe('"C:\\repo\\node_modules\\.bin\\vitest.cmd ^^^"-t^^^" ^^^"a^^^ b^^^""')
  })

  it('acha pelo PATH (Path em qualquer caixa) e pelo PATHEXT; o que não existe dá null', () => {
    expect(acharExecutavel('curl', env, 'C:\\repo', existe)).toBe('C:\\curl\\bin\\curl.exe')
    expect(acharExecutavel('node_modules\\.bin\\vitest', env, 'C:\\repo', existe)).toBe('C:\\repo\\node_modules\\.bin\\vitest.cmd')
    expect(acharExecutavel('nada', env, 'C:\\repo', existe)).toBeNull()
  })
})

describe('portão: o limite de recusas', () => {
  it('depois de recusar o máximo, passa e marca que liberou com pendência', async () => {
    const dir = repo({ 'a.txt': 'x' })
    const sessao = new Sessao({ raiz: dir, modo: 'controle', permitidos: ['node -e'], testes: `node -e "process.exit(require('fs').readFileSync('a.txt','utf8')==='x'?0:1)"`, recusas: 2 })
    await sessao.preparar()
    writeFileSync(join(dir, 'a.txt'), 'quebrado')
    expect(await sessao.portao()).toContain('O portão recusou o fim')
    expect(await sessao.portao()).toContain('O portão recusou o fim')
    expect(await sessao.portao()).toBeNull()
    expect(sessao.eventosPortao.map((p) => [p.recusou, p.liberou])).toEqual([[true, false], [true, false], [false, true]])
  })

  it('o prompt do modo vvpost diz como a página cita um endpoint e mapeia o write_docs_page', () => {
    const dir = repo({ 'api/x.env.obk': 'openbackend 1 x\nenvironment id=homolog name=Homolog\n' })
    const s = new Sessao({ raiz: dir, modo: 'vvpost', permitidos: [], workspace: 'api', cli: join(__dirname, '../out/main/cli.js') }).sistema()
    expect(s).toContain('{{> endpoint <id>}}')
    expect(s).toContain('divida em dois')
    expect(s).toContain('`write_docs_page`')
  })
})
