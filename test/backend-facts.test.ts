import { describe, expect, it } from 'vitest'
import { compareFacts, factsInText } from '@vvpost/core/docs/backend-facts'

// Os fatos do backend que a documentação cita, lidos do texto do código: rotas, chamadas e dependências aqui; os outros
// tipos pelas fontes dos plugins (registerFactSource).
describe('fatos do backend', () => {
  it('rotas, chamadas e dependências; rename só no mesmo arquivo, tipo e método', () => {
    // Os caminhos em texto (`path`) saem também, de qualquer linguagem; o sync descarta os que uma rota ou chamada já cobre.
    const todos = factsInText('src/app.js', "app.get('/pedidos/:id', h)\napp.post('/pedidos', h)\nfetch(`${B}/rastreamentos/${c}`)")
    expect(todos.filter((f) => f.kind === 'path').map((f) => f.name)).toEqual(['/pedidos/{}', '/pedidos'])
    const semPath = (fs: typeof todos) => fs.filter((f) => f.kind !== 'path')
    const a = semPath(todos)
    expect(a.map((f) => `${f.kind} ${f.name}`)).toEqual(['route GET /pedidos/{}', 'route POST /pedidos', 'call GET /rastreamentos/{}'])
    const b = semPath(factsInText('src/app.js', "app.get('/pedidos/:id/detalhe', h)\napp.post('/pedidos', h)"))
    expect(compareFacts(a, b)).toEqual([
      { kind: 'route', change: 'renamed', name: 'GET /pedidos/{}/detalhe', from: 'GET /pedidos/{}', file: 'src/app.js', line: 1 },
      { kind: 'call', change: 'removed', name: 'GET /rastreamentos/{}', file: 'src/app.js', line: 3 }
    ])
    const deps = compareFacts(factsInText('package.json', '{"dependencies":{"a":"1","b":"2"}}'), factsInText('package.json', '{"dependencies":{"a":"1.1"}}'))
    expect(deps.map((c) => `${c.change} ${c.name}`)).toEqual(['removed b', 'changed a'])
  })

  it('mesmo id estável com outro nome é rename, sem depender do arquivo', () => {
    const before = [{ kind: 'table', id: 't1', name: 'pedidos', file: 'm1.sql', line: 1 }]
    const after = [{ kind: 'table', id: 't1', name: 'encomendas', file: 'm2.sql', line: 1 }]
    expect(compareFacts(before, after)).toEqual([{ kind: 'table', change: 'renamed', name: 'encomendas', from: 'pedidos', file: 'm2.sql', line: 1 }])
  })
})
