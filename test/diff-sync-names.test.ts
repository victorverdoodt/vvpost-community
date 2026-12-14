import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { diffSync } from '@vvpost/core/docs/diff-sync'
import { shape } from '@vvpost/core/docs/cited-names'
import { pathOf } from '@vvpost/extractors/paths'

// Sem padrão por linguagem: os nomes que as páginas e o catálogo citam, conferidos contra o diff (cited-names.ts), e os
// caminhos de URL escritos como texto num roteador caseiro (facts/paths.ts). Cada caso numa linguagem diferente.
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const git = (cwd: string, ...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd, encoding: 'utf8' })

function write(dir: string, files: Record<string, string>) {
  for (const [p, t] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true })
    writeFileSync(join(dir, p), t)
  }
}

function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-nomes-'))
  dirs.push(dir)
  write(dir, {
    'api/connectors/loja.connector.vvpost.json': JSON.stringify({
      id: 'loja',
      name: 'Loja',
      version: '1.0.0',
      config: { baseUrl: 'http://localhost:3000', headers: { 'X-Api-Key': '{{CHAVE}}' } },
      endpoints: [
        { id: 'pedido', name: 'Pedido', method: 'GET', path: '/pedidos/{id}', examples: [{ id: 'ok', name: 'ok', status: 200, body: { id: 'p1', cep: '01310100', total: 10 } }] },
        { id: 'produtos', name: 'Produtos', method: 'GET', path: '/produtos' }
      ]
    }),
    'api/docs/permissoes.md': '# Papéis\n\n| Papel | Pode |\n| --- | --- |\n| `cliente` | ver pedidos |\n| `atendente` | cancelar |\n\nO erro `400 CEP_INVALIDO` volta com o cep fora do padrão.\n',
    ...files
  })
  git(dir, 'init', '-q')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-qm', 'inicio')
  return dir
}

const pendentes = async (dir: string) => (await diffSync(join(dir, 'api'), { apply: false })).pending.map((p) => `${p.kind} ${p.change} ${p.from ? `${p.from} → ` : ''}${p.name}`)

describe('nomes citados, em qualquer linguagem', () => {
  it('Python: o campo citado no catálogo renomeado no dicionário da resposta', async () => {
    const dir = repo({ 'loja/pedidos.py': 'def pedido(cep_destino):\n    cep = cep_destino\n    return {\n        "id": "p1",\n        "cep": cep,\n        "total": 10,\n    }\n' })
    write(dir, { 'loja/pedidos.py': 'def pedido(cep_destino):\n    cep = cep_destino\n    return {\n        "id": "p1",\n        "cepEntrega": cep,\n        "total": 10,\n    }\n' })
    expect(await pendentes(dir)).toContain('name renamed cep → cepEntrega')
  })

  it('C#: o papel novo ao lado dos que a tabela da página descreve', async () => {
    const antes = 'public static class Papeis\n{\n    public static readonly Dictionary<string, string[]> Todos = new()\n    {\n        ["cliente"] = ["pedido:ver"],\n        ["atendente"] = ["pedido:cancelar"],\n    };\n}\n'
    const dir = repo({ 'src/Papeis.cs': antes })
    write(dir, { 'src/Papeis.cs': antes.replace('        ["atendente"]', '        ["estoquista"] = ["produto:editar"],\n        ["atendente"]') })
    expect(await pendentes(dir)).toContain('name added estoquista')
  })

  it('Go: o header citado pelo catálogo que saiu do código, e o código de erro trocado', async () => {
    const dir = repo({
      'frete/cliente.go': 'package frete\n\nfunc cabecalho(req *http.Request, chave string) {\n\treq.Header.Set("x-api-key", chave)\n}\n',
      'pedidos/erros.go': 'package pedidos\n\nvar ErrCep = NovoErro(400, "CEP_INVALIDO")\n'
    })
    write(dir, {
      'frete/cliente.go': 'package frete\n\nfunc cabecalho(req *http.Request, chave string) {\n\treq.Header.Set("authorization", "Bearer "+chave)\n}\n',
      'pedidos/erros.go': 'package pedidos\n\nvar ErrCep = NovoErro(400, "CEP_FORA_DO_PADRAO")\n'
    })
    const p = await pendentes(dir)
    expect(p).toContain('name removed X-Api-Key')
    expect(p).toContain('name renamed CEP_INVALIDO → CEP_FORA_DO_PADRAO')
  })

  it('regressão: palavra-chave do JSON Schema do catálogo (type, format) não é nome citado', async () => {
    // Benchmark spec-driven (04/12): o `"test"` novo do package.json, ao lado do `"type": "module"`, saía como
    // "novo ao lado de type, que a documentação cita", porque o `type` de cada propriedade do bodySchema contava como
    // campo da API. O nome da propriedade segue citado.
    const cadastro = {
      id: 'cadastro',
      name: 'Cadastro',
      version: '1.0.0',
      config: { baseUrl: 'http://localhost:3000' },
      endpoints: [
        {
          id: 'criar',
          name: 'Criar',
          method: 'POST',
          path: '/clientes',
          bodySchema: { type: 'object', required: ['nome'], properties: { nome: { type: 'string', format: 'email' }, nascimento: { type: 'string', format: 'date' } } }
        }
      ]
    }
    const pacote = '{\n  "name": "agenda",\n  "type": "module",\n  "main": "src/server.js"\n}\n'
    const dir = repo({ 'api/connectors/cadastro.connector.vvpost.json': JSON.stringify(cadastro, null, 2), 'package.json': pacote, 'src/clientes.js': 'export const campos = {\n  nome: "texto",\n  idade: "numero",\n}\n' })
    write(dir, {
      'package.json': pacote.replace('  "type": "module",\n', '  "type": "module",\n  "test": "node --test",\n'),
      'src/clientes.js': 'export const campos = {\n  nome: "texto",\n  apelido: "texto",\n  idade: "numero",\n}\n'
    })
    const p = await pendentes(dir)
    expect(p.filter((x) => x.includes('test') || x.includes('format'))).toEqual([])
    expect(p).toContain('name added apelido')
  })

  it('mudança neutra não acusa: variável local, comentário e mensagem', async () => {
    const antes = 'export function criar(entrada) {\n  const cep = entrada.cep\n  if (!cep) throw erro(400, "CEP_INVALIDO", "CEP deve ter 8 dígitos")\n  return { id: "p1", cep, total: 10 }\n}\n'
    const dir = repo({ 'src/pedidos.js': antes })
    write(dir, { 'src/pedidos.js': antes.replace('const cep = entrada.cep', '// o cep e o CEP_INVALIDO seguem iguais\n  const destino = entrada.cep').replace('if (!cep)', 'if (!destino)').replace('return { id: "p1", cep,', 'return { id: "p1", cep: destino,').replace('CEP deve ter 8 dígitos', 'Informe o CEP com 8 dígitos') })
    expect(await pendentes(dir)).toEqual([])
  })
})

describe('caminhos num roteador caseiro', () => {
  it('Python: a rota nova na lista de regex, a que saiu e a rota de tela que não é endpoint', async () => {
    const rotas = 'ROTAS = [\n    ("GET", re.compile(r"^/produtos$"), produtos),\n    ("GET", re.compile(r"^/pedidos/([\\w-]+)$"), pedido),\n]\n'
    const dir = repo({ 'loja/app.py': rotas })
    write(dir, { 'loja/app.py': rotas.replace('    ("GET", re.compile(r"^/produtos$"), produtos),\n', '    ("GET", re.compile(r"^/pedidos/([\\w-]+)/historico$"), historico),\n').replace(']\n', ']\nTELAS = ["/fit"]\n') })
    const p = await pendentes(dir)
    expect(p).toContain('path added /pedidos/{}/historico')
    expect(p).toContain('path removed /produtos')
    expect(p.some((x) => x.includes('/fit'))).toBe(false)
  })

  it('o texto vira caminho normalizado só quando é caminho de API', () => {
    expect(pathOf('^/pedidos/([\\w-]+)/cancelamento$')).toBe('/pedidos/{}/cancelamento')
    expect(pathOf('/pedidos/{id}')).toBe('/pedidos/{}')
    expect(pathOf('/static/app.js')).toBeNull()
    expect(pathOf('/')).toBeNull()
    expect(shape("  'pedido:ver': pode,")).toBe(shape("  'produto:editar': pode"))
  })
})
