import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { lockDocumentScroll, type ScrollTarget } from '../src/renderer/src/lib/lock-document-scroll'

// O caso do Victor (0.5.46-beta, Windows): com o balão do VVBuilder aberto, a roda do mouse rolou a janela inteira e
// a barra de status subiu para o meio da tela, com um buraco preto embaixo.
function fakeHost() {
  let listener: ((e: { target: unknown }) => void) | null = null
  return {
    addEventListener: (_t: 'scroll', l: (e: { target: unknown }) => void, capture: boolean) => {
      expect(capture).toBe(true)
      listener = l
    },
    removeEventListener: () => {
      listener = null
    },
    fire(target: unknown) {
      listener?.({ target })
    },
    get on() {
      return !!listener
    }
  }
}

describe('a janela do app nunca rola', () => {
  it('volta a zero o html, o body ou o #root que rolou, por código ou pela roda', () => {
    const host = fakeHost()
    const html: ScrollTarget = { scrollTop: 0, scrollLeft: 0 }
    const root: ScrollTarget = { scrollTop: 0, scrollLeft: 0 }
    let resets = 0
    lockDocumentScroll(host, () => [html, null, root], () => resets++)
    root.scrollTop = 350
    host.fire(root)
    expect(root.scrollTop).toBe(0)
    html.scrollTop = 120
    html.scrollLeft = 4
    host.fire(host)
    expect(html).toEqual({ scrollTop: 0, scrollLeft: 0 })
    expect(resets).toBe(2)
  })

  it('um painel que rola por dentro (a lista do balão, o editor) fica como está', () => {
    const host = fakeHost()
    const html: ScrollTarget = { scrollTop: 0, scrollLeft: 0 }
    const lista: ScrollTarget = { scrollTop: 480, scrollLeft: 0 }
    let resets = 0
    lockDocumentScroll(host, () => [html], () => resets++)
    host.fire(lista)
    expect(lista.scrollTop).toBe(480)
    expect(resets).toBe(0)
  })

  it('o desligar tira o ouvinte', () => {
    const host = fakeHost()
    const off = lockDocumentScroll(host, () => [], () => {})
    expect(host.on).toBe(true)
    off()
    expect(host.on).toBe(false)
  })

  it('o CSS tira a rolagem do documento e a caixa flutuante segura a roda', () => {
    const dir = join(__dirname, '../src/renderer/src')
    const css = readFileSync(join(dir, 'styles.css'), 'utf8')
    const raiz = css.slice(0, css.indexOf('body {'))
    expect(raiz).toMatch(/#root\s*\{[^}]*overflow:\s*hidden;[^}]*overscroll-behavior:\s*none;/)
    expect(readFileSync(join(dir, 'main.tsx'), 'utf8')).toMatch(/lockDocumentScroll\(document,/)
    const balao = readFileSync(join(dir, 'app/shell/AgentActivity.tsx'), 'utf8')
    expect(balao).toMatch(/fixed \$\{PLACE\[corner\]\} z-50 flex [^\n]* overscroll-contain/)
    expect(balao).toContain('w-[440px] max-h-[min(70vh,560px)]')
    expect(balao).toContain('w-[780px] max-h-[min(82vh,740px)]')
    expect(readFileSync(join(dir, 'app/shell/PluginChatPanel.tsx'), 'utf8')).toMatch(/flex-col gap-1\.5 overflow-auto overscroll-contain/)
  })
})
