import { describe, expect, it } from 'vitest'
import { groupTranslations, preferredFile } from '../src/renderer/src/app/workspace/explorer-translations'

describe('explorador: traduções dentro da página nativa', () => {
  const files = ['docs/guia.md', 'docs/guia.pt-BR.md', 'docs/guia.en.md', 'docs/notas.db.md', 'docs/sobra.en.md', 'docs/z.md']

  it('agrupa pagina.<idioma>.md embaixo de pagina.md e deixa a tradução sem nativa sozinha', () => {
    expect(groupTranslations(files)).toEqual([
      { file: 'docs/guia.md', translations: [{ file: 'docs/guia.en.md', lang: 'en' }, { file: 'docs/guia.pt-BR.md', lang: 'pt-BR' }] },
      { file: 'docs/notas.db.md', translations: [] },
      { file: 'docs/sobra.en.md', translations: [], orphanLang: 'en' },
      { file: 'docs/z.md', translations: [] }
    ])
  })

  it('o clique abre a tradução no idioma da interface, quando existe', () => {
    const [guia, , , z] = groupTranslations(files)
    expect(preferredFile(guia!, 'en', 'pt-BR')).toBe('docs/guia.en.md')
    expect(preferredFile(guia!, 'pt-BR', 'pt-BR')).toBe('docs/guia.md')
    // Projeto em inglês com tradução para o português.
    expect(preferredFile(guia!, 'pt-BR', 'en')).toBe('docs/guia.pt-BR.md')
    expect(preferredFile(z!, 'en', 'pt-BR')).toBe('docs/z.md')
  })
})
