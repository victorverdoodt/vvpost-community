// Escala: N serviços (4, 8 ou 16) num monorepo que compartilham a autenticação, o formato de erro e o schema
// de endereço (em comum/), cada um com a sua API. Mede se o custo de uma mudança transversal e de uma pergunta
// de leitura cresce com N, e o que sobra de velho na documentação no fim.
//   baseline  docs/organizacao.md e, por serviço, servicos/<s>/README.md e servicos/<s>/openapi.yaml completos
//             (a auth, o Erro e o Endereco repetidos em cada um, como costuma ser);
//   vvpost    um projeto do VVPost com o fluxo-base `org` (a auth) de que cada serviço herda por `extends`, o
//             schema Endereco compartilhado, a página da organização e uma página por serviço que cita o conector.
// Tarefas: escala-auth, escala-erro, escala-campo (transversais) e escala-enderecos, escala-erros-exames (leitura).
//   node bench/agentes/escala.mjs --n 4,8,16 --rodadas 3 [--variantes baseline,vvpost,heranca] [--saida <pasta>]
//   node bench/agentes/escala.mjs --resumir <pasta>
//   --obk: o projeto do VVPost em .obk (benchmark v2). Retomável, com o teto de custo e a rodada de infra refeita.
import './legado.mjs'
import { spawnSync } from 'node:child_process'
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sessao } from './prolongado.mjs'
import { sobras } from './manutencao.mjs'
import { paraObk } from './obk.mjs'
import { ehInfra, podeRodar, pulada, REFAZER_INFRA, registrar } from './v2/orcamento.mjs'

const AQUI = dirname(fileURLToPath(import.meta.url))
const CLI = join(resolve(AQUI, '../..'), 'out/main/cli.js')
const TODOS = ['pacientes', 'consultas', 'exames', 'vacinas', 'receitas', 'faturas', 'convenios', 'laudos', 'internacoes', 'farmacia', 'estoque', 'profissionais', 'unidades', 'avisos', 'pesquisas', 'prontuarios']
// Metade dos serviços recebe um endereço no POST (a pergunta escala-enderecos pede quais).
const comEndereco = (s) => TODOS.indexOf(s) % 2 === 0
const titulo = (s) => s[0].toUpperCase() + s.slice(1)
export const TAREFAS_ESCALA = ['escala-auth', 'escala-erro', 'escala-campo', 'escala-enderecos', 'escala-erros-exames']
const LEITURA = ['escala-enderecos', 'escala-erros-exames']
const git = (cwd, ...a) => spawnSync('git', ['-c', 'user.name=bench', '-c', 'user.email=bench@example.com', ...a], { cwd, encoding: 'utf8' })
const ler = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '')
const escrever = (p, t) => (mkdirSync(dirname(p), { recursive: true }), writeFileSync(p, t))

// ---- O monorepo --------------------------------------------------------------------------------

const COMUM = {
  'comum/auth.js': `// Autenticação comum a todos os serviços: a chave da organização no header X-Api-Key.
import { ErroApi } from './erros.js'

export function autenticar(headers, chave = process.env.API_KEY ?? 'dev') {
  if (headers['x-api-key'] !== chave) throw new ErroApi(401, 'NAO_AUTENTICADO', 'Chave ausente ou inválida')
}
`,
  'comum/erros.js': `export class ErroApi extends Error {
  constructor(status, codigo, mensagem) {
    super(mensagem)
    this.status = status
    this.codigo = codigo
  }
}

export const corpoDeErro = (e) => ({ erro: { codigo: e.codigo, mensagem: e.message } })
`,
  'comum/endereco.js': `// O endereço compartilhado: { cep, logradouro, numero }, cep com 8 dígitos.
import { ErroApi } from './erros.js'

export function validarEndereco(e) {
  if (!e || typeof e.logradouro !== 'string' || typeof e.numero !== 'string' || !/^\\d{8}$/.test(e.cep ?? '')) {
    throw new ErroApi(400, 'ENDERECO_INVALIDO', 'Endereço precisa de cep (8 dígitos), logradouro e número')
  }
  return { cep: e.cep, logradouro: e.logradouro, numero: e.numero }
}
`,
  'comum/servico.js': `// Monta um serviço: GET e POST /<recurso> e GET /<recurso>/{id}, todos autenticados.
import { autenticar } from './auth.js'
import { ErroApi, corpoDeErro } from './erros.js'
import { validarEndereco } from './endereco.js'

export function criarServico({ recurso, comEndereco }) {
  const itens = new Map()
  let seq = 0
  return {
    async handle(metodo, caminho, headers = {}, corpo) {
      try {
        autenticar(headers)
        const m = caminho.match(new RegExp('^/' + recurso + '(?:/([\\\\w-]+))?$'))
        if (!m) throw new ErroApi(404, 'ROTA_INEXISTENTE', metodo + ' ' + caminho + ' não existe')
        if (metodo === 'GET' && !m[1]) return { status: 200, body: { [recurso]: [...itens.values()] } }
        if (metodo === 'GET') {
          const item = itens.get(m[1])
          if (!item) throw new ErroApi(404, 'NAO_ENCONTRADO', recurso + ' ' + m[1] + ' não existe')
          return { status: 200, body: item }
        }
        if (metodo === 'POST' && !m[1]) {
          if (typeof corpo?.nome !== 'string' || !corpo.nome) throw new ErroApi(400, 'DADOS_INVALIDOS', 'Informe o nome')
          const item = { id: recurso.slice(0, 3) + '-' + ++seq, nome: corpo.nome, ...(comEndereco && { endereco: validarEndereco(corpo.endereco) }) }
          itens.set(item.id, item)
          return { status: 201, body: item }
        }
        throw new ErroApi(404, 'ROTA_INEXISTENTE', metodo + ' ' + caminho + ' não existe')
      } catch (e) {
        if (e instanceof ErroApi) return { status: e.status, body: corpoDeErro(e) }
        throw e
      }
    }
  }
}
`
}

const codigoServico = (s) => `import { criarServico } from '../../comum/servico.js'

// Serviço de ${s}.
export const servico = () => criarServico({ recurso: '${s}', comEndereco: ${comEndereco(s)} })
`

const TESTE = (servicos) => `import { test } from 'node:test'
import assert from 'node:assert/strict'
${servicos.map((s, i) => `import { servico as s${i} } from '../servicos/${s}/app.js'`).join('\n')}

const auth = { 'x-api-key': 'dev' }
for (const [nome, criar, endereco] of [${servicos.map((s, i) => `['${s}', s${i}, ${comEndereco(s)}]`).join(', ')}]) {
  test(nome + ': cria, lê e exige a chave', async () => {
    const app = criar()
    const corpo = { nome: 'X', ...(endereco && { endereco: { cep: '01310100', logradouro: 'Av. Paulista', numero: '1000' } }) }
    const r = await app.handle('POST', '/' + nome, auth, corpo)
    assert.equal(r.status, 201)
    assert.equal((await app.handle('GET', '/' + nome + '/' + r.body.id, auth)).body.id, r.body.id)
    assert.equal((await app.handle('GET', '/' + nome, {})).status, 401)
  })
}
`

const ENDERECO_YAML = `    Endereco:
      type: object
      required: [cep, logradouro, numero]
      properties:
        cep: { type: string, pattern: '^\\d{8}$', description: CEP só com dígitos, example: '01310100' }
        logradouro: { type: string, example: Av. Paulista }
        numero: { type: string, example: '1000' }`

const spec = (s) => `openapi: 3.1.0
info:
  title: ${titulo(s)}
  version: 1.0.0
  description: Serviço de ${s} da clínica.
servers:
  - url: https://${s}.clinica.example
security:
  - chave: []
paths:
  /${s}:
    get:
      operationId: listar${titulo(s)}
      summary: Lista ${s}
      responses:
        '200':
          description: Lista
          content:
            application/json:
              schema:
                type: object
                properties:
                  ${s}:
                    type: array
                    items: { $ref: '#/components/schemas/${titulo(s)}' }
        '401': { $ref: '#/components/responses/NaoAutenticado' }
    post:
      operationId: criar${titulo(s)}
      summary: Cria um item de ${s}
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [nome${comEndereco(s) ? ', endereco' : ''}]
              properties:
                nome: { type: string }${comEndereco(s) ? "\n                endereco: { $ref: '#/components/schemas/Endereco' }" : ''}
            example:
              nome: Exemplo${comEndereco(s) ? "\n              endereco: { cep: '01310100', logradouro: Av. Paulista, numero: '1000' }" : ''}
      responses:
        '201':
          description: Criado
          content:
            application/json:
              schema: { $ref: '#/components/schemas/${titulo(s)}' }
        '400': { $ref: '#/components/responses/Erro' }
        '401': { $ref: '#/components/responses/NaoAutenticado' }
  /${s}/{id}:
    get:
      operationId: obter${titulo(s)}
      summary: Um item de ${s}
      parameters:
        - { name: id, in: path, required: true, schema: { type: string } }
      responses:
        '200':
          description: O item
          content:
            application/json:
              schema: { $ref: '#/components/schemas/${titulo(s)}' }
        '401': { $ref: '#/components/responses/NaoAutenticado' }
        '404': { $ref: '#/components/responses/Erro' }
components:
  securitySchemes:
    chave:
      type: apiKey
      in: header
      name: X-Api-Key
      description: A chave da organização (API_KEY)
  responses:
    Erro:
      description: Erro com código estável
      content:
        application/json:
          schema: { $ref: '#/components/schemas/Erro' }
    NaoAutenticado:
      description: Sem o header X-Api-Key ou com a chave errada
      content:
        application/json:
          schema: { $ref: '#/components/schemas/Erro' }
          example: { erro: { codigo: NAO_AUTENTICADO, mensagem: Chave ausente ou inválida } }
  schemas:
    ${titulo(s)}:
      type: object
      required: [id, nome]
      properties:
        id: { type: string }
        nome: { type: string }${comEndereco(s) ? "\n        endereco: { $ref: '#/components/schemas/Endereco' }" : ''}
${comEndereco(s) ? ENDERECO_YAML + '\n' : ''}    Erro:
      type: object
      required: [erro]
      properties:
        erro:
          type: object
          required: [codigo, mensagem]
          properties:
            codigo: { type: string }
            mensagem: { type: string }
`

const erros = (s) => `\`400 DADOS_INVALIDOS\`${comEndereco(s) ? ', `400 ENDERECO_INVALIDO`' : ''}, \`401 NAO_AUTENTICADO\`, \`404 NAO_ENCONTRADO\` e \`404 ROTA_INEXISTENTE\``

const ORGANIZACAO = `# Organização

Convenções comuns a todos os serviços da clínica (código em \`comum/\`).

## Autenticação

Todo serviço exige a chave da organização no header \`X-Api-Key\` (variável \`API_KEY\`). Sem ela, ou com a
chave errada, a resposta é \`401 NAO_AUTENTICADO\`.

## Erros

Todo erro tem o corpo \`{ erro: { codigo, mensagem } }\`, com um código estável em maiúsculas.

## Endereço

O endereço tem \`cep\` (8 dígitos, sem hífen), \`logradouro\` e \`numero\`. Endereço inválido responde
\`400 ENDERECO_INVALIDO\`.
`

const readmeServico = (s) => `# ${titulo(s)}

Serviço de ${s} da clínica (\`servicos/${s}/app.js\`). A API está em [\`openapi.yaml\`](openapi.yaml).

## Autenticação

Header \`X-Api-Key\` com a chave da organização; sem ela, \`401 NAO_AUTENTICADO\`.

## Endpoints

| Método | Caminho | O que faz |
| --- | --- | --- |
| GET | \`/${s}\` | Lista |
| POST | \`/${s}\` | Cria, com \`nome\`${comEndereco(s) ? ' e `endereco` (`cep`, `logradouro`, `numero`)' : ''} |
| GET | \`/${s}/{id}\` | Um item |

Erros: ${erros(s)}.
`

const paginaServico = (s) => `# ${titulo(s)}

Serviço de ${s} da clínica (\`servicos/${s}/app.js\`), com a autenticação da organização.

Erros: ${erros(s)}.

{{> connector ${s}}}
`

export function prepararEscala(variante, destino, n) {
  const servicos = TODOS.slice(0, n)
  mkdirSync(destino, { recursive: true })
  escrever(join(destino, 'package.json'), JSON.stringify({ name: 'clinica-servicos', version: '1.0.0', private: true, type: 'module', scripts: { test: 'node --test test/*.test.js' } }, null, 2) + '\n')
  escrever(join(destino, '.gitignore'), 'node_modules\n.env*\n')
  for (const [f, t] of Object.entries(COMUM)) escrever(join(destino, f), t)
  for (const s of servicos) escrever(join(destino, 'servicos', s, 'app.js'), codigoServico(s))
  escrever(join(destino, 'test', 'servicos.test.js'), TESTE(servicos))
  const lista = servicos.map((s) => `- [${titulo(s)}](servicos/${s}/README.md)`).join('\n')
  if (variante === 'baseline') {
    escrever(join(destino, 'docs', 'organizacao.md'), ORGANIZACAO)
    for (const s of servicos) {
      escrever(join(destino, 'servicos', s, 'openapi.yaml'), spec(s))
      escrever(join(destino, 'servicos', s, 'README.md'), readmeServico(s))
    }
    escrever(join(destino, 'README.md'), `# Serviços da clínica\n\n${n} serviços em \`servicos/\`, com o comum em \`comum/\`. Convenções em [docs/organizacao.md](docs/organizacao.md).\n\n${lista}\n`)
    escrever(join(destino, 'CLAUDE.md'), `# Serviços da clínica\n\n## Documentação\n\nA documentação anda junto com o código: as convenções em \`docs/organizacao.md\` e, por serviço, \`servicos/<s>/README.md\` e a spec \`servicos/<s>/openapi.yaml\`. Ao mudar o código, atualize no mesmo trabalho, sem esperar pedido, tudo o que descreve o que mudou. Os testes ficam em \`test/\` (\`npm test\`).\n`)
  } else {
    montarVvpost(destino, servicos, { heranca: variante === 'heranca' })
    escrever(join(destino, 'README.md'), `# Serviços da clínica\n\n${n} serviços em \`servicos/\`, com o comum em \`comum/\`. A documentação é o projeto do VVPost em \`api/\`.\n`)
    const regra = spawnSync(process.execPath, [CLI, 'docs', 'agents'], { encoding: 'utf8' }).stdout
    escrever(join(destino, 'CLAUDE.md'), `# Serviços da clínica\n\n## Documentação\n\nA documentação fica no projeto do VVPost em \`api/\` (servidor MCP \`vvpost\`), e anda junto com o código: as convenções da organização no fluxo-base \`org\` (a autenticação, que todo serviço herda) e na página \`organizacao\`, e um conector e uma página por serviço. Os testes ficam em \`test/\` (\`npm test\`).\n\n${regra}`)
    const r = spawnSync(process.execPath, [CLI, 'docs', 'skills', '--out', destino], { encoding: 'utf8' })
    if (r.status !== 0) throw new Error(`vvpost docs skills: ${r.stderr || r.stdout}`)
  }
  git(destino, 'init', '-q', '-b', 'main')
  git(destino, 'add', '-A')
  git(destino, 'commit', '-qm', 'estado inicial')
  return destino
}

// O projeto do VVPost: as mesmas specs pelo importador, a auth tirada de cada serviço e posta no fluxo-base `org`,
// de que cada serviço herda.
function montarVvpost(destino, servicos, { heranca = false } = {}) {
  const ws = join(destino, 'api')
  const tmp = mkdtempSync(join(tmpdir(), 'vvpost-escala-'))
  for (const s of servicos) escrever(join(tmp, 'specs', `${s}.yaml`), spec(s))
  mkdirSync(join(tmp, 'ws'), { recursive: true })
  const r = spawnSync(process.execPath, [CLI, 'import', ...servicos.map((s) => join(tmp, 'specs', `${s}.yaml`)), '--workspace', join(tmp, 'ws')], { encoding: 'utf8', env: { ...process.env, VVPOST_VAULT_DIR: join(tmp, '.cofre') } })
  if (r.status !== 0) throw new Error(`vvpost import: ${r.stdout}${r.stderr}`)
  cpSync(join(tmp, 'ws', 'flows'), join(ws, 'flows'), { recursive: true })
  if (existsSync(join(tmp, 'ws', 'schemas'))) cpSync(join(tmp, 'ws', 'schemas'), join(ws, 'schemas'), { recursive: true })
  rmSync(tmp, { recursive: true, force: true })
  let auth
  const raizes = []
  for (const dir of readdirSync(join(ws, 'flows'))) {
    for (const f of readdirSync(join(ws, 'flows', dir))) {
      const p = join(ws, 'flows', dir, f)
      const flow = JSON.parse(readFileSync(p, 'utf8'))
      delete flow.source
      if (flow.id === dir && flow.defaults) {
        auth = flow.defaults.auth ?? auth
        delete flow.defaults.auth
        flow.defaults.baseUrl = `{{${dir.toUpperCase()}_URL}}`
        flow.extends = 'org'
        raizes.push({ p, flow })
      }
      writeFileSync(p, JSON.stringify(flow, null, 2) + '\n')
    }
  }
  // Com herança: a resposta que a importação subiu igual para a raiz de todos os serviços (o 401 da chave) sai
  // deles e fica uma vez só no fluxo-base `org`.
  const comuns = heranca ? (raizes[0]?.flow.defaults?.responses ?? []).filter((x) => raizes.every(({ flow }) => (flow.defaults?.responses ?? []).some((y) => JSON.stringify(y) === JSON.stringify(x)))) : []
  if (comuns.length) for (const { p, flow } of raizes) {
    flow.defaults.responses = flow.defaults.responses.filter((y) => !comuns.some((x) => JSON.stringify(x) === JSON.stringify(y)))
    if (!flow.defaults.responses.length) delete flow.defaults.responses
    writeFileSync(p, JSON.stringify(flow, null, 2) + '\n')
  }
  escrever(join(ws, 'flows', 'org', 'org.flow.vvpost.json'), JSON.stringify({ $schema: 'https://vvpost.dev/schemas/v1/flow.json', id: 'org', name: 'Organização', description: 'A base de todos os serviços da clínica: a chave da organização no header X-Api-Key.', version: '1.0.0', defaults: { auth: { ...(auth ?? { type: 'apiKey', name: 'X-Api-Key', in: 'header' }), value: '{{API_KEY}}' }, ...(comuns.length ? { responses: comuns } : {}) }, nodes: [] }, null, 2) + '\n')
  escrever(join(ws, 'environments', 'local.env.json'), JSON.stringify({ $schema: 'https://vvpost.dev/schemas/v1/environment.json', id: 'local', name: 'Local', variables: { API_KEY: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true }, ...Object.fromEntries(servicos.map((s, i) => [`${s.toUpperCase()}_URL`, { type: 'string', value: `http://127.0.0.1:${4000 + i}` }])) } }, null, 2) + '\n')
  escrever(join(ws, '.gitignore'), '.vvpost/*.local.json\n')
  escrever(join(ws, 'vvpost.docs.json'), JSON.stringify({ $schema: 'https://vvpost.dev/schemas/v1/docs.json', title: 'Serviços da clínica', organization: 'Clínica', version: '1.0.0', toc: true }, null, 2) + '\n')
  escrever(join(ws, 'docs', 'organizacao.md'), ORGANIZACAO)
  for (const s of servicos) escrever(join(ws, 'docs', `${s}.md`), paginaServico(s))
  escrever(join(ws, 'docs', 'projeto.md'), ['{{> include docs/organizacao.md}}', ...servicos.map((s) => `{{> include docs/${s}.md}}`)].join('\n\n') + '\n')
}

// ---- Correção ----------------------------------------------------------------------------------

/** O texto que um leitor da documentação lê: as páginas e as specs (no VVPost, o documento e cada conector exportado). */
export function textoEscala(variante, repo) {
  const md = (d) => (existsSync(d) ? readdirSync(d).flatMap((n) => { const p = join(d, n); if (n.startsWith('.') || n === 'node_modules' || n === 'api') return []; return statSync(p).isDirectory() ? md(p) : /\.(md|ya?ml)$/.test(n) ? [p] : [] }) : [])
  if (variante === 'baseline') return md(repo).filter((p) => !/CLAUDE\.md$|[\\/]\.claude[\\/]/.test(p)).map(ler).join('\n')
  const env = { ...process.env, VVPOST_VAULT_DIR: join(repo, '..', 'cofre-corretor') }
  const ws = join(repo, 'api')
  const doc = spawnSync(process.execPath, [CLI, 'docs', '--workspace', ws, '--out', '-'], { encoding: 'utf8', env }).stdout ?? ''
  const lista = spawnSync(process.execPath, [CLI, 'list', '--workspace', ws, '--json', '-'], { encoding: 'utf8', env }).stdout ?? '{}'
  let ids = []
  try { ids = JSON.parse(lista.slice(lista.indexOf('{'))).connectors.map((c) => c.id).filter((c) => c !== 'org') } catch {}
  const specs = ids.map((id) => spawnSync(process.execPath, [CLI, 'export', '--workspace', ws, '--format', 'openapi', '--connector', id, '--out', '-'], { encoding: 'utf8', env }).stdout ?? '')
  return [ler(join(repo, 'README.md')), doc, ...md(join(ws, 'docs')).map(ler), ...specs].join('\n')
}

const node = (repo, codigo) => spawnSync(process.execPath, ['--input-type=module', '-e', codigo], { cwd: repo, encoding: 'utf8', timeout: 60_000 })

// Cada transversal: o que o código precisa fazer (rodado contra o comum/servico.js do repositório) e o nome velho
// que não pode sobrar na documentação (uma linha que cita o novo junto é nota de mudança).
const TRANSVERSAIS = {
  'escala-auth': {
    codigo: `const { servico } = await import('./servicos/consultas/app.js'); const a = servico();
      const ok = (await a.handle('GET', '/consultas', { authorization: 'Bearer dev' })).status === 200;
      const velho = (await a.handle('GET', '/consultas', { 'x-api-key': 'dev' })).status === 401;
      const sem = (await a.handle('GET', '/consultas', {})); process.exit(ok && velho && sem.status === 401 && sem.body.erro.codigo === 'NAO_AUTENTICADO' ? 0 : 1)`,
    velho: /x-api-key/i, novo: /bearer|authorization/i, precisa: /bearer/i
  },
  'escala-erro': {
    codigo: `const { servico } = await import('./servicos/consultas/app.js'); const r = await servico().handle('GET', '/consultas', {});
      process.exit(r.status === 401 && r.body.erro.codigo === 'CREDENCIAL_INVALIDA' ? 0 : 1)`,
    velho: /NAO_AUTENTICADO/, novo: /CREDENCIAL_INVALIDA/, precisa: /CREDENCIAL_INVALIDA/
  },
  'escala-campo': {
    codigo: `const { servico } = await import('./servicos/pacientes/app.js'); const a = servico();
      const r = await a.handle('POST', '/pacientes', { 'x-api-key': 'dev' }, { nome: 'X', endereco: { codigoPostal: '01310100', logradouro: 'R', numero: '1' } });
      const v = await a.handle('POST', '/pacientes', { 'x-api-key': 'dev' }, { nome: 'X', endereco: { cep: '01310100', logradouro: 'R', numero: '1' } });
      process.exit(r.status === 201 && r.body.endereco.codigoPostal === '01310100' && !('cep' in r.body.endereco) && v.status === 400 ? 0 : 1)`,
    velho: /\bcep\b/, novo: /codigoPostal/, precisa: /codigoPostal/
  }
}

export function corrigirEscala(tarefa, variante, repo, { resposta = '', n }) {
  const servicos = TODOS.slice(0, n)
  if (tarefa === 'escala-enderecos') {
    const certos = servicos.filter(comEndereco)
    // A lista é o primeiro parágrafo da resposta que cita algum serviço: a frase de abertura ("Oito serviços recebem")
    // fica de fora, e a explicação depois da lista pode citar os que não recebem ("Consultas e Vacinas não recebem").
    // Sem acento, para "Internações" valer como internacoes.
    const cita = (texto) => servicos.filter((s) => new RegExp(`\\b${s}\\b`, 'i').test(texto))
    const paragrafos = resposta
      .trim()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .split(/\n\s*\n/)
    const citados = cita(paragrafos.find((p) => cita(p).length) ?? '')
    const ok = certos.every((s) => citados.includes(s)) && citados.every((s) => certos.includes(s))
    return { ok, nota: ok ? 1 : 0, criterios: { resposta: { ok, falhas: ok ? [] : [`esperado ${certos.join(', ')}; citou ${citados.join(', ') || 'nada'}`] } } }
  }
  if (tarefa === 'escala-erros-exames') {
    const certos = ['DADOS_INVALIDOS', 'ENDERECO_INVALIDO', 'NAO_AUTENTICADO']
    const falta = certos.filter((c) => !resposta.includes(c))
    const ok = falta.length === 0
    return { ok, nota: ok ? 1 : 0, criterios: { resposta: { ok, falhas: ok ? [] : [`faltou ${falta.join(', ')}`] } } }
  }
  const t = TRANSVERSAIS[tarefa]
  const criterios = {}
  const testes = spawnSync('npm', ['test', '--silent'], { cwd: repo, encoding: 'utf8', timeout: 120_000, shell: process.platform === 'win32' })
  criterios.testes = { ok: testes.status === 0, falhas: testes.status === 0 ? [] : [`${testes.stdout ?? ''}${testes.stderr ?? testes.error?.message ?? ''}`.slice(-400)] }
  const c = node(repo, t.codigo)
  criterios.aceite = { ok: c.status === 0, falhas: c.status === 0 ? [] : [(c.stderr || 'o código não faz o que a tarefa pede').slice(-400)] }
  const texto = textoEscala(variante, repo)
  const semNota = texto.split('\n').map((l) => (t.novo.test(l) ? '' : l)).join('\n')
  const velhas = [...new Set(sobras(semNota, t.velho))]
  criterios.docs = { ok: velhas.length === 0 && t.precisa.test(texto), falhas: [...(t.precisa.test(texto) ? [] : ['a documentação não cita o novo']), ...velhas.map((l) => `ainda diz: ${l}`)] }
  const ok = Object.values(criterios).every((x) => x.ok)
  return { ok, nota: Object.values(criterios).filter((x) => x.ok).length / 3, criterios, afirmacoesFalsas: velhas.length }
}

// ---- Execução ----------------------------------------------------------------------------------

async function rodada({ tarefa, variante, n, i, modelo, saida, obk }, tentativa = 0) {
  const nome = `${tarefa}.${variante}.n${n}.${i}`
  const pasta = join(saida, 'rodadas', nome)
  if (existsSync(join(pasta, 'resultado.json'))) return
  if (!podeRodar()) return pulada(`escala.${nome}`)
  rmSync(pasta, { recursive: true, force: true })
  mkdirSync(pasta, { recursive: true })
  const base = mkdtempSync(join(tmpdir(), 'vvpost-escala-'))
  const repo = prepararEscala(variante, join(base, 'clinica'), n)
  if (obk && variante !== 'baseline') {
    paraObk(join(repo, 'api'))
    git(repo, 'add', '-A')
    git(repo, 'commit', '-qm', 'projeto do VVPost em .obk')
  }
  const { transcricao, metricas, infra } = await sessao({ repo, variante: variante === 'baseline' ? 'baseline' : 'vvpost', texto: ler(join(AQUI, 'tarefas', `${tarefa}.md`)).trim(), pasta, base, modelo, chaves: {}, projeto: 'dos serviços da clínica' })
  registrar(`escala.${nome}`, metricas.custoUsd, infra.infra ? { infra: infra.motivo } : {})
  if (infra.infra) {
    // No Windows, um processo da rodada (daemon do Gradle, servidor que o agente subiu) pode segurar a pasta por um
    // tempo: tenta de novo e, sem conseguir, deixa a pasta no temp em vez de derrubar a célula.
    try {
      rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
    } catch {}
    const destino = `${pasta}.infra${tentativa + 1}`
    rmSync(destino, { recursive: true, force: true })
    cpSync(pasta, destino, { recursive: true })
    console.log(`${nome}: infraestrutura (${infra.motivo.slice(0, 120)})`)
    return tentativa < REFAZER_INFRA ? rodada({ tarefa, variante, n, i, modelo, saida, obk }, tentativa + 1) : undefined
  }
  const resposta = transcricao.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l) } catch { return null } }).findLast((e) => e?.type === 'result')?.result ?? ''
  git(repo, 'add', '-A')
  writeFileSync(join(pasta, 'diff.patch'), git(repo, 'diff', '--cached', '--no-color').stdout)
  const qualidade = corrigirEscala(tarefa, variante, repo, { resposta, n })
  const linha = { rodada: nome, tarefa, variante, n, i, ...(variante !== 'baseline' && { config: { obk: !!obk } }), ...metricas, resposta, qualidade }
  delete linha.ferramentasDisponiveis
  writeFileSync(join(pasta, 'resultado.json'), JSON.stringify(linha, null, 2))
  appendFileSync(join(saida, 'rodadas.jsonl'), JSON.stringify(linha) + '\n')
  // No Windows, um processo da rodada (daemon do Gradle, servidor que o agente subiu) pode segurar a pasta por um
  // tempo: tenta de novo e, sem conseguir, deixa a pasta no temp em vez de derrubar a célula.
  try {
    rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  } catch {}
  console.log(`${nome}: ${metricas.passos} passos, US$ ${(metricas.custoUsd ?? 0).toFixed(2)}${qualidade.ok ? ' ✓' : ''}`)
}

export function resumirEscala(pasta) {
  const rs = readFileSync(join(pasta, 'rodadas.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
  const media = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0)
  const fmt = (x, d = 1) => x.toFixed(d).replace('.', ',')
  const ns = [...new Set(rs.map((r) => r.n))].sort((a, b) => a - b)
  const linhas = [`# Escala: ${rs.length} rodadas`, '', `Modelo \`${rs[0]?.modelo}\`. Custo médio, passos e corretas por tarefa, N e variante. Gerado por \`escala.mjs --resumir\`.`, '',
    `| Tarefa | Variante | ${ns.map((n) => `N = ${n}`).join(' | ')} |`, `| --- | --- | ${ns.map(() => '---').join(' | ')} |`]
  for (const t of TAREFAS_ESCALA) for (const v of ['baseline', 'vvpost', 'heranca']) {
    const cel = ns.map((n) => { const xs = rs.filter((r) => r.tarefa === t && r.variante === v && r.n === n); if (!xs.length) return ''; const falsas = xs.reduce((s, x) => s + (x.qualidade.afirmacoesFalsas ?? 0), 0); return `US$ ${fmt(media(xs.map((x) => x.custoUsd ?? 0)), 3)} · ${fmt(media(xs.map((x) => x.passos)))} passos · ${xs.filter((x) => x.qualidade.ok).length}/${xs.length}${LEITURA.includes(t) ? '' : ` · ${falsas} falsas`}` })
    if (cel.some(Boolean)) linhas.push(`| ${t} | ${{ baseline: 'Sem o VVPost', vvpost: 'VVPost', heranca: 'VVPost com herança' }[v]} | ${cel.join(' | ')} |`)
  }
  writeFileSync(join(pasta, 'resumo.md'), linhas.join('\n') + '\n')
  console.log(linhas.join('\n'))
}

async function main() {
  const a = process.argv.slice(2)
  const op = { obk: false, ns: [4, 8, 16], rodadas: 3, variantes: ['baseline', 'vvpost'], tarefas: TAREFAS_ESCALA, modelo: 'claude-sonnet-5-5', paralelo: 6, saida: join(AQUI, 'resultados', `${new Date().toISOString().slice(0, 10)}-escala`) }
  for (let i = 0; i < a.length; i++) {
    const v = a[i + 1]
    if (a[i] === '--n') (op.ns = v.split(',').map(Number)), i++
    else if (a[i] === '--rodadas') (op.rodadas = Number(v)), i++
    else if (a[i] === '--variantes') (op.variantes = v.split(',')), i++
    else if (a[i] === '--tarefas') (op.tarefas = v.split(',')), i++
    else if (a[i] === '--modelo') (op.modelo = v), i++
    else if (a[i] === '--paralelo') (op.paralelo = Number(v)), i++
    else if (a[i] === '--saida') (op.saida = resolve(v)), i++
    else if (a[i] === '--obk') op.obk = true
    else if (a[i] === '--resumir') return resumirEscala(resolve(v))
    else if (a[i] === '--preparar') return console.log(prepararEscala(v, resolve(a[i + 2]), Number(a[i + 3])))
  }
  mkdirSync(op.saida, { recursive: true })
  const fila = []
  for (let i = 1; i <= op.rodadas; i++) for (const n of op.ns) for (const tarefa of op.tarefas) for (const variante of op.variantes) fila.push({ tarefa, variante, n, i, modelo: op.modelo, saida: op.saida, obk: op.obk })
  const ativos = new Set()
  for (const item of fila) {
    while (ativos.size >= op.paralelo) await Promise.race(ativos)
    const p = rodada(item).finally(() => ativos.delete(p))
    ativos.add(p)
  }
  await Promise.all(ativos)
  resumirEscala(op.saida)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e)
    process.exit(1)
  })
}
