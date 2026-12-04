import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { searchUnits, searchWorkspace, workspaceUnits } from '@vvpost/core/search'
import { bm25Index, bm25Score, FIELD_B, type Terms } from '@vvpost/core/search/bm25'

// A busca acha o que a pergunta diz com outras palavras (português e inglês, sinônimos), as variáveis do ambiente e a
// seção longa que explica o assunto. Tudo local, sem modelo.
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})
function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-search-vocab-'))
  dirs.push(dir)
  for (const [p, t] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true })
    writeFileSync(join(dir, p), t)
  }
  return dir
}
const env = (id: string, variables: Record<string, unknown>) => JSON.stringify({ id, name: id, variables })

describe('sinônimos e tradução', () => {
  it('a pergunta em inglês acha a página em português, e a palavra da pergunta vale mais que o sinônimo', async () => {
    const dir = repo({
      'docs/mensageria.md': '# Mensageria\n\n## Fila de notificações\n\nAs notificações saem por uma fila no Postgres.\n',
      'docs/queue.md': '# Queue\n\n## Retry\n\nThe queue retries three times.\n'
    })
    const ws = await loadWorkspace(dir)
    const pt = await searchWorkspace(dir, ws, 'notification queue')
    expect(pt.hits[0]!.id).toBe('docs/mensageria.md#fila-de-notificações')
    // "fila" acha as duas; a que diz "fila" vem antes da que diz "queue".
    const ids = (await searchWorkspace(dir, ws, 'fila')).hits.map((h) => h.id)
    expect(ids.indexOf('docs/mensageria.md#fila-de-notificações')).toBeLessThan(ids.indexOf('docs/queue.md#queue'))
  })
})

describe('variáveis do ambiente', () => {
  it('viram fatos com a descrição e os ambientes, nunca o valor', async () => {
    const dir = repo({
      'environments/dev.env.json': env('dev', { SMS_TOKEN: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true, description: 'Token do serviço de SMS' }, BASE_URL: { type: 'string', value: 'http://localhost' } }),
      'environments/prod.env.json': env('prod', { SMS_TOKEN: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true } })
    })
    const ws = await loadWorkspace(dir)
    const r = await searchWorkspace(dir, ws, 'variável do token de SMS')
    expect(r.hits[0]).toMatchObject({ id: 'env:SMS_TOKEN', kind: 'fact' })
    expect(r.hits[0]!.snippet).toContain('dev, prod')
    const units = await workspaceUnits(dir, ws)
    const all = JSON.stringify(units)
    // O valor nunca entra, nem o de uma variável que não é segredo.
    expect(all).not.toContain('http://localhost')
    expect(all).not.toContain('__REQUIRED_SECRET__')
  })

  it('a que o código também lê é uma unidade só: a chave do código, com a descrição do ambiente', async () => {
    const root = repo({
      'src/config.js': 'export const sms = process.env.SMS_TOKEN\n',
      'api/environments/dev.env.json': env('dev', { SMS_TOKEN: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true, description: 'Token do serviço de SMS' } })
    })
    execFileSync('git', ['init', '-q'], { cwd: root })
    const dir = join(root, 'api')
    const units = await workspaceUnits(dir, await loadWorkspace(dir))
    expect(units.some((u) => u.id === 'env:SMS_TOKEN')).toBe(false)
    const fact = units.find((u) => u.id === 'config:SMS_TOKEN')!
    expect(fact.keys).toContain('env:SMS_TOKEN')
    expect(fact.text).toContain('dev')
    expect(fact.fields.body).toContain('SMS')
  })
})

describe('fatos do mesmo tipo', () => {
  it('no máximo dois entre os primeiros: a página que explica o assunto não some atrás de dez variáveis', async () => {
    const vars = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`SMTP_${i}`, { type: 'string', value: 'x', description: `Servidor de email ${i}` }]))
    const dir = repo({
      'environments/dev.env.json': env('dev', vars),
      'docs/email.md': '# Avisos\n\n## Envio\n\nComo a loja manda os avisos pelo servidor de email, com a porta e quem assina, e o que acontece quando o email volta.\n'
    })
    const r = await searchWorkspace(dir, await loadWorkspace(dir), 'servidor de email')
    const top = r.hits.slice(0, 3).map((h) => h.id)
    expect(top).toContain('docs/email.md#envio')
    expect(top.filter((id) => id.startsWith('env:')).length).toBeLessThanOrEqual(2)
    // Pedindo só fatos, o limite não vale.
    const facts = await searchWorkspace(dir, await loadWorkspace(dir), 'servidor de email', { kinds: ['fact'] })
    expect(facts.hits.length).toBeGreaterThan(2)
  })
})

describe('tamanho do texto', () => {
  it('a seção longa que repete o assunto passa o texto curto que só o cita: o corpo pesa menos pelo tamanho que o título', () => {
    const doc = (title: [number, number], body: [number, number]): Terms => ({
      tf: { title: new Map(title[1] ? [['estorno', title[1]]] : []), ids: new Map(), body: new Map(body[1] ? [['estorno', body[1]]] : []) },
      len: { title: title[0], ids: 0, body: body[0] }
    })
    // A seção: 150 palavras, o assunto 8 vezes. O endpoint: 6 palavras, o assunto 1 vez. Os dois com ele no título.
    const section = doc([4, 1], [150, 8])
    const endpoint = doc([2, 1], [6, 1])
    const idx = bm25Index([section, endpoint, ...Array.from({ length: 30 }, () => doc([4, 0], [80, 0]))])
    expect(FIELD_B.body).toBeLessThan(FIELD_B.title)
    expect(bm25Score(idx, section, ['estorno'])).toBeGreaterThan(bm25Score(idx, endpoint, ['estorno']))
  })
})

describe('busca por sentido (a semelhança vem de fora do core)', () => {
  it('a unidade que só o vetor acha entra; o nome exato continua primeiro; sem semelhança, só o BM25', async () => {
    const dir = repo({
      'docs/limpeza.md': '# Limpeza\n\n## Reservas vencidas\n\nUm job apaga as reservas que passaram do prazo.\n',
      'docs/outra.md': '# Outra\n\n## Pedido\n\nO pedido tem itens.\n'
    })
    const ws = await loadWorkspace(dir)
    const units = await workspaceUnits(dir, ws)
    // "ExpiredBookingSweeper" não tem palavra em comum com a seção; o vetor diz que é ela.
    const similarity = new Map(units.map((u) => [u.id, u.id === 'docs/limpeza.md#reservas-vencidas' ? 0.8 : 0.1]))
    expect(searchUnits(units, 'ExpiredBookingSweeper').hits).toEqual([])
    expect(searchUnits(units, 'ExpiredBookingSweeper', { similarity }).hits[0]!.id).toBe('docs/limpeza.md#reservas-vencidas')
    // Abaixo do piso, o vetor sozinho não traz ninguém.
    expect(searchUnits(units, 'ExpiredBookingSweeper', { similarity: new Map(units.map((u) => [u.id, 0.1])) }).hits).toEqual([])
    expect(searchUnits(units, 'pedido', { similarity }).hits[0]!.id).toBe('docs/outra.md#pedido')
  })

  it('desligada sem a instalação', async () => {
    const { semanticEnabled } = await import('../src/main/search/semantic')
    expect(semanticEnabled({ VVPOST_SEMANTIC_DIR: join(tmpdir(), 'vvpost-sem-nada') })).toBe(false)
  })
})
