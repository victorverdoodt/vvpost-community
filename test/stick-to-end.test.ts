import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { END_SLACK, followEnd, readAtEnd, scrollToEnd, sectionFit, type Observers } from '../src/renderer/src/lib/stick-to-end'

// O caso do Victor (0.5.46-beta): toda vez que ele voltava ao chat dos agentes no balão, a conversa começava em cima,
// longe das mensagens novas, e ele tinha de rolar tudo. O balão esconde a seção com display: none (o log do agente, outro
// chat), o navegador zera a rolagem dela, e nada a levava de volta ao fim.

/** Uma lista com altura de conteúdo e de janela; esconder zera a rolagem e a altura, como o display: none. */
function fakeList(content: number, view: number) {
  const children: object[] = []
  const el = {
    scrollTop: 0,
    content,
    view,
    get scrollHeight() {
      return Math.max(this.content, this.view)
    },
    get clientHeight() {
      return this.view
    },
    get children() {
      return children
    }
  }
  return { el, children }
}

/** Observadores falsos: o teste dispara o resize e a chegada de filhos na mão. */
function fakeObservers() {
  const resize: { cb: () => void; watched: Set<unknown>; off: boolean }[] = []
  const mutation: { cb: () => void; off: boolean }[] = []
  const o: Observers = {
    ResizeObserver: class {
      r: (typeof resize)[number]
      constructor(cb: () => void) {
        this.r = { cb, watched: new Set(), off: false }
        resize.push(this.r)
      }
      observe(t: unknown) {
        this.r.watched.add(t)
      }
      disconnect() {
        this.r.off = true
      }
    } as unknown as Observers['ResizeObserver'],
    MutationObserver: class {
      m: (typeof mutation)[number]
      constructor(cb: () => void) {
        this.m = { cb, off: false }
        mutation.push(this.m)
      }
      observe() {}
      disconnect() {
        this.m.off = true
      }
    } as unknown as Observers['MutationObserver']
  }
  return {
    o,
    resized: () => resize.forEach((r) => !r.off && r.cb()),
    added: () => mutation.forEach((m) => !m.off && m.cb()),
    watched: () => resize[0]!.watched,
    off: () => resize.every((r) => r.off) && mutation.every((m) => m.off)
  }
}

describe('o chat dos agentes fica no fim', () => {
  it('regressão: ao voltar para a conversa escondida, ela volta ao fim, e não ao topo', () => {
    const { el } = fakeList(2000, 300)
    const obs = fakeObservers()
    let atEnd = true
    const stop = followEnd(el, () => atEnd, obs.o)
    scrollToEnd(el)
    expect(el.scrollTop).toBe(2000)
    // O balão esconde a seção: a lista fica sem altura, a rolagem zera e o navegador avisa a rolagem.
    el.view = 0
    el.scrollTop = 0
    atEnd = readAtEnd(el, atEnd)
    expect(atEnd).toBe(true)
    // Escondida, não há para onde rolar.
    obs.resized()
    expect(el.scrollTop).toBe(0)
    // Reaparece: o tamanho muda e a conversa volta ao fim.
    el.view = 300
    obs.resized()
    expect(el.scrollTop).toBe(2000)
    stop()
    expect(obs.off()).toBe(true)
  })

  it('segue a mensagem que cresce depois de pintada e a que chega, enquanto a pessoa está no fim', () => {
    const { el, children } = fakeList(1000, 300)
    const obs = fakeObservers()
    let atEnd = true
    followEnd(el, () => atEnd, obs.o)
    const nova = {}
    children.push(nova)
    obs.added()
    expect(obs.watched().has(nova)).toBe(true)
    el.content = 1400
    obs.resized()
    expect(el.scrollTop).toBe(1400)
    // A pessoa rola para cima de propósito: as novas não a puxam para baixo.
    el.scrollTop = 200
    atEnd = readAtEnd(el, atEnd)
    expect(atEnd).toBe(false)
    el.content = 1800
    obs.resized()
    expect(el.scrollTop).toBe(200)
    // Perto do fim, dentro da folga, conta como no fim.
    el.scrollTop = 1800 - 300 - (END_SLACK - 1)
    expect(readAtEnd(el, false)).toBe(true)
  })

  it('sem ResizeObserver (um ambiente sem ele), não quebra', () => {
    const { el } = fakeList(100, 50)
    expect(() => followEnd(el, () => true, {})()).not.toThrow()
  })

  it('o balão usa o fim: a rolagem lê readAtEnd e a conversa aberta segue o fim', () => {
    const src = readFileSync(join(__dirname, '../src/renderer/src/app/shell/PluginChatPanel.tsx'), 'utf8')
    expect(src).toContain('atEnd.current = readAtEnd(el, atEnd.current)')
    expect(src).toContain('return followEnd(el, () => atEnd.current)')
    expect(src).not.toMatch(/el\.scrollHeight - el\.scrollTop - el\.clientHeight/)
  })

  it('regressão: a conversa aberta ocupa o balão e rola por dentro; com shrink-0, quem rolava era o balão, e ela abria no topo', () => {
    expect(sectionFit(false, true)).toBe('min-h-0 flex-1')
    expect(sectionFit(false, false)).toBe('min-h-0 shrink-0')
    expect(sectionFit(true, true)).toBe('min-h-0 shrink-0')
    const balao = readFileSync(join(__dirname, '../src/renderer/src/app/shell/AgentActivity.tsx'), 'utf8')
    expect(balao).toContain('${sectionFit(hidden, focused === key)}')
    expect(balao).not.toMatch(/min-h-0 shrink-0 flex-col gap-1`/)
    const painel = readFileSync(join(__dirname, '../src/renderer/src/app/shell/PluginChatPanel.tsx'), 'utf8')
    expect(painel).toContain('className="flex min-h-0 flex-1 flex-col gap-1.5"')
    expect(painel).toContain('min-h-[80px] flex-1 flex-col gap-1.5 overflow-auto')
  })
})
