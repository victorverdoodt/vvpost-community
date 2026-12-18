import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { BLOQUEIO_MS, CHAVE, CHAVE_EXPIRA_MS, MAX_AGENTES, RelayAgentes, TENTATIVAS } from '../src/main/relay/agentes'

/** As chaves de agente do relay: só o hash no disco, expiração, revogação e o bloqueio contra adivinhar. */

const dirs: string[] = []
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'vvpost-relay-agentes-'))
  dirs.push(d)
  return d
}
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})

function clock() {
  let now = Date.parse('2026-12-18T10:00:00Z')
  return { now: () => now, advance: (ms: number) => (now += ms) }
}

describe('chaves de agente do relay', () => {
  it('cria uma chave vvk_ que só volta na criação; o disco guarda o hash, com permissão só da pessoa', () => {
    const file = join(tmp(), 'relay', 'agentes.json')
    const c = clock()
    const a = new RelayAgentes(file, { now: c.now })
    const { chave, agente } = a.criar('dots\nMCP')
    expect(chave).toMatch(CHAVE)
    expect(agente.nome).toBe('dots MCP')
    const disk = readFileSync(file, 'utf8')
    expect(disk).not.toContain(chave)
    expect(disk).not.toContain(chave.slice(4))
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600)
    expect(a.listar()).toEqual([{ id: agente.id, nome: 'dots MCP', criadoEm: agente.criadoEm, ultimoUso: agente.ultimoUso }])
    // Outra instância (o VVPost reaberto) lê o mesmo arquivo e confere a mesma chave.
    const b = new RelayAgentes(file, { now: c.now })
    expect(b.verificar(chave)).toMatchObject({ ok: true, agente: { id: agente.id } })
    expect(b.verificar(`${chave}x`)).toEqual({ ok: false })
  })

  it('o uso renova; 30 dias sem uso, a chave expira', () => {
    const c = clock()
    const a = new RelayAgentes(null, { now: c.now })
    const { chave } = a.criar('dots')
    c.advance(CHAVE_EXPIRA_MS - 1000)
    expect(a.verificar(chave).ok).toBe(true)
    c.advance(CHAVE_EXPIRA_MS - 1000)
    expect(a.verificar(chave).ok).toBe(true)
    c.advance(CHAVE_EXPIRA_MS + 1)
    expect(a.verificar(chave).ok).toBe(false)
    expect(a.listar()).toEqual([])
  })

  it('revogar tira uma; revogar todas (trocar endereço) tira o resto', () => {
    const a = new RelayAgentes(null)
    const one = a.criar('dots')
    const two = a.criar('chatgpt')
    expect(a.revogar(one.agente.id)).toBe(true)
    expect(a.revogar(one.agente.id)).toBe(false)
    expect(a.verificar(one.chave).ok).toBe(false)
    expect(a.verificar(two.chave).ok).toBe(true)
    expect(a.revogarTodas()).toBe(1)
    expect(a.verificar(two.chave).ok).toBe(false)
  })

  it('5 chaves erradas em 10 minutos bloqueiam por 15 minutos, até a certa', () => {
    const c = clock()
    const a = new RelayAgentes(null, { now: c.now })
    const { chave } = a.criar('dots')
    for (let i = 1; i < TENTATIVAS; i++) expect(a.verificar(`vvk_${'x'.repeat(43)}`)).toEqual({ ok: false })
    expect(a.verificar('errada')).toEqual({ ok: false, bloqueadoS: BLOQUEIO_MS / 1000 })
    expect(a.verificar(chave)).toMatchObject({ ok: false, bloqueadoS: expect.any(Number) })
    c.advance(BLOQUEIO_MS)
    expect(a.verificar(chave).ok).toBe(true)
  })

  it('erros espaçados não bloqueiam; passando do limite de chaves, sai a usada há mais tempo', () => {
    const c = clock()
    const a = new RelayAgentes(null, { now: c.now })
    for (let i = 0; i < TENTATIVAS * 2; i++) {
      expect(a.verificar('errada').ok).toBe(false)
      c.advance(3 * 60_000)
    }
    expect(a.bloqueadoS()).toBe(0)
    const first = a.criar('primeiro')
    for (let i = 0; i < MAX_AGENTES; i++) {
      c.advance(1000)
      a.criar(`agente ${i}`)
    }
    expect(a.listar()).toHaveLength(MAX_AGENTES)
    expect(a.verificar(first.chave).ok).toBe(false)
  })
})
