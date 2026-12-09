import { describe, expect, it } from 'vitest'
import { attachPlugins, byInheritance, pluginsMatch, unusedShared } from '../src/renderer/src/app/workspace/explorer-tree'

const c = (id: string, chain: string[], shared?: string) => ({ id, chain, ...(shared && { shared }) })

describe('explorador do projeto', () => {
  it('esconde do Compartilhado só as bases que nenhum conector do projeto herda', () => {
    const list = [
      c('auth.base', ['auth.base'], 'Compartilhado do workspace'),
      c('erp.base', ['auth.base', 'erp.base'], 'Compartilhado do workspace'),
      c('cnpj.base', ['cnpj.base'], 'Compartilhado do workspace'),
      c('org.catalogo', ['org.catalogo'], 'catálogo da organização'),
      c('estoque.api', ['auth.base', 'erp.base', 'estoque.api'])
    ]
    // auth.base é usada por estoque.api através de erp.base, outra compartilhada.
    expect([...unusedShared(list)]).toEqual(['cnpj.base', 'org.catalogo'])
    // No Compartilhado (sem projeto aberto), nada é compartilhado e nada some.
    expect(unusedShared([c('a', ['a']), c('b', ['a', 'b'])]).size).toBe(0)
  })

  it('monta a árvore pela herança', () => {
    const { roots, children } = byInheritance([
      { ...c('a', ['a']), name: 'A' },
      { ...c('b', ['a', 'b']), name: 'B' }
    ] as never)
    expect(roots.map((r) => r.id)).toEqual(['a'])
    expect(children.get('a')?.map((k) => k.id)).toEqual(['b'])
  })

  it('pendura a seção e as páginas do plugin no conector da página, numa árvore só', () => {
    const sec = (pluginId: string, connector?: string) => ({ pluginId, pageId: 'console', title: pluginId, refreshSeconds: 30, items: [{ id: 'esteira', label: 'Esteira' }], ...(connector && { connector }) })
    const docs = (pluginId: string) => ({ pluginId, pageId: 'console', title: `${pluginId} docs`, pages: [{ id: 'p', title: 'Guia de uso', markdown: '' }] })
    const out = attachPlugins(new Set(['vvbuilder']), [sec('vvbuilder', 'vvbuilder'), sec('outro'), sec('sem-conector', 'falta')], [docs('vvbuilder'), docs('outro')])
    // O VVBuilder aparece uma vez: debaixo do conector, com a esteira e as páginas (que herdam o conector da página).
    expect(out.byConnector.get('vvbuilder')?.explorer.map((s) => s.pluginId)).toEqual(['vvbuilder'])
    expect(out.byConnector.get('vvbuilder')?.docs.map((s) => s.pluginId)).toEqual(['vvbuilder'])
    // Sem conector, ou com um que o workspace não tem, continua solto (onde o aviso do conector que falta aparece).
    expect(out.explorer.map((s) => s.pluginId)).toEqual(['outro', 'sem-conector'])
    expect(out.docs.map((s) => s.pluginId)).toEqual(['outro'])
    // O filtro acha o conector pelo que o plugin pendurou nele.
    expect(pluginsMatch(out.byConnector.get('vvbuilder'), 'esteira')).toBe(true)
    expect(pluginsMatch(out.byConnector.get('vvbuilder'), 'guia')).toBe(true)
    expect(pluginsMatch(out.byConnector.get('vvbuilder'), 'nada')).toBe(false)
  })
})
