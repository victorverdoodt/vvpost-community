import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { readVault, updateVault } from '@vvpost/core/vault'
import { applyProjectOps } from '../src/main/project/apply'
import { createMcpServer, type McpServer } from '../src/main/mcp/server'

// A op de intenção rename: uma integração muda de nome (TransNorte → NorteLog) numa op só, com o
// conector, as variáveis (o valor da secreta vai junto no cofre), todas as caixas do nome e o código.

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
})

function write(dir: string, files: Record<string, unknown>) {
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), typeof data === 'string' ? data : `${JSON.stringify(data, null, 2)}\n`)
  }
}

function repo(): { root: string; project: string } {
  const root = mkdtempSync(join(tmpdir(), 'vvpost-rename-'))
  dirs.push(root)
  const project = join(root, 'api')
  write(root, {
    'src/frete/transnorte.js': "export function criarTransNorte() {\n  return process.env.TRANSNORTE_API_KEY\n}\n",
    'README.md': '# Loja\n\nFrete pela TransNorte.\n'
  })
  write(project, {
    'connectors/transnorte.connector.vvpost.json': {
      id: 'transnorte',
      name: 'TransNorte',
      version: '1.0.0',
      description: 'API de frete da TransNorte (transnorte).',
      config: { baseUrl: 'https://api.transnorte.example/v1', auth: { type: 'apiKey', in: 'header', name: 'X-Api-Key', value: '{{TRANSNORTE_API_KEY}}' } },
      endpoints: [{ id: 'cotar', name: 'Cotar frete na TransNorte', method: 'POST', path: '/cotacoes' }]
    },
    'environments/homolog.env.json': {
      id: 'homolog',
      name: 'Homologação',
      variables: {
        LOJA_URL: { type: 'string', value: 'http://localhost:3000' },
        TRANSNORTE_API_KEY: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true },
        TRANSNORTE_TIMEOUT: { type: 'string', value: '30' }
      }
    },
    'docs/frete.md': '# Frete\n\nA TransNorte cota o frete. Chave em `TRANSNORTE_API_KEY`, endereço em `TRANSNORTE_URL`.\n'
  })
  execFileSync('git', ['init', '-q'], { cwd: root })
  execFileSync('git', ['add', '-A'], { cwd: root })
  return { root, project }
}

const http = { cancel() {}, send: async () => ({ ok: false as const, error: { code: 'X', message: 'sem rede' } }) }

async function call(s: McpServer, name: string, args: Record<string, unknown>) {
  const res = (await s.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })) as {
    result: { isError: boolean; content: { text: string }[] }
  }
  return { isError: res.result.isError, data: JSON.parse(res.result.content[0]!.text) }
}

describe('edit_project: rename', () => {
  it('renomeia conector, variáveis (com o valor no cofre), todas as caixas e diz onde o nome está no código', async () => {
    const { root, project } = repo()
    await updateVault(project, (store) => {
      store['homolog'] = { TRANSNORTE_API_KEY: 'chave-de-teste' }
    })
    const s = createMcpServer({ workspaceDir: project, codeRepo: root, http: http as never, auth: createAuthEngine() })
    const res = await call(s, 'edit_project', { ops: [{ op: 'rename', from: 'TransNorte', to: 'NorteLog' }] })
    expect(res.data.ok).toBe(true)
    expect(res.data.renamed).toEqual([
      {
        from: 'TransNorte',
        to: 'NorteLog',
        connector: { from: 'transnorte', to: 'nortelog', baseUrl: 'https://api.nortelog.example/v1' },
        variables: [
          { from: 'TRANSNORTE_API_KEY', to: 'NORTELOG_API_KEY' },
          { from: 'TRANSNORTE_TIMEOUT', to: 'NORTELOG_TIMEOUT' }
        ],
        inCode: [
          { file: 'README.md', lines: [3] },
          { file: 'src/frete/transnorte.js', lines: [1, 2] }
        ],
        codeCommand: expect.any(String)
      }
    ])
    // O comando pronto troca o nome no código e move o arquivo, rodado da raiz do repositório.
    execFileSync('sh', ['-c', res.data.renamed[0].codeCommand], { cwd: root })
    expect(readFileSync(join(root, 'src/frete/nortelog.js'), 'utf8')).toBe('export function criarNorteLog() {\n  return process.env.NORTELOG_API_KEY\n}\n')
    expect(readFileSync(join(root, 'README.md'), 'utf8')).toBe('# Loja\n\nFrete pela NorteLog.\n')
    // O sufixo do -i (portável entre o sed do GNU e o do macOS) não deixa cópia para trás.
    expect(existsSync(join(root, 'README.md.vvpost-bak'))).toBe(false)
    const connector = JSON.parse(readFileSync(join(project, 'connectors/nortelog.connector.vvpost.json'), 'utf8'))
    expect(JSON.stringify(connector)).not.toMatch(/trans\s*norte/i)
    expect(connector).toMatchObject({ id: 'nortelog', name: 'NorteLog', config: { auth: { value: '{{NORTELOG_API_KEY}}' } } })
    const env = JSON.parse(readFileSync(join(project, 'environments/homolog.env.json'), 'utf8'))
    expect(Object.keys(env.variables)).toEqual(['LOJA_URL', 'NORTELOG_API_KEY', 'NORTELOG_TIMEOUT'])
    expect((await readVault(project))['homolog']).toEqual({ NORTELOG_API_KEY: 'chave-de-teste' })
    expect(readFileSync(join(project, 'docs/frete.md'), 'utf8')).toBe('# Frete\n\nA NorteLog cota o frete. Chave em `NORTELOG_API_KEY`, endereço em `NORTELOG_URL`.\n')
    // A chave nunca aparece na resposta.
    expect(JSON.stringify(res.data)).not.toContain('chave-de-teste')
    // As caixas que as outras trocas levaram não voltam como parecidas, e os achados antigos do lint
    // (endpoint sem cenário, agora no conector nortelog) não voltam como se fossem do rename.
    expect(res.data.nearMisses).toBeUndefined()
    expect(res.data.note).toMatch(/não aparece mais/)
    expect(res.data.lint?.new ?? res.data.lint?.findings).toBeUndefined()
  })

  it('writePage aceita o arquivo sem docs/ e content no lugar de markdown', async () => {
    const { project } = repo()
    const s = createMcpServer({ workspaceDir: project, http: http as never, auth: createAuthEngine() })
    const res = await call(s, 'edit_project', { ops: [{ op: 'writePage', file: 'frete.md', content: '# Frete\n\nNova.\n' }] })
    expect(res.data.ok).toBe(true)
    expect(readFileSync(join(project, 'docs/frete.md'), 'utf8')).toBe('# Frete\n\nNova.\n')
  })

  it('as ops seguintes do lote acham os endpoints do conector guardado como fluxos pelo id novo', async () => {
    // Da bateria do Fable (trocar-dependencia): rename + deleteEndpoint no id novo recusava o endpoint, e o agente
    // gastava mais duas chamadas.
    const root = mkdtempSync(join(tmpdir(), 'vvpost-rename-'))
    dirs.push(root)
    cpSync(join(__dirname, '..', 'bench', 'agentes', 'vvpost', 'api'), join(root, 'api'), { recursive: true })
    execFileSync('git', ['init', '-q'], { cwd: root })
    const s = createMcpServer({ workspaceDir: join(root, 'api'), codeRepo: root, http: http as never, auth: createAuthEngine(), trackExternalEdits: false })
    const res = await call(s, 'edit_project', { ops: [{ op: 'rename', from: 'TransNorte', to: 'NorteLog' }, { op: 'deleteEndpoint', connectorId: 'nortelog', endpointId: 'rastrear' }] })
    expect(res.data.errors).toBeUndefined()
    expect(res.data.ok).toBe(true)
    const base = JSON.parse(readFileSync(join(root, 'api', 'flows/nortelog/cotarFrete.flow.vvpost.json'), 'utf8'))
    expect(base.extends).toBe('nortelog')
    expect(existsSync(join(root, 'api', 'flows/nortelog/rastrear.flow.vvpost.json'))).toBe(false)
  })

  it('erro numa op do lote aponta a op rename que o agente mandou', async () => {
    const { project } = repo()
    const s = createMcpServer({ workspaceDir: project, http: http as never, auth: createAuthEngine() })
    const res = await call(s, 'edit_project', { ops: [{ op: 'rename', from: 'TransNorte', to: 'x' }] })
    expect(res.data.code).toBe('INVALID_ARGS')
    expect(JSON.stringify(res.data)).toMatch(/ops\[0\] \(rename\)/)
  })
})

describe('renameVariable', () => {
  it('muda a chave na mesma posição e recusa nome que já existe', async () => {
    const { project } = repo()
    const ok = await applyProjectOps(project, [{ op: 'renameVariable', from: 'TRANSNORTE_TIMEOUT', to: 'FRETE_TIMEOUT' }])
    expect(ok.errors).toEqual([])
    const env = JSON.parse(readFileSync(join(project, 'environments/homolog.env.json'), 'utf8'))
    expect(Object.keys(env.variables)).toEqual(['LOJA_URL', 'TRANSNORTE_API_KEY', 'FRETE_TIMEOUT'])
    const taken = await applyProjectOps(project, [{ op: 'renameVariable', from: 'FRETE_TIMEOUT', to: 'LOJA_URL' }])
    expect(taken.errors[0]!.message).toMatch(/já tem a variável "LOJA_URL"/)
    const missing = await applyProjectOps(project, [{ op: 'renameVariable', from: 'NADA', to: 'OUTRA' }])
    expect(missing.errors[0]!.message).toMatch(/não existe em nenhum ambiente/)
  })
})

describe('deprecateEndpoint', () => {
  it('marca obsoleto com o dia e o substituto em campos, e os headers nos exemplos de sucesso', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vvpost-deprecate-'))
    dirs.push(dir)
    write(dir, {
      'connectors/loja.connector.vvpost.json': {
        id: 'loja',
        name: 'Loja',
        version: '1.0.0',
        config: { baseUrl: 'https://loja.exemplo.com' },
        endpoints: [
          {
            id: 'produtos',
            name: 'Produtos',
            description: 'Lista os produtos.\n\nObsoleto: sai do ar em 01/01/2027.',
            method: 'GET',
            path: '/produtos',
            examples: [
              { id: 'ok', name: 'OK', status: 200, body: [] },
              { id: 'erro', name: 'Erro', status: 500, body: {} }
            ]
          }
        ]
      }
    })
    const successor = 'https://catalogo.loja.example/v1/produtos'
    const r = await applyProjectOps(dir, [{ op: 'deprecateEndpoint', connectorId: 'loja', endpointId: 'produtos', sunset: '2027-06-30', successor }])
    expect(r.errors).toEqual([])
    const e = JSON.parse(readFileSync(join(dir, 'connectors/loja.connector.vvpost.json'), 'utf8')).endpoints[0]
    expect(e.deprecated).toBe(true)
    expect(e).toMatchObject({ sunset: '2027-06-30', successor })
    // A nota de uma versão antiga da op sai da descrição: o endpoint mostra o mesmo pelos campos.
    expect(e.description).toBe('Lista os produtos.')
    expect(e.examples[0].headers).toEqual({ Deprecation: 'true', Sunset: 'Wed, 30 Jun 2027 23:59:59 GMT', Link: `<${successor}>; rel="successor-version"` })
    expect(e.examples[1].headers).toBeUndefined()
    // De novo, com outra data e sem substituto: os campos são trocados.
    await applyProjectOps(dir, [{ op: 'deprecateEndpoint', connectorId: 'loja', endpointId: 'produtos', sunset: '2027-07-31' }])
    const again = JSON.parse(readFileSync(join(dir, 'connectors/loja.connector.vvpost.json'), 'utf8')).endpoints[0]
    expect(again.sunset).toBe('2027-07-31')
    expect(again.successor).toBeUndefined()
    const bad = await applyProjectOps(dir, [{ op: 'deprecateEndpoint', connectorId: 'loja', endpointId: 'produtos', sunset: '30/06/2027' }])
    expect(bad.errors[0]!.message).toMatch(/AAAA-MM-DD/)
  })
})

describe('deprecateEndpoint num endpoint guardado como fluxo', () => {
  it('o dia e o substituto vão para o arquivo do fluxo e voltam no endpoint', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vvpost-deprecate-flow-'))
    dirs.push(dir)
    write(dir, {
      'connectors/loja.connector.vvpost.json': { id: 'loja', name: 'Loja', version: '1.0.0', config: { baseUrl: 'https://loja.exemplo.com' } },
      'flows/loja/produtos.flow.vvpost.json': {
        id: 'loja.produtos',
        name: 'Produtos',
        extends: 'loja',
        nodes: [{ id: 'request', name: 'Request', type: 'request', request: { method: 'GET', url: '/produtos' } }],
        examples: [{ id: 'ok', name: 'OK', status: 200, body: [] }]
      }
    })
    const r = await applyProjectOps(dir, [{ op: 'deprecateEndpoint', connectorId: 'loja', endpointId: 'produtos', sunset: '2027-06-30', successor: 'https://catalogo.example/v1/produtos' }])
    expect(r.errors).toEqual([])
    const flow = JSON.parse(readFileSync(join(dir, 'flows/loja/produtos.flow.vvpost.json'), 'utf8'))
    expect(flow).toMatchObject({ deprecated: true, sunset: '2027-06-30', successor: 'https://catalogo.example/v1/produtos' })
    expect(flow.examples[0].headers.Sunset).toBe('Wed, 30 Jun 2027 23:59:59 GMT')
  })
})

describe('consulta curta', () => {
  it('o resumo do catálogo traz as rotas, e sem projetos as instruções não citam o list_projects', async () => {
    const { project } = repo()
    const s = createMcpServer({ workspaceDir: project, http: http as never, auth: createAuthEngine() })
    const summary = await call(s, 'get_api_catalog', { view: 'summary' })
    expect(summary.data.connectors[0].routes).toEqual(['cotar: POST /cotacoes'])
    const init = (await s.handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } })) as {
      result: { instructions: string }
    }
    expect(init.result.instructions).not.toContain('list_projects')
    // O initialize deixa o aquecimento da busca em segundo plano; no Windows ele prende a pasta do afterEach.
    await s.settled()
  })
})

describe('select que não acha o campo', () => {
  it('diz a forma da resposta para o próximo select acertar o caminho', async () => {
    const { selectedBody } = await import('../src/main/mcp/tools')
    const r = selectedBody(JSON.stringify({ pedidos: [{ id: 'p1', status: 'cancelado', itens: [{ produtoId: 'x' }] }], total: 1 }), ['[].id', 'pedidos[].id'])
    expect(r.body).toEqual({ pedidos: [{ id: 'p1' }] })
    expect(r.selectError).toBe('sem esses campos na resposta: [].id; a resposta é { pedidos: [{ id, status, itens: [{ produtoId }] }], total }')
  })
})

describe('edit_project: o que revisar depois do lote', () => {
  it('o conector apagado que ainda aparece nas páginas e no código, e as páginas que citam os vizinhos de um endpoint novo', async () => {
    const { root, project } = repo()
    write(project, {
      'connectors/loja.connector.vvpost.json': {
        id: 'loja',
        name: 'Loja',
        version: '1.0.0',
        endpoints: [
          { id: 'obterPedido', name: 'Obter', method: 'GET', path: '/pedidos/{id}' },
          { id: 'cancelar', name: 'Cancelar', method: 'POST', path: '/pedidos/{id}/cancelamento' }
        ]
      },
      'docs/guia.md': '# Guia\n\n`GET /pedidos/{id}` devolve o pedido.\n',
      'docs/geral.md': '# Geral\n\n{{> connector loja}}\n'
    })
    const s = createMcpServer({ workspaceDir: project, codeRepo: root, http: http as never, auth: createAuthEngine() })
    const novo = await call(s, 'edit_project', { ops: [{ op: 'upsertEndpoint', connectorId: 'loja', endpoint: { id: 'rastrear', name: 'Rastrear', method: 'GET', path: '/pedidos/{id}/rastreio' } }] })
    expect(novo.data.ok).toBe(true)
    // O guia cita uma rota vizinha; a página que só tem {{> connector loja}} já lista o novo sozinha.
    expect(novo.data.review.docsToReview).toEqual([{ endpoint: 'loja/rastrear', pages: ['docs/guia.md'] }])

    const apagado = await call(s, 'edit_project', { ops: [{ op: 'deleteConnector', id: 'transnorte' }] })
    expect(apagado.data.ok).toBe(true)
    expect(apagado.data.review.stillMentioned).toEqual([
      {
        connector: 'transnorte',
        docs: [{ file: 'docs/frete.md', lines: [3] }],
        catalog: [{ file: 'environments/homolog.env.json', lines: [9, 14] }],
        code: [
          { file: 'README.md', lines: [3] },
          { file: 'src/frete/transnorte.js', lines: [1, 2] }
        ]
      }
    ])
    expect(apagado.data.review.hint).toMatch(/no mesmo trabalho/)
  })

  it('regressão: num projeto em .obk, o ambiente que ainda cita o conector apagado entra em catalog', async () => {
    const { root, project } = repo()
    const { migrateToObk } = await import('../src/main/project/migrate-obk')
    expect((await migrateToObk(project)).converted.map((c) => c.to)).toContain('environments/homolog.env.obk')
    const s = createMcpServer({ workspaceDir: project, codeRepo: root, http: http as never, auth: createAuthEngine() })
    const apagado = await call(s, 'edit_project', { ops: [{ op: 'deleteConnector', id: 'transnorte' }] })
    expect(apagado.data.ok).toBe(true)
    const [mention] = apagado.data.review.stillMentioned
    expect(mention.catalog.map((c: { file: string }) => c.file)).toEqual(['environments/homolog.env.obk'])
  })

  it('o conector guardado como fluxo-base que sai pelo deleteFlow também, com o nome acentuado no README', async () => {
    const { root, project } = repo()
    write(project, {
      'flows/entregaja/entregaja.flow.vvpost.json': { id: 'entregaja', name: 'EntregaJá', version: '1.0.0', defaults: { baseUrl: 'https://entregaja.example' }, nodes: [] },
      'flows/entregaja/cotar.flow.vvpost.json': {
        id: 'entregaja.cotar',
        name: 'Cotar',
        extends: 'entregaja',
        nodes: [{ id: 'request', name: 'Request', type: 'request', request: { method: 'GET', url: '/cotacoes' } }]
      }
    })
    writeFileSync(join(root, 'README.md'), 'Frete com as parceiras (TransNorte e, como reserva, EntregaJá).\n')
    execFileSync('git', ['add', '-A'], { cwd: root })
    const s = createMcpServer({ workspaceDir: project, codeRepo: root, http: http as never, auth: createAuthEngine() })
    const r = await call(s, 'edit_project', { ops: [{ op: 'deleteFlow', id: 'entregaja.cotar' }, { op: 'deleteFlow', id: 'entregaja' }] })
    expect(r.data.ok).toBe(true)
    expect(r.data.review.stillMentioned).toEqual([{ connector: 'entregaja', code: [{ file: 'README.md', lines: [1] }] }])
  })
})
