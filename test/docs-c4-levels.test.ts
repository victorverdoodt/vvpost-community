import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { composeDocumentation } from '@vvpost/core/docs'
import { parseC4Level } from '@vvpost/core/docs/c4-code'
import { codeContainers, dockerfileImages, importsOf, parseCompose, storeOfImage } from '@vvpost/core/docs/c4-levels'
import { loadFlows } from '@vvpost/core/flows/workspace'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const COMPOSE = `# a loja inteira
services:
  api:
    build:
      context: ./api
    depends_on:
      db:
        condition: service_healthy
      fila:
        condition: service_started
  web:
    build: ./web   # o front
    depends_on: [api]
  worker:
    image: loja/worker:1
    depends_on:
      - fila
  db:
    image: "postgres:16"
  fila:
    image: rabbitmq:3-management
volumes:
  dados: {}
`

function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-c4-'))
  dirs.push(dir)
  const all: Record<string, string> = { '.git/HEAD': 'ref: refs/heads/main\n', ...files }
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  return dir
}

const connector = (id: string, name: string, baseUrl: string, endpoints: { id: string; method: string; path: string }[], extra: Record<string, unknown> = {}) =>
  JSON.stringify({ id, name, version: '1.0.0', config: { baseUrl }, endpoints: endpoints.map((e) => ({ ...e, name: e.id })), ...extra })

async function compose(dir: string, source: string) {
  const ws = await loadWorkspace(join(dir, 'vvpost'))
  return composeDocumentation(ws, await loadFlows(join(dir, 'vvpost')), { source, config: {}, projectName: 'Loja' })
}

describe('o compose e os Dockerfiles como contêineres', () => {
  it('lê image, build (texto ou context) e depends_on (lista, mapa ou entre colchetes), ignorando comentários', () => {
    expect(parseCompose(COMPOSE)).toEqual([
      { name: 'api', build: './api', dependsOn: ['db', 'fila'] },
      { name: 'web', build: './web', dependsOn: ['api'] },
      { name: 'worker', image: 'loja/worker:1', dependsOn: ['fila'] },
      { name: 'db', image: 'postgres:16', dependsOn: [] },
      { name: 'fila', image: 'rabbitmq:3-management', dependsOn: [] }
    ])
    expect(parseCompose('version: "3"\n')).toEqual([])
  })

  it('o banco e a fila pela imagem, a tecnologia pelo FROM (a linguagem do build ganha do nginx do final)', () => {
    expect(storeOfImage('postgres:16')).toEqual({ kind: 'database', engine: 'postgres', tech: 'PostgreSQL' })
    expect(storeOfImage('bitnami/kafka')).toMatchObject({ kind: 'queue', tech: 'Kafka' })
    expect(storeOfImage('loja/api')).toBeNull()
    const images = dockerfileImages('FROM node:22 AS build\nRUN npm ci\nFROM nginx:alpine\nCOPY --from=build /app/dist /usr/share/nginx/html\nFROM build AS teste\n')
    expect(images).toEqual(['node:22', 'nginx:alpine'])
    const containers = codeContainers({
      compose: parseCompose(COMPOSE),
      dockerfiles: [
        { dir: 'web', images },
        { dir: 'api', images: ['mcr.microsoft.com/dotnet/sdk:10.0', 'mcr.microsoft.com/dotnet/aspnet:10.0'] },
        { dir: 'tools/importador', images: ['python:3.13'] }
      ],
      projectName: 'Loja'
    })
    expect(containers.map((c) => [c.name, c.kind, c.tech, c.dir])).toEqual([
      ['api', 'app', '.NET', 'api'],
      ['web', 'app', 'Node.js', 'web'],
      ['worker', 'app', undefined, undefined],
      ['db', 'database', 'PostgreSQL', undefined],
      ['fila', 'queue', 'RabbitMQ', undefined],
      // O Dockerfile que o compose não constrói é um contêiner pela pasta.
      ['importador', 'app', 'Python', 'tools/importador']
    ])
    // Sem compose nem Dockerfile, o projeto é um contêiner só.
    expect(codeContainers({ compose: [], dockerfiles: [], projectName: 'Loja' })).toEqual([{ name: 'Loja', kind: 'app', dir: '', dependsOn: [] }])
  })

  it('os imports de cada linguagem em pedaços, para saber que área usa qual', () => {
    const text = [
      'using Loja.Features.Contas;',
      "import { x } from '../Pedidos/servico'",
      "const y = require('../frete/calculo')",
      'from loja.estoque import reservar',
      'import com.loja.pagamentos.Gateway;'
    ].join('\n')
    expect(importsOf(text)).toEqual([
      ['Loja', 'Features', 'Contas'],
      ['Pedidos', 'servico'],
      ['frete', 'calculo'],
      ['loja', 'estoque'],
      ['com', 'loja', 'pagamentos', 'Gateway']
    ])
  })

  it('o argumento do {{> c4}} escolhe o nível', () => {
    expect(parseC4Level('')).toEqual({ level: 'context' })
    expect(parseC4Level('contexto')).toEqual({ level: 'context' })
    expect(parseC4Level('contêineres')).toEqual({ level: 'containers' })
    expect(parseC4Level('containers')).toEqual({ level: 'containers' })
    expect(parseC4Level('componentes src/Features')).toEqual({ level: 'components', folder: 'src/Features' })
    expect(parseC4Level('componentes')).toBeNull()
    expect(parseC4Level('codigo')).toBeNull()
  })
})

describe('{{> c4 conteineres}} e {{> c4 componentes <pasta>}} montados do código', () => {
  const files = () =>
    repo({
      'compose.yaml': COMPOSE,
      'api/Dockerfile': 'FROM node:22\nCMD ["node", "src/app.js"]\n',
      'web/Dockerfile': 'FROM node:22 AS build\nFROM nginx:alpine\n',
      'api/src/features/pedidos/rotas.js': "import { cliente } from '../clientes/repo'\napp.get('/pedidos', listar)\napp.post('/pedidos', criar)\nawait fetch(`https://viacep.com.br/ws/${cep}/json`)\n",
      'api/src/features/pedidos/modelo.js': "const pool = new Pool()\nawait pool.query('select 1')\n",
      'api/src/features/clientes/repo.js': "app.get('/clientes', listar)\n",
      'api/src/features/frete/calculo.js': "await got.post(`${FRETE}/cotacoes`)\n",
      'vvpost/connectors/loja.connector.vvpost.json': connector('loja', 'Loja API', '{{LOJA_URL}}', [{ id: 'pedidos', method: 'GET', path: '/pedidos' }, { id: 'criar', method: 'POST', path: '/pedidos' }]),
      'vvpost/connectors/clientes.connector.vvpost.json': connector('loja.clientes', 'Clientes', '{{LOJA_URL}}', [{ id: 'buscar', method: 'GET', path: '/clientes/{id}' }]),
      'vvpost/connectors/viacep.connector.vvpost.json': connector('viacep', 'ViaCEP', 'https://viacep.com.br', [{ id: 'cep', method: 'GET', path: '/ws/{cep}/json' }], { description: 'Consulta de CEP' }),
      'vvpost/connectors/frete.connector.vvpost.json': connector('frete', 'Transportadora', 'https://frete.exemplo', [{ id: 'cotar', method: 'POST', path: '/cotacoes' }])
    })

  it('contêineres: os serviços, o banco e a fila do compose, a API que a api expõe e as APIs de fora de quem chama', async () => {
    const dir = files()
    const { markdown, diagnostics } = await compose(dir, '# Arquitetura\n\n{{> c4 conteineres}}\n')
    expect(diagnostics.filter((d) => d.severity === 'error')).toEqual([])
    expect(markdown).toContain('C4Container')
    expect(markdown).toContain('System_Boundary(sistema, "Loja") {')
    // O conector de mesma URL base que o da rota casada é da mesma API (Clientes não casa pelo caminho).
    expect(markdown).toContain('Container(k0, "api", "Node.js", "Expõe Loja API; 3 rota(s)")')
    expect(markdown).toContain('Container(k1, "web", "Node.js", "")')
    expect(markdown).toContain('ContainerDb(d0, "db", "PostgreSQL", "")')
    expect(markdown).toContain('ContainerQueue(q1, "fila", "RabbitMQ", "")')
    expect(markdown).toContain('System_Ext(x0, "Transportadora", "")')
    expect(markdown).toContain('System_Ext(x1, "ViaCEP", "Consulta de CEP")')
    expect(markdown).toContain('Rel(k0, x0, "Chama", "HTTPS")')
    expect(markdown).toContain('Rel(k0, x1, "Chama", "HTTPS")')
    expect(markdown).not.toContain('"Clientes"')
    expect(markdown).toContain('Rel(k1, k0, "Usa")')
    expect(markdown).toContain('Rel(k0, d0, "Lê e grava")')
    expect(markdown).toContain('Rel(k0, q1, "Enfileira e consome")')
    expect(markdown).toContain('Rel(k2, q1, "Enfileira e consome")')
  })

  it('componentes: cada área da pasta, com as rotas, quem usa quem, o banco e a API de fora que cada uma chama', async () => {
    const dir = files()
    const { markdown, diagnostics } = await compose(dir, '{{> c4 componentes api/src/features}}\n')
    expect(diagnostics.filter((d) => d.severity === 'error')).toEqual([])
    expect(markdown).toContain('C4Component')
    expect(markdown).toContain('title Componentes de api (api/src/features)')
    expect(markdown).toContain('Container_Boundary(c, "api") {')
    expect(markdown).toContain('Component(a0, "clientes", "Node.js", "1 arquivo(s); 1 rota(s)")')
    expect(markdown).toContain('Component(a2, "pedidos", "Node.js", "2 arquivo(s); 2 rota(s)")')
    expect(markdown).toContain('Rel(a2, a0, "Usa")')
    expect(markdown).toContain('Rel(a2, d0, "Lê e grava")')
    expect(markdown).toMatch(/System_Ext\(x\d, "ViaCEP", ""\)/)
    expect(markdown).toMatch(/Rel\(a2, x\d, "Chama", "HTTPS"\)/)
    expect(markdown).toMatch(/Rel\(a1, x\d, "Chama", "HTTPS"\)/)
  })

  it('em inglês, o texto do diagrama sai em inglês', async () => {
    const dir = files()
    const ws = await loadWorkspace(join(dir, 'vvpost'))
    const { markdown } = await composeDocumentation(ws, await loadFlows(join(dir, 'vvpost')), { source: '{{> c4 containers}}\n', config: { language: 'en' }, projectName: 'Loja' })
    expect(markdown).toContain('title Loja containers')
    expect(markdown).toContain('Exposes Loja API; 3 route(s)')
    expect(markdown).toContain('"Reads and writes"')
  })

  it('pasta que não existe, nível desconhecido e hide=diagrams', async () => {
    const dir = files()
    const missing = await compose(dir, '{{> c4 componentes api/nada}}\n')
    expect(missing.diagnostics.map((d) => d.message)).toContainEqual(expect.stringContaining('a pasta "api/nada" não existe'))
    const unknown = await compose(dir, '{{> c4 codigo}}\n')
    expect(unknown.diagnostics.map((d) => d.message)).toContainEqual(expect.stringContaining('c4 não conhece "codigo"'))
    const hidden = await compose(dir, '{{> c4 conteineres hide=diagrams}}\n')
    expect(hidden.markdown).not.toContain('C4Container')
    // O contexto segue como era, com ou sem a palavra.
    const context = await compose(dir, '{{> c4 contexto}}\n\n{{> c4}}\n')
    expect(context.markdown.match(/C4Context/g)).toHaveLength(2)
  })

  it('sem compose nem Dockerfile, o projeto é o contêiner, com as APIs do catálogo que o código não chama', async () => {
    const dir = repo({
      'vvpost/connectors/viacep.connector.vvpost.json': connector('viacep', 'ViaCEP', 'https://viacep.com.br', [{ id: 'cep', method: 'GET', path: '/ws/{cep}/json' }])
    })
    const { markdown } = await compose(dir, '{{> c4 conteineres}}\n')
    expect(markdown).toContain('Container(k0, "Loja", "", "")')
    expect(markdown).toContain('System_Ext(x0, "ViaCEP", "")')
    expect(markdown).toContain('Rel(k0, x0, "Chama", "HTTPS")')
  })
})
