import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { createMcpServer, type McpServer } from '../src/main/mcp/server'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function workspace(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-mcp-langs-'))
  dirs.push(dir)
  const put = (path: string, text: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  put('connectors/api.connector.vvpost.json', JSON.stringify({ id: 'api', name: 'API', version: '1.0.0', config: { baseUrl: 'https://api.exemplo.com' }, endpoints: [{ id: 'me', name: 'Eu', method: 'GET', path: '/me' }] }))
  put('docs/projeto.md', '## Visão geral\n\n{{> include docs/guia.md}}\n')
  put('docs/guia.md', '# Guia\n\nComo integrar.\n')
  return dir
}

const http = { cancel() {}, send: async () => ({ ok: false as const, error: { code: 'X', message: 'sem rede' } }) }
const server = (dir: string): McpServer => createMcpServer({ workspaceDir: dir, http: http as never, auth: createAuthEngine() })

async function call(s: McpServer, name: string, args: Record<string, unknown>) {
  const res = (await s.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })) as {
    result: { isError: boolean; content: { text: string }[] }
  }
  return { isError: res.result.isError, data: JSON.parse(res.result.content[0]!.text) }
}

describe('MCP: documentação em vários idiomas', () => {
  it('write_docs_page { lang } grava a tradução em dia; mudar a nativa devolve staleTranslations', async () => {
    const dir = workspace()
    const s = server(dir)
    expect((await call(s, 'get_docs_project', {})).data.languages).toBeUndefined()

    const tr = await call(s, 'write_docs_page', { file: 'docs/guia.md', lang: 'EN', markdown: '# Guide\n\nHow to integrate.\n' })
    expect(tr.data).toMatchObject({ ok: true, file: 'docs/guia.en.md', translationOf: 'docs/guia.md' })
    // A tradução entra pelo include da nativa: sem o aviso de página fora do documento.
    expect(tr.data.note).toBeUndefined()
    expect(readFileSync(join(dir, 'docs/guia.en.md'), 'utf8')).toMatch(/^<!-- vvpost:translation-of [0-9a-f]{12} -->\n# Guide/)

    let project = (await call(s, 'get_docs_project', {})).data
    expect(project).toMatchObject({ language: 'pt-BR', languages: ['pt-BR', 'en'], translations: [{ file: 'docs/guia.en.md', native: 'docs/guia.md', lang: 'en' }] })
    expect(project.translations[0].stale).toBeUndefined()

    const native = await call(s, 'write_docs_page', { file: 'docs/guia.md', edits: [{ find: 'Como integrar.', replace: 'Como integrar, passo a passo.' }] })
    expect(native.data.staleTranslations).toEqual(['docs/guia.en.md'])
    project = (await call(s, 'get_docs_project', {})).data
    expect(project.translations[0].stale).toBe(true)
    expect(project.translationHint).toContain('lang')

    // edits sobre a tradução, pela página nativa com lang: fica em dia de novo.
    const fixed = await call(s, 'write_docs_page', { file: 'docs/guia.md', lang: 'en', edits: [{ find: 'How to integrate.', replace: 'How to integrate, step by step.' }] })
    expect(fixed.data.ok).toBe(true)
    expect((await call(s, 'get_docs_project', {})).data.translations[0].stale).toBeUndefined()

    // lang nativo grava a própria página; código inválido é recusado.
    expect((await call(s, 'write_docs_page', { file: 'docs/guia.md', lang: 'pt-br', edits: [{ find: 'passo a passo', replace: 'em passos' }] })).data.file).toBe('docs/guia.md')
    expect((await call(s, 'write_docs_page', { file: 'docs/guia.md', lang: 'xx-123-y', markdown: 'x' })).data.code).toBe('INVALID_ARGS')
    expect((await call(s, 'write_docs_page', { file: 'docs/nada.md', lang: 'en', markdown: '# Nothing' })).isError).toBe(true)
  })

  it('generate_docs { lang } monta no idioma; export_docs grava um arquivo por idioma', async () => {
    const dir = workspace()
    const s = server(dir)
    await call(s, 'write_docs_page', { file: 'docs/guia.md', lang: 'en', markdown: '# Guide\n\nHow to integrate.\n' })
    const en = (await call(s, 'generate_docs', { lang: 'en' })).data
    expect(en.lang).toBe('en')
    expect(en.markdown).toContain('How to integrate.')
    expect(en.markdown).not.toContain('Como integrar.')
    expect((await call(s, 'generate_docs', {})).data.markdown).toContain('Como integrar.')

    // export_docs grava um arquivo por idioma: o nativo e cada tradução ao lado (docs.en.md).
    const md = await call(s, 'export_docs', { format: 'md' })
    expect(md.data).toMatchObject({ ok: true, lang: 'pt-BR', translations: [{ ok: true, lang: 'en', file: expect.stringMatching(/^docs\/export\/.+\.en\.md$/) }] })
    expect(readFileSync(join(dir, md.data.file), 'utf8')).toContain('Como integrar.')
    expect(readFileSync(join(dir, md.data.translations[0].file), 'utf8')).toContain('How to integrate.')
    const custom = await call(s, 'export_docs', { format: 'md', out: 'docs/export/manual.md' })
    expect(custom.data.translations[0].file).toBe('docs/export/manual.en.md')
  })

  it('export_docs { format: "site" } grava cada tradução em /<idioma>/ com o seletor e o hreflang', async () => {
    const dir = workspace()
    const { starterPublishConfig, PUBLISH_CONFIG_FILE } = await import('@vvpost/core/docs/publish')
    const config = starterPublishConfig('html', 'dist/site')
    config.targets[0]!.diagrams = 'code'
    writeFileSync(join(dir, PUBLISH_CONFIG_FILE), JSON.stringify(config))
    const s = server(dir)
    await call(s, 'write_docs_page', { file: 'docs/guia.md', lang: 'en', markdown: '# Guide\n\nHow to integrate.\n' })
    const site = await call(s, 'export_docs', { format: 'site' })
    expect(site.data).toMatchObject({ ok: true, dir: 'dist/site', languages: [{ lang: 'en', dir: 'dist/site/en' }] })
    const root = readFileSync(join(dir, 'dist/site/index.html'), 'utf8')
    const en = readFileSync(join(dir, 'dist/site/en/index.html'), 'utf8')
    expect(root).toContain('<html lang="pt-BR">')
    expect(root).toContain('<link rel="alternate" hreflang="en" href="en/index.html">')
    expect(root).toContain('Como integrar.')
    expect(en).toContain('<html lang="en">')
    expect(en).toContain('<link rel="alternate" hreflang="pt-BR" href="../index.html">')
    expect(en).toContain('How to integrate.')
    expect(en).toMatch(/<nav class="vv-langs"[^>]*>.*English.*Português \(Brasil\)/)
    // De novo, sem mudança: nada novo em nenhum idioma.
    const again = await call(s, 'export_docs', { format: 'site' })
    expect(again.data).toMatchObject({ created: 0, updated: 0, languages: [{ lang: 'en' }] })
    expect(readFileSync(join(dir, 'dist/site/en/index.html'), 'utf8')).toContain('How to integrate.')
  })
})
