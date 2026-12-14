import { describe, expect, it } from 'vitest'
import { editArchitecture, parseArchitecture } from '../packages/core/src/docs/mermaid-architecture'

const BASE = [
  'architecture-beta',
  '  group api(cloud)[API]',
  '  service db(database)[Banco de dados] in api',
  '  service server(server)[Servidor] in api',
  '  service gw(internet)[Gateway]',
  '  junction centro',
  '  %% comentário',
  '  db:L -- R:server',
  '  gw:R --> L:server{group}',
  '  align row db server'
].join('\n')

const lines = (code: string) => code.split('\n')
const edit = (code: string, e: Parameters<typeof editArchitecture>[1]) => editArchitecture(code, e)

describe('architecture-beta como modelo do editor visual', () => {
  it('lê serviços, junções, grupos e ligações com lado, seta, {group} e texto', () => {
    const m = parseArchitecture(BASE)!
    expect(m.nodes.map((n) => [n.id, n.label, n.kind, n.icon ?? null, n.group ?? null])).toEqual([
      ['db', 'Banco de dados', 'service', 'database', 'api'],
      ['server', 'Servidor', 'service', 'server', 'api'],
      ['gw', 'Gateway', 'service', 'internet', null],
      ['centro', 'centro', 'junction', null, null]
    ])
    expect(m.groups).toEqual([{ id: 'api', label: 'API', icon: 'cloud' }])
    expect(m.edges).toEqual([
      { index: 0, from: 'db', to: 'server', fromSide: 'L', toSide: 'R', fromGroup: false, toGroup: false, tail: false, head: false },
      { index: 1, from: 'gw', to: 'server', fromSide: 'R', toSide: 'L', fromGroup: false, toGroup: true, tail: false, head: true }
    ])
    expect(m.opaque).toEqual([])
    const extra = parseArchitecture('architecture-beta\n  service s3(logos:aws-s3)["Bucket [x]"]\n  group g[Sem ícone] in api2\n  a:T <-["HTTP"]-> B:b\n  isso não é nada')!
    expect(extra.nodes[0]).toEqual({ id: 's3', label: 'Bucket [x]', kind: 'service', icon: 'logos:aws-s3' })
    expect(extra.groups[0]).toEqual({ id: 'g', label: 'Sem ícone', parent: 'api2' })
    expect(extra.edges[0]).toMatchObject({ tail: true, head: true, label: 'HTTP', fromSide: 'T', toSide: 'B' })
    expect(extra.opaque).toEqual([5])
    expect(parseArchitecture('flowchart LR\n a-->b')).toBeNull()
  })

  it('serviço e junção novos entram depois da última declaração, no grupo pedido', () => {
    const r = edit(BASE, { type: 'add-service', label: 'Fila de pedidos', icon: 'disk', group: 'api' })
    expect(r.id).toBe('filaDePedidos')
    expect(lines(r.code)[6]).toBe('  service filaDePedidos(disk)[Fila de pedidos] in api')
    const j = edit(BASE, { type: 'add-junction' })
    expect(j.id).toBe('juncao')
    expect(lines(j.code)[6]).toBe('  junction juncao')
  })

  it('título e ícone reescrevem só a declaração, mantendo o grupo', () => {
    expect(lines(edit(BASE, { type: 'rename', id: 'db', label: 'Postgres [principal]' }).code)[2]).toBe('  service db(database)[Postgres principal] in api')
    expect(lines(edit(BASE, { type: 'set-icon', id: 'db', icon: 'disk' }).code)[2]).toBe('  service db(disk)[Banco de dados] in api')
    expect(lines(edit(BASE, { type: 'rename', id: 'api', label: 'Back-end' }).code)[1]).toBe('  group api(cloud)[Back-end]')
    expect(edit(BASE, { type: 'rename', id: 'centro', label: 'x' }).code).toBe(BASE)
  })

  it('excluir leva as ligações e o lugar no align (a linha some com menos de dois)', () => {
    const r = edit(BASE, { type: 'remove-node', id: 'db' }).code
    expect(r).not.toMatch(/\bdb\b/)
    expect(r).toContain('  %% comentário')
    expect(edit(`${BASE.replace('align row db server', 'align row db server gw')}`, { type: 'remove-node', id: 'db' }).code).toContain('  align row server gw')
  })

  it('ligação nova com lados (o de lá é o oposto), num grupo vira {group}, e as setas e o texto mudam a linha', () => {
    expect(lines(edit(BASE, { type: 'add-edge', from: 'gw', to: 'centro', fromSide: 'B' }).code).at(-1)).toBe('  gw:B -- T:centro')
    expect(lines(edit(BASE, { type: 'add-edge', from: 'gw', to: 'api', fromSide: 'L', toSide: 'R' }).code).at(-1)).toBe('  gw:L -- R:db{group}')
    expect(edit(BASE, { type: 'add-edge', from: 'gw', to: 'gw' }).code).toBe(BASE)
    expect(lines(edit(BASE, { type: 'edge-label', index: 0, label: 'SQL' }).code)[7]).toBe('  db:L -[SQL]- R:server')
    expect(lines(edit(BASE, { type: 'edge-arrows', index: 0, tail: true, head: true }).code)[7]).toBe('  db:L <--> R:server')
    expect(lines(edit(BASE, { type: 'edge-arrows', index: 1, tail: false, head: false }).code)[8]).toBe('  gw:R -- L:server{group}')
    // Religar mantém o {group} da ponta que ficou e troca os lados dados.
    expect(lines(edit(BASE, { type: 'reconnect-edge', index: 1, from: 'gw', to: 'server', fromSide: 'B', toSide: 'T' }).code)[8]).toBe('  gw:B --> T:server{group}')
    expect(parseArchitecture(edit(BASE, { type: 'remove-edge', index: 0 }).code)!.edges).toHaveLength(1)
  })

  it('grupos: novo com serviços, mover (com a ordem que o Mermaid pede), sem ciclo, e desfazer', () => {
    const g = edit(BASE, { type: 'add-group', label: 'Borda', nodes: ['gw'] })
    expect(g.id).toBe('borda')
    expect(lines(g.code).slice(1, 3)).toEqual(['  group borda(cloud)[Borda]', '  group api(cloud)[API]'])
    expect(parseArchitecture(g.code)!.nodes.find((n) => n.id === 'gw')!.group).toBe('borda')
    // O grupo declarado depois do serviço: a linha do serviço desce para depois dele.
    const late = 'architecture-beta\n  service a(server)[A]\n  group g(cloud)[G]\n  a:R -- L:a2\n  service a2(server)[A2]'
    const moved = edit(late, { type: 'move-to-group', id: 'a', group: 'g' }).code
    expect(lines(moved)).toEqual(['architecture-beta', '  group g(cloud)[G]', '  service a(server)[A] in g', '  service a2(server)[A2]', '  a:R -- L:a2'])
    // Grupo dentro de grupo, e nunca dentro dele mesmo.
    const nested = edit(g.code, { type: 'move-to-group', id: 'borda', group: 'api' }).code
    expect(parseArchitecture(nested)!.groups.find((x) => x.id === 'borda')!.parent).toBe('api')
    expect(edit(nested, { type: 'move-to-group', id: 'api', group: 'borda' }).code).toBe(nested)
    // Desfazer: o que estava nele vai para o grupo de fora; o {group} que não vale mais sai.
    const undone = edit(BASE, { type: 'remove-group', id: 'api' }).code
    expect(lines(undone).slice(1, 3)).toEqual(['  service db(database)[Banco de dados]', '  service server(server)[Servidor]'])
    expect(undone).toContain('  gw:R --> L:server\n')
    expect(parseArchitecture(undone)!.groups).toEqual([])
    // Mover para o mesmo grupo do outro lado tira o {group} da ligação (o Mermaid recusaria).
    expect(edit(BASE, { type: 'move-to-group', id: 'gw', group: 'api' }).code).toContain('  gw:R --> L:server\n')
  })
})
