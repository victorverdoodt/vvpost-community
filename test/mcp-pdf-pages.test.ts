import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { expandPages, pageHtml, pageText, pageWithHeading, parsePageRanges, sectionPages, textLines, type PdfPagesRequest, type PdfPagesResult } from '../src/shared/pdf-pages'

// export_docs { pages }: a IA confere o PDF página a página pelo MCP, sem navegador. A impressão (o
// Electron) fica de fora aqui: o print-spawn simulado grava um PDF qualquer e devolve as páginas.

const printed: { view?: PdfPagesRequest }[] = []
vi.mock('../src/main/docs/print-spawn', () => ({
  printInSubprocess: async (job: { out: string }, view?: PdfPagesRequest): Promise<PdfPagesResult | undefined> => {
    printed.push({ ...(view && { view }) })
    writeFileSync(job.out, '%PDF-1.7\n/Type /Page \n/Type /Page \n')
    if (!view) return undefined
    return {
      numPages: 2,
      pages: [
        { page: 1, widthPt: 595.3, heightPt: 841.9, ...(view.as.includes('png') && { png: 'iVBORw0KGgo=', widthPx: 794, heightPx: 1123 }), ...(view.as.includes('text') && { text: 'Capa' }) },
        { page: 2, widthPt: 595.3, heightPt: 841.9, ...(view.as.includes('png') && { png: 'iVBORw0KGgp=', widthPx: 794, heightPx: 1123 }) }
      ]
    }
  }
}))

const { createMcpServer } = await import('../src/main/mcp/server')

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
  printed.length = 0
})

function workspace(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-mcp-pages-'))
  dirs.push(dir)
  mkdirSync(dirname(join(dir, 'docs/projeto.md')), { recursive: true })
  writeFileSync(join(dir, 'docs/projeto.md'), '## Visão geral\n\nTexto.\n')
  return dir
}

const http = { cancel() {}, send: async () => ({ ok: false as const, error: { code: 'X', message: 'sem rede' } }) }

async function call(dir: string, args: Record<string, unknown>) {
  const s = createMcpServer({ workspaceDir: dir, http: http as never, auth: createAuthEngine() })
  const res = (await s.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'export_docs', arguments: args } })) as {
    result: { isError: boolean; content: { type: string; text?: string; data?: string; mimeType?: string }[] }
  }
  return { isError: res.result.isError, content: res.result.content, data: JSON.parse(res.result.content[0]!.text!) }
}

describe('export_docs { pages }', () => {
  it('devolve as páginas como imagens do MCP, com o tamanho de cada uma no JSON', async () => {
    const r = await call(workspace(), { pages: '1-2', dpi: 144 })
    expect(r.isError).toBe(false)
    expect(printed[0]!.view).toEqual({ pages: '1-2', as: ['png'], dpi: 144, max: 8 })
    expect(r.content.slice(1)).toEqual([
      { type: 'image', data: 'iVBORw0KGgo=', mimeType: 'image/png' },
      { type: 'image', data: 'iVBORw0KGgp=', mimeType: 'image/png' }
    ])
    expect(r.data.view.pages[0]).toEqual({ page: 1, widthPt: 595.3, heightPt: 841.9, widthPx: 794, heightPx: 1123, image: 1 })
    // A imagem não vai duplicada no JSON.
    expect(r.content[0]!.text).not.toContain('iVBORw0KGgo=')
  })

  it('só texto: nenhuma imagem, mais páginas por chamada', async () => {
    const r = await call(workspace(), { pages: 'Visão geral', as: ['text'] })
    expect(printed[0]!.view).toMatchObject({ as: ['text'], max: 40 })
    expect(r.content).toHaveLength(1)
    expect(r.data.view.pages[0].text).toBe('Capa')
  })

  it('sem pages, nada muda: o PDF sai sem as páginas', async () => {
    const r = await call(workspace(), {})
    expect(r.data.view).toBeUndefined()
    expect(printed[0]!.view).toBeUndefined()
  })

  it('recusa pages fora do PDF e formato que não existe', async () => {
    expect((await call(workspace(), { pages: '1', format: 'md' })).data.code).toBe('INVALID_ARGS')
    expect((await call(workspace(), { pages: '1', as: ['jpg'] })).data.code).toBe('INVALID_ARGS')
    expect((await call(workspace(), { as: ['text'] })).data.code).toBe('INVALID_ARGS')
  })
})

describe('escolha das páginas e texto da página', () => {
  it('números, intervalos e "até o fim"; o resto é título de seção', () => {
    expect(parsePageRanges('1-3, 7')).toEqual([
      [1, 3],
      [7, 7]
    ])
    expect(parsePageRanges('5-')).toEqual([[5, null]])
    expect(parsePageRanges('Visão geral')).toBeNull()
    expect(parsePageRanges('2 Instalação')).toBeNull()
    expect(expandPages([[3, 1], [2, null], [9, 9]], 4)).toEqual({ pages: [3, 2, 1, 4], missing: [9] })
  })

  it('a seção vai do título até o próximo do mesmo nível; ignora acento, caixa e numeração', () => {
    const outline = [
      { title: 'Manual', page: 2, depth: 0 },
      { title: '1. Visão geral', page: 2, depth: 1, atTop: false },
      { title: 'Detalhe', page: 3, depth: 2, atTop: true },
      { title: 'Instalação', page: 5, depth: 1, atTop: true },
      { title: 'Uso', page: 6, depth: 1, atTop: false }
    ]
    expect(sectionPages(outline, 8, 'visao geral')).toEqual({ title: '1. Visão geral', from: 2, to: 4 })
    expect(sectionPages(outline, 8, 'Instalação')).toEqual({ title: 'Instalação', from: 5, to: 6 })
    expect(sectionPages(outline, 8, 'uso')).toEqual({ title: 'Uso', from: 6, to: 8 })
    expect(sectionPages(outline, 8, 'instal')).toMatchObject({ from: 5 })
    expect(sectionPages(outline, 8, 'Nada')).toBeNull()
  })

  it('junta os itens em linhas, de cima para baixo, e monta o texto e o HTML da página', () => {
    const lines = textLines(
      [
        { str: 'mundo', x: 80, y: 700.5, size: 12, width: 30 },
        { str: 'Olá', x: 50, y: 700, size: 12, width: 20 },
        { str: 'Título <b>', x: 50, y: 760, size: 20, width: 100 },
        { str: '', x: 0, y: 0, size: 12, width: 0 }
      ],
      842
    )
    expect(lines).toEqual([
      { x: 50, top: 62, size: 20, text: 'Título <b>' },
      { x: 50, top: 129.5, size: 12, text: 'Olá mundo' }
    ])
    expect(pageText(lines)).toBe('Título <b>\nOlá mundo')
    const html = pageHtml(3, 595.28, 841.89, lines)
    expect(html).toContain('data-page="3"')
    expect(html).toContain('width:595.3pt;height:841.9pt')
    expect(html).toContain('<p style="left:50pt;top:62pt;font-size:20pt">Título &lt;b&gt;</p>')
    expect(pageWithHeading([[], lines], 'titulo <b>')).toBe(2)
  })
})
