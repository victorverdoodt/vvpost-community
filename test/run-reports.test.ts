import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { main, type Io } from '../src/main/cli'
import { escapeHtml, htmlReport, markdownReport, MARKDOWN_LIMIT, percentile, summarizeReport, type RunReportInput } from '@vvpost/core/report'
import type { ScenarioResult } from '@shared/ipc'

// Relatórios de execução (etapa 2 do plano de perfis, histórico e relatórios): HTML e Markdown ao
// lado do JUnit e do JSON, do mesmo objeto, e o vvpost report para gerar de um JSON salvo.

let server: Server
let origin = ''
let root = ''
let workspace = ''

const put = (path: string, data: unknown) => {
  mkdirSync(dirname(join(workspace, path)), { recursive: true })
  writeFileSync(join(workspace, path), typeof data === 'string' ? data : JSON.stringify(data, null, 2))
}

beforeAll(async () => {
  server = createServer((req, res) => {
    res.setHeader('content-type', 'application/json')
    // A resposta traz HTML: o relatório tem que mostrar como texto, nunca como marcação.
    if (req.url?.startsWith('/itens')) return res.end(JSON.stringify({ status: 'ATIVO', nome: '<script>alert(1)</script>', env: req.headers['x-env'] }))
    res.statusCode = 500
    res.end(JSON.stringify({ error: 'boom' }))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(async () => {
  await new Promise((r) => server.close(r))
})

beforeEach(() => {
  rmSync(root, { recursive: true, force: true })
  root = mkdtempSync(join(tmpdir(), 'vvpost-reports-'))
  workspace = join(root, 'ws')
  put('connectors/loja.connector.vvpost.json', {
    id: 'loja',
    name: 'Loja',
    version: '1.0.0',
    config: { baseUrl: '{{BASE_URL}}', headers: { 'X-Env': '{{ENV}}' } },
    endpoints: [
      {
        id: 'itens',
        name: 'Itens',
        method: 'GET',
        path: '/itens',
        scenarios: [
          { id: 'ok', name: 'OK', assertions: [{ target: 'status', operator: 'equals', expected: 200 }, { target: 'body.status', operator: 'equals', expected: 'ATIVO' }] },
          { id: 'nome', name: 'Nome', assertions: [{ target: 'body.nome', operator: 'equals', expected: 'Caneta' }] }
        ]
      },
      { id: 'quebra', name: 'Quebra', method: 'GET', path: '/quebra', scenarios: [{ id: 'ok', name: 'OK', assertions: [{ target: 'status', operator: 'equals', expected: 200 }] }] }
    ]
  })
  for (const env of ['dev', 'hml']) {
    put(`environments/${env}.env.json`, { id: env, name: env, variables: { BASE_URL: { type: 'string', value: origin }, ENV: { type: 'string', value: env } } })
  }
  put('flows/compra.flow.vvpost.json', {
    id: 'flow.compra',
    name: 'Compra',
    nodes: [{ id: 'itens', name: 'Itens', type: 'request', request: { connector: 'loja', endpoint: 'itens' } }]
  })
})

async function cli(args: string[], env: NodeJS.ProcessEnv = {}) {
  let stdout = ''
  let stderr = ''
  const io: Io = {
    stdout: (t) => (stdout += t),
    stderr: (t) => (stderr += t),
    env: { VVPOST_LOCALE: 'pt-BR', VVPOST_USER_DATA: join(root, 'user-data'), GITHUB_SHA: 'abc123def4567890', GITHUB_REF_NAME: 'main', ...env },
    cwd: root,
    isTTY: false,
    appDir: join(root, 'app')
  }
  const code = await main(['--workspace', workspace, ...args], io)
  return { code, stdout, stderr }
}
const read = (path: string) => readFileSync(join(root, path), 'utf8')

describe('vvpost run --html --markdown', () => {
  it('grava os quatro formatos do mesmo resultado: por ambiente, asserções, falhas e Git', async () => {
    const r = await cli(['run', '--env', 'dev,hml', '--json', 'out/r.json', '--junit', 'out/r.xml', '--html', 'out/r.html', '--markdown', 'out/r.md'])
    expect(r.stderr).toBe('')
    expect(r.code).toBe(1)

    const html = read('out/r.html')
    expect(html).toMatch(/^<!doctype html>/)
    // Um arquivo só, sem script nem recurso de fora, e o que veio da resposta escapado.
    expect(html).not.toMatch(/<script|<link|src=|https?:\/\//i)
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).toContain('prefers-color-scheme:dark')
    expect(html).toContain('FALHOU')
    expect(html).toContain('commit abc123def456')
    expect(html).toContain('Por ambiente')
    expect(html).toContain('loja/itens/nome')
    expect(html).toContain('ASSERTION body.nome')

    const md = read('out/r.md')
    expect(md).toContain('## ❌ Relatório de execução: FALHOU')
    expect(md).toContain('| dev |')
    expect(md).toContain('| hml |')
    expect(md).toContain('[Relatório completo (HTML)](r.html)')
    // Fora do código (onde o GitHub não interpreta HTML), nada da resposta vira marcação.
    expect(md.replace(/`+[^`]*`+/g, '')).not.toContain('<script>')

    const json = JSON.parse(read('out/r.json'))
    expect(json.version).toBe(1)
    expect(json.meta).toMatchObject({ git: { commit: 'abc123def4567890', branch: 'main' } })
    expect(json.report.environments.map((e: { environmentId: string }) => e.environmentId)).toEqual(['dev', 'hml'])
    // 3 cenários × 2 ambientes: ok passa, nome e quebra falham.
    expect(json.report.totals).toMatchObject({ tests: 8, passed: 4, failed: 4 })
    expect(json.report.assertions).toEqual({ passed: 4, failed: 4 })
    expect(json.report.failures.map((f: { reason: string }) => f.reason).sort()).toEqual(['ASSERTION body.nome', 'ASSERTION status'])

    const junit = read('out/r.xml')
    expect(junit).toContain('<property name="vvpost.environment" value="dev"/>')
    expect(junit).toContain('<property name="vvpost.commit" value="abc123def4567890"/>')

    // vvpost report: os mesmos arquivos a partir do JSON salvo, sem rodar nada.
    const again = await cli(['report', 'out/r.json', '--html', 'de-novo/r.html', '--markdown', 'de-novo/r.md'])
    expect(again).toMatchObject({ code: 0, stderr: '' })
    expect(read('de-novo/r.html')).toBe(html)
    expect(read('de-novo/r.md')).toBe(md)
  })

  it('o perfil também define html e markdown; em inglês, os textos mudam e os números não', async () => {
    put('.vvpost/profiles.json', { profiles: [{ id: 'smoke', name: 'Smoke', environments: ['dev'], select: { connectors: ['loja'] }, reports: { html: 'out/p.html', markdown: 'out/p.md' } }] })
    const r = await cli(['run', '--profile', 'smoke'], { VVPOST_LOCALE: 'en' })
    expect(r.code).toBe(1)
    const html = read('out/p.html')
    expect(html).toContain('<html lang="en">')
    expect(html).toContain('profile Smoke (smoke)')
    expect(html).toContain('By environment')
    expect(read('out/p.md')).toContain('## ❌ Run report: FAILED')
  })

  it('vvpost report recusa arquivo que não é relatório e pede um formato', async () => {
    writeFileSync(join(root, 'x.json'), '{"a":1}')
    expect((await cli(['report', 'x.json', '--html', 'o.html'])).code).toBe(2)
    expect((await cli(['report', 'x.json'])).stderr).toContain('--html')
    expect((await cli(['report'])).code).toBe(2)
  })
})

const scenario = (over: Partial<ScenarioResult>): ScenarioResult => ({
  endpointId: 'e',
  scenarioId: 's',
  environmentId: 'dev',
  outcome: 'passed',
  request: { method: 'GET', url: '/e' },
  durationMs: 10,
  assertions: [],
  ...over
})

describe('resumo e formatos', () => {
  it('percentil pelo vizinho mais próximo', () => {
    expect(percentile([], 95)).toBe(0)
    expect(percentile([5, 1, 3, 2, 4], 50)).toBe(3)
    expect(percentile(Array.from({ length: 100 }, (_, i) => i + 1), 95)).toBe(95)
  })

  it('escapa o HTML e o Markdown fica abaixo de 64 KB com milhares de falhas', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;')
    const results = Array.from({ length: 5000 }, (_, i) =>
      scenario({
        scenarioId: `s${i}`,
        outcome: 'failed',
        environmentId: `env${i % 300}`,
        assertions: [{ target: 'body.x', operator: 'equals', expected: 'a'.repeat(400), actual: '|`<b>', passed: false, message: 'm'.repeat(500) }]
      })
    )
    const input: RunReportInput = {
      startedAt: 0,
      durationMs: 1,
      environments: [],
      scenarios: [{ runId: 'r', connectorId: 'c', startedAt: 0, durationMs: 1, results, totals: { passed: 0, failed: 5000, error: 0 }, canceled: false }],
      flows: [],
      canceled: false
    }
    const summary = summarizeReport(input)
    expect(summary.totals.failed).toBe(5000)
    const md = markdownReport(input, summary)
    expect(new TextEncoder().encode(md).length).toBeLessThanOrEqual(MARKDOWN_LIMIT)
    expect(md).toContain('… e mais 4980 falhas')
    // Só dentro de código, onde o GitHub não interpreta HTML.
    expect(md).toContain('``"|`<b>"``')
    const html = htmlReport(input, summary)
    expect(html).toContain('&quot;|`&lt;b&gt;&quot;')
    expect(html).not.toContain('|`<b>')
  })
})
