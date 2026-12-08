import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { canonical, emitObDocument, parseObDocument, type ObDocument } from '@vvpost/open-backend/document'
import { ObSyntaxError } from '@vvpost/open-backend/notation'

const rt = (value: Record<string, unknown>, kind = 'flow') => {
  const text = emitObDocument({ name: 'teste', roots: [{ kind, value }] })
  const back = parseObDocument(text)
  return { text, back: back.roots[0]!.value, doc: back }
}

describe('Open Backend v1: documento genérico sem perda', () => {
  it('fluxo de vários nós: id e nome na cabeça, um filho por nó e aresta, script em bloco e schema nos tipos curtos', () => {
    const fluxo = {
      id: 'pedido-completo',
      name: 'Do pedido ao envio',
      extends: 'loja-api',
      nodes: [
        { id: 'criar', name: 'Criar pedido', type: 'request', position: { x: 120, y: 80 }, request: { method: 'POST', url: '/pedidos', bodySchema: { $ref: 'schema:NovoPedido' } } },
        { id: 'soma', type: 'python', code: 'total = 0\nfor i in itens:\n    total += i["preco"]\n\nresult = total' },
        { id: 'pos', type: 'request', request: { method: 'GET', url: '/x', scripts: { post: 'vvpost.test("ok", () => {})\n' } } }
      ],
      edges: [
        { id: 'e1', source: 'criar', target: 'soma' },
        { id: 'e2', source: 'soma', target: 'pos', condition: 'true' }
      ]
    }
    const { text, back } = rt(fluxo)
    expect(back).toEqual(fluxo)
    expect(text).toContain('flow pedido-completo "Do pedido ao envio" extends=loja-api')
    expect(text).toContain('  node criar "Criar pedido" type=request position={"x":120,"y":80}')
    expect(text).toContain('      bodySchema: NovoPedido')
    expect(text).toContain('    code |\n      total = 0\n      for i in itens:\n          total += i["preco"]\n\n      result = total')
    expect(text).toContain('post |+')
    expect(text).toContain('  edge e2 source=soma target=pos condition="true"')
  })

  it('mapa de objetos (variáveis por nome) vira um filho por chave; texto que parece número, JSON ou palavra reservada volta igual', () => {
    const env = {
      id: 'homolog',
      name: 'Homologação',
      protected: false,
      variables: { URL: { type: 'string', value: 'http://x' }, TOKEN: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true } },
      estranhos: { a: '123', b: 'true', c: 'null', d: '{"x":1}', e: '|', f: '@arquivo', g: '#hash', h: 'com espaço', i: 'a=b', j: '', k: null, l: 0, m: [1, 'dois', { tres: 3 }] }
    }
    const { text, back } = rt(env, 'env')
    expect(back).toEqual(env)
    expect(text).toContain('  variables\n    URL type=string value=http://x\n    TOKEN type=string value=__REQUIRED_SECRET__ isSecret=true')
  })

  it('casos de borda: id que não cabe na cabeça, nome com quebra, campo com nome de item, texto com \\r ou espaço no fim', () => {
    const v = {
      id: 'com espaço',
      name: 'duas\nlinhas',
      node: { a: 1 },
      examples: [{ id: '|', status: 200 }, { name: 'só nome' }, {}],
      crlf: 'a\r\nb',
      espaco: 'a \nb',
      fim: 'a\nb\n\n',
      vazio: {},
      lista: [],
      bodySchema: { type: 'object', properties: { a: { type: 'string', pattern: '^\\d+$' } }, required: ['a'] }
    }
    expect(rt(v).back).toEqual(v)
  })

  it('erros apontam a linha', () => {
    expect(() => parseObDocument('flow x\n')).toThrow(ObSyntaxError)
    expect(() => parseObDocument('openbackend 1 x\nflow a\n   node b\n')).toThrow(/linha 3/)
    expect(() => parseObDocument('openbackend 1 x\nflow a "A"\n')).not.toThrow()
    expect(() => parseObDocument('openbackend 1 x\nflow a solto\n')).toThrow(/linha 2/)
  })

  it('vários objetos de topo no mesmo arquivo', () => {
    const doc: ObDocument = { name: 'loja', roots: [{ kind: 'connector', value: { id: 'a', x: 1 } }, { kind: 'env', value: { id: 'b' } }] }
    expect(parseObDocument(emitObDocument(doc))).toEqual(doc)
  })

  it('todo JSON de projeto do repositório (bench, exemplos e testes) faz a ida e volta sem perda e fica menor', () => {
    const files: string[] = []
    const walk = (d: string) => {
      for (const e of readdirSync(d)) {
        if (e === 'node_modules' || e === 'resultados') continue
        const p = join(d, e)
        if (statSync(p).isDirectory()) walk(p)
        else if (/(\.flow\.vvpost|\.env|\.schema)\.json$|^vvpost\.[\w-]+\.json$/.test(e)) files.push(p)
      }
    }
    for (const d of ['bench/agentes', 'examples', 'test']) walk(join(__dirname, '..', d))
    let json = 0
    let ob = 0
    const bad: string[] = []
    for (const f of files) {
      let v: unknown
      try {
        v = JSON.parse(readFileSync(f, 'utf8'))
      } catch {
        continue
      }
      if (typeof v !== 'object' || v === null || Array.isArray(v)) continue
      const text = emitObDocument({ name: 'x', roots: [{ kind: 'doc', value: v as Record<string, unknown> }] })
      const back = parseObDocument(text).roots[0]!.value
      if (JSON.stringify(canonical(back)) !== JSON.stringify(canonical(v))) bad.push(f)
      json += JSON.stringify(v, null, 2).length
      ob += text.length
    }
    // Os exemplos já estão em .obk (etapa 4): sobram o bench e as fixtures dos testes.
    expect(files.length).toBeGreaterThan(30)
    expect(bad).toEqual([])
    expect(ob / json).toBeLessThan(0.8)
  })
})
