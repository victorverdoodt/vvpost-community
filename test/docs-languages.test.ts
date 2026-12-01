import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { loadWorkspace, type LoadedWorkspace } from '@vvpost/core/connectors/workspace'
import { loadFlows } from '@vvpost/core/flows/workspace'
import {
  composeDocumentation,
  createTranslation,
  isStaleTranslation,
  markTranslationCurrent,
  languageName,
  listDocsFiles,
  normalizeLanguage,
  parseTranslation,
  stampTranslation,
  translatedLanguages,
  translationPath,
  translationSource
} from '@vvpost/core/docs'
import { buildLintDocument } from '@vvpost/core/lint/document'
import { validateDocsConfig } from '@vvpost/schemas'
import type { FlowCatalog } from '@shared/ipc'

describe('documentação em vários idiomas: a convenção dos arquivos', () => {
  it('pagina.<idioma>.md é a tradução de pagina.md; um sufixo que não é idioma não conta', () => {
    expect(parseTranslation('docs/guia.en.md')).toEqual({ native: 'docs/guia.md', lang: 'en' })
    expect(parseTranslation('docs/guia.pt-br.md')).toEqual({ native: 'docs/guia.md', lang: 'pt-BR' })
    expect(parseTranslation('docs/diagramas/contexto.en.mmd')).toEqual({ native: 'docs/diagramas/contexto.mmd', lang: 'en' })
    expect(parseTranslation('connectors/x.connector.vvpost.en.md')).toEqual({ native: 'connectors/x.connector.vvpost.md', lang: 'en' })
    for (const native of ['docs/guia.md', 'docs/notas.db.md', 'docs/v1.2.md', 'connectors/x.connector.vvpost.md']) expect(parseTranslation(native)).toBeNull()
    expect(translationPath('docs/guia.md', 'PT-br')).toBe('docs/guia.pt-BR.md')
    expect(normalizeLanguage('EN')).toBe('en')
    expect(normalizeLanguage('api')).toBeNull()
    expect(translatedLanguages(['docs/a.md', 'docs/a.en.md', 'docs/b.es.md', 'docs/b.pt-BR.md'], 'pt-BR')).toEqual(['en', 'es'])
    expect(languageName('en')).toBe('English')
    expect(languageName('pt-BR')).toBe('Português (Brasil)')
  })

  it('a tradução guarda o hash da nativa e fica velha quando a nativa muda', () => {
    const translated = stampTranslation('# Guide\n', '# Guia\n')
    expect(translationSource(translated)).toMatch(/^[0-9a-f]{12}$/)
    expect(isStaleTranslation(translated, '# Guia\r\n')).toBe(false)
    expect(isStaleTranslation(translated, '# Guia novo\n')).toBe(true)
    expect(isStaleTranslation('# Guide\n', '# Guia\n')).toBe(true)
    // Carimbar de novo troca a marca, sem empilhar.
    expect(stampTranslation(translated, '# Guia novo\n').match(/vvpost:translation-of/g)).toHaveLength(1)
    // No diagrama, a marca é um comentário do Mermaid.
    const diagram = stampTranslation('flowchart LR\n', 'flowchart TB\n', 'docs/d.en.mmd')
    expect(diagram).toMatch(/^%% vvpost:translation-of [0-9a-f]{12}\n/)
    expect(isStaleTranslation(diagram, 'flowchart TB\n')).toBe(false)
  })

  it('o vvpost.docs.json aceita o idioma nativo', () => {
    expect(validateDocsConfig({ language: 'en' }).ok).toBe(true)
    expect(validateDocsConfig({ language: 'pt-BR' }).ok).toBe(true)
    expect(validateDocsConfig({ language: 'português' }).ok).toBe(false)
  })
})

describe('documentação em vários idiomas: montagem e lint', () => {
  let dir: string
  let ws: LoadedWorkspace
  let flows: FlowCatalog
  const put = (path: string, text: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  const reload = async () => {
    ws = await loadWorkspace(dir)
    flows = await loadFlows(dir)
  }

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'vvpost-docs-lang-'))
    put('docs/projeto.md', '## Visão geral\n\n{{> include docs/guia.md}}\n\n{{> include docs/erros.md}}\n\n{{> diagram docs/diagramas/fluxo.mmd}}\n')
    put('docs/projeto.en.md', stampTranslation('## Overview\n\n{{> include docs/guia.md}}\n\n{{> include docs/erros.md}}\n\n{{> diagram docs/diagramas/fluxo.mmd}}\n', '## Visão geral\n\n{{> include docs/guia.md}}\n\n{{> include docs/erros.md}}\n\n{{> diagram docs/diagramas/fluxo.mmd}}\n'))
    put('docs/guia.md', '# Guia\n\nComo integrar.\n')
    put('docs/guia.en.md', stampTranslation('# Guide\n\nHow to integrate.\n', '# Guia\n\nComo integrar.\n'))
    put('docs/erros.md', '# Erros\n\nTabela de erros.\n')
    put('docs/diagramas/fluxo.mmd', 'flowchart LR\n  A[Cliente] --> B[API]\n')
    put('docs/diagramas/fluxo.en.mmd', 'flowchart LR\n  A[Client] --> B[API]\n')
    put('connectors/loja.connector.vvpost.json', JSON.stringify({ id: 'loja', name: 'Loja', version: '1.0.0', config: { baseUrl: 'https://loja.example.com' }, endpoints: [] }))
    put('connectors/loja.connector.vvpost.md', 'A API da loja.\n')
    put('connectors/loja.connector.vvpost.en.md', 'The store API.\n')
    await reload()
  })
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  const compose = (source: string, extra: Record<string, unknown> = {}) =>
    composeDocumentation(ws, flows, { projectName: 'Pagamentos', now: new Date('2026-12-01T12:00:00Z'), source, sourceFile: 'docs/projeto.md', ...extra })

  it('sem lang, sai o idioma nativo, sem a marca da tradução', async () => {
    const native = await compose('## Visão geral\n\n{{> include docs/guia.md}}\n')
    expect(native.lang).toBe('pt-BR')
    expect(native.untranslated).toEqual([])
    expect(native.markdown).toContain('Como integrar.')
    expect(native.markdown).not.toContain('How to integrate')
  })

  it('em inglês, cada página e diagrama entram pela tradução, e o que não tem tradução entra no nativo', async () => {
    const en = await compose('## Visão geral (o texto do editor)\n', { lang: 'en' })
    expect(en.lang).toBe('en')
    expect(en.markdown).toContain('## Overview')
    expect(en.markdown).not.toContain('Visão geral')
    expect(en.markdown).toContain('How to integrate.')
    expect(en.markdown).toContain('A[Client]')
    expect(en.markdown).not.toContain('vvpost:translation-of')
    // erros.md não tem tradução: entra em português e a lista diz.
    expect(en.markdown).toContain('Tabela de erros.')
    expect(en.untranslated).toEqual(['docs/erros.md'])
  })

  it('a documentação escrita do conector também entra pela tradução', async () => {
    expect((await compose('{{> connector loja}}\n', { sourceFile: 'docs/loja.md' })).markdown).toContain('A API da loja.')
    const en = await compose('{{> connector loja}}\n', { sourceFile: 'docs/loja.md', lang: 'en' })
    expect(en.markdown).toContain('The store API.')
    expect(en.markdown).not.toContain('A API da loja.')
  })

  it('abrir a tradução do documento-fonte já monta no idioma dela', async () => {
    const en = await compose('## Overview\n\n{{> include docs/guia.md}}\n', { sourceFile: 'docs/projeto.en.md' })
    expect(en.lang).toBe('en')
    expect(en.markdown).toContain('How to integrate.')
  })

  it('o idioma nativo vem do vvpost.docs.json: pedir o nativo não troca nada', async () => {
    const same = await compose('## Visão geral\n\n{{> include docs/guia.md}}\n', { lang: 'pt-br' })
    expect(same.lang).toBe('pt-BR')
    expect(same.markdown).toContain('Como integrar.')
    const nativeEn = await compose('## Overview\n\n{{> include docs/guia.md}}\n', { lang: 'en', config: { language: 'en' } })
    expect(nativeEn.untranslated).toEqual([])
  })

  it('a lista de páginas marca as traduções', async () => {
    const { markdown } = await listDocsFiles(dir)
    expect(markdown.find((m) => m.file === 'docs/guia.en.md')?.translationOf).toEqual({ native: 'docs/guia.md', lang: 'en' })
    expect(markdown.find((m) => m.file === 'docs/guia.md')?.translationOf).toBeUndefined()
  })

  it('criar a tradução copia o texto nativo (velha até marcar); com o texto pronto, nasce em dia', async () => {
    const created = await createTranslation(ws, { file: 'docs/erros.md', lang: 'ES', nativeLanguage: 'pt-BR' })
    expect(created).toEqual({ file: 'docs/erros.es.md', lang: 'es', stale: true })
    expect(readFileSync(join(dir, 'docs/erros.es.md'), 'utf8')).toBe('# Erros\n\nTabela de erros.\n')
    await expect(createTranslation(ws, { file: 'docs/erros.md', lang: 'es' })).rejects.toThrow(/já existe/)
    await expect(createTranslation(ws, { file: 'docs/erros.md', lang: 'pt-br', nativeLanguage: 'pt-BR' })).rejects.toThrow(/idioma nativo/)
    await expect(createTranslation(ws, { file: 'docs/guia.en.md', lang: 'es' })).rejects.toThrow(/já é uma tradução/)
    let listed = (await listDocsFiles(dir)).markdown.find((m) => m.file === 'docs/erros.es.md')
    expect(listed?.translationOf).toEqual({ native: 'docs/erros.md', lang: 'es', stale: true })
    await markTranslationCurrent(ws, 'docs/erros.es.md')
    listed = (await listDocsFiles(dir)).markdown.find((m) => m.file === 'docs/erros.es.md')
    expect(listed?.translationOf).toEqual({ native: 'docs/erros.md', lang: 'es' })

    const ready = await createTranslation(ws, { file: 'docs/diagramas/fluxo.mmd', lang: 'fr', text: 'flowchart LR\n  A[Client] --> B[API]\n' })
    expect(ready.stale).toBe(false)
    expect(readFileSync(join(dir, ready.file), 'utf8')).toMatch(/^%% vvpost:translation-of /)
    rmSync(join(dir, 'docs/erros.es.md'))
    rmSync(join(dir, ready.file))
    expect(existsSync(join(dir, 'docs/erros.es.md'))).toBe(false)
  })

  it('o lint avisa a tradução que ficou para trás e a que não tem página nativa', async () => {
    const codes = async () => ((await buildLintDocument(ws, flows)).data as { drift: { code: string; file: string }[] }).drift.filter((d) => d.code.startsWith('doc-translation')).map((d) => `${d.code} ${d.file}`)
    // O diagrama traduzido nunca foi marcado: fica velho.
    expect(await codes()).toEqual(['doc-translation-stale docs/diagramas/fluxo.en.mmd'])
    put('docs/diagramas/fluxo.en.mmd', stampTranslation('flowchart LR\n  A[Client] --> B[API]\n', 'flowchart LR\n  A[Cliente] --> B[API]\n', 'docs/diagramas/fluxo.en.mmd'))
    put('docs/guia.md', '# Guia\n\nComo integrar, passo a passo.\n')
    put('docs/sobra.en.md', '# Leftover\n')
    await reload()
    expect((await codes()).sort()).toEqual(['doc-translation-orphan docs/sobra.en.md', 'doc-translation-stale docs/guia.en.md'])
  })
})

describe('documentação gerada no idioma do documento', () => {
  let dir: string
  const put = (path: string, text: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'vvpost-docs-text-'))
    put(
      'connectors/loja.connector.vvpost.json',
      JSON.stringify({
        id: 'loja',
        name: 'Store',
        version: '1.0.0',
        config: { baseUrl: 'https://store.example.com' },
        endpoints: [{ id: 'get_order', name: 'Get order', method: 'GET', path: '/orders/{id}', scenarios: [{ id: 'ok', name: 'Found', assertions: [{ target: 'status', operator: 'equals', expected: 200 }] }] }]
      })
    )
  })
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  const compose = async (extra: Record<string, unknown> = {}) =>
    composeDocumentation(await loadWorkspace(dir), await loadFlows(dir), {
      projectName: 'Store',
      now: new Date('2026-12-01T12:00:00Z'),
      source: '## Overview\n\n{{> connector loja}}\n\n{{> summary}}\n',
      sourceFile: 'docs/projeto.md',
      ...extra
    })

  it('projeto em português: títulos e rótulos em português', async () => {
    const pt = await compose()
    expect(pt.markdown).toContain('# Documentação de Store')
    expect(pt.markdown).toContain('## Sumário')
    expect(pt.markdown).toContain('Parâmetros de rota')
    expect(pt.markdown).toContain('| Conectores | Endpoints |')
  })

  it('projeto em inglês (ou a tradução para inglês): o texto do VVPost sai em inglês', async () => {
    put('vvpost.docs.json', JSON.stringify({ language: 'en' }))
    try {
      // Projeto nativo em inglês (o config que o app passa) ou a montagem em inglês de um projeto em português.
      for (const en of [await compose({ config: { language: 'en' } }), await compose({ lang: 'en' })]) {
        expect(en.markdown).toContain('# Store documentation')
        expect(en.markdown).toContain('## Contents')
        expect(en.markdown).toContain('#### Path parameters')
        expect(en.markdown).toContain('| Connectors | Endpoints | Requests (scenarios) | Flows | Environments |')
        expect(en.markdown).toContain('Inheritance chain')
        for (const pt of ['Parâmetros', 'Sumário', 'Documentação de', 'Cadeia de herança', 'herança', 'resposta']) expect(en.markdown).not.toContain(pt)
      }
    } finally {
      rmSync(join(dir, 'vvpost.docs.json'))
    }
  })
})
