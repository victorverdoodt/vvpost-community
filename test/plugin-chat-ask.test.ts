import { describe, expect, it } from 'vitest'
import { askTarget, firstWaiting } from '../src/renderer/src/app/shell/plugin-chat-view'

describe('balão: o "esperam você" leva à mensagem que pede a ação', () => {
  it('a conversa cai na última pergunta aberta; sem pergunta, na última mensagem que não é da pessoa', () => {
    expect(
      askTarget([
        { id: 'a', open: true },
        { id: 'b' },
        { id: 'c', open: true },
        { id: 'd', me: true }
      ])
    ).toBe('c')
    expect(askTarget([{ id: 'a' }, { id: 'b' }, { id: 'c', me: true }])).toBe('b')
    expect(askTarget([{ id: 'a', me: true }])).toBeNull()
    expect(askTarget([])).toBeNull()
  })

  it('o balão abre a primeira conversa que espera, na ordem dos chats (a central primeiro)', () => {
    const central = { pluginId: 'vvpost', pageId: 'central' }
    const vvbuilder = { pluginId: 'vvpost-vvbuilder', pageId: 'jobs' }
    const threads: Record<string, { id: string; waiting?: boolean }[]> = {
      central: [{ id: 'c1' }],
      jobs: [{ id: 'job:1' }, { id: 'job:2', waiting: true }]
    }
    expect(firstWaiting([central, vvbuilder], (c) => threads[c.pageId])).toEqual({ chat: vvbuilder, threadId: 'job:2' })
    threads.central!.push({ id: 'c2', waiting: true })
    expect(firstWaiting([central, vvbuilder], (c) => threads[c.pageId])).toEqual({ chat: central, threadId: 'c2' })
    expect(firstWaiting([central], () => undefined)).toBeNull()
  })
})
