import { describe, expect, it } from 'vitest'
import { RELAY_PAIRING_THREAD, withRelayPairing, type ChatThreadsResult } from '../src/main/relay-chat'

// O caso do Victor: workspace sem Git, o plugin devolve o passo "Workspace num repositório Git · falta" e o balão mostra
// os passos no lugar da lista. O pedido de acesso do chat precisa aparecer assim mesmo, senão não há onde aprovar.
const SEM_GIT: ChatThreadsResult = {
  threads: [],
  setup: [
    { id: 'conector', label: 'Conector vvbuilder', done: true },
    { id: 'repositorio', label: 'Workspace num repositório Git', done: false, detail: 'git init' }
  ]
}

describe('o pedido de acesso do relay no chat do VVBuilder', () => {
  it('com um pedido esperando, os passos pendentes saem e o pedido vem primeiro, para o Aprovar aparecer', () => {
    const out = withRelayPairing(SEM_GIT, { code: 'K7Q2', expiresInS: 240 })
    expect(out.setup).toBeUndefined()
    expect(out.threads[0]).toMatchObject({ id: RELAY_PAIRING_THREAD, badge: 'K7Q2', waiting: true })
  })

  it('o conector que falta também não esconde o pedido', () => {
    const out = withRelayPairing({ threads: [], setup: [{ id: 'conector', label: 'Conector vvbuilder', done: false }] }, { code: 'AB12', expiresInS: 60 })
    expect(out.setup).toBeUndefined()
    expect(out.threads.map((x) => x.id)).toEqual([RELAY_PAIRING_THREAD])
  })

  it('mantém as conversas do plugin e o criar, sem repetir o pedido', () => {
    const base: ChatThreadsResult = { threads: [{ id: 'p1', title: 'Projeto' }, { id: RELAY_PAIRING_THREAD, title: 'velho' }], create: { label: 'Novo' } as ChatThreadsResult['create'] }
    const out = withRelayPairing(base, { code: 'ZZ99', expiresInS: 120 })
    expect(out.threads.map((x) => x.id)).toEqual([RELAY_PAIRING_THREAD, 'p1'])
    expect(out.create).toEqual(base.create)
  })

  it('sem pedido, a leitura fica como o plugin devolveu (os passos voltam depois de responder)', () => {
    expect(withRelayPairing(SEM_GIT, null)).toBe(SEM_GIT)
  })
})
