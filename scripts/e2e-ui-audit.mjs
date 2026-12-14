#!/usr/bin/env node
// O padrão da interface não regride: abre cada módulo do projeto de demonstração em sessões paralelas do MCP de UI
// (scripts/ui-mcp.mjs), na janela padrão (1280×800) e na mínima (900×560), e roda o ui_audit. Nenhum módulo pode ter
// cor, raio ou fonte fora dos tokens, controle fora da janela, rolagem horizontal, controle sem nome, alvo de clique
// menor que 24 px, contraste baixo, texto cortado ou rótulo no idioma errado. O canvas do Flow Studio entra na conta:
// os botões de zoom saem dos tokens e falam o idioma da interface. Na janela padrão, o ui_sweep com audit clica os
// controles de cada módulo e confere o padrão do que cada clique abre. É o teto da auditoria de QA (docs/development.md).
// Uso: npm run build && node scripts/e2e-ui-audit.mjs
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const env = { ...process.env }
if (process.platform === 'linux' && !process.env.E2E_KEEP_DISPLAY) delete env.DISPLAY
const server = spawn(process.execPath, [join(root, 'scripts', 'ui-mcp.mjs')], { env, stdio: ['pipe', 'pipe', 'inherit'] })
const waiting = new Map()
let buffer = ''
server.stdout.setEncoding('utf8')
server.stdout.on('data', (chunk) => {
  buffer += chunk
  let newline
  while ((newline = buffer.indexOf('\n')) !== -1) {
    const message = JSON.parse(buffer.slice(0, newline))
    buffer = buffer.slice(newline + 1)
    waiting.get(message.id)?.(message)
    waiting.delete(message.id)
  }
})
let nextId = 0
const call = (name, args) =>
  new Promise((done, fail) => {
    const id = ++nextId
    waiting.set(id, (m) => (m.result?.isError || m.error ? fail(new Error(`${name}: ${m.result?.content?.[0]?.text ?? m.error?.message}`)) : done(m.result.content[0].text)))
    server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } })}\n`)
  })

const SIZES = [
  { id: 'padrão', open: {}, sweep: true },
  { id: 'mínima', open: { width: 900, height: 560 } }
]
const COUNTED = ['offTokenColor', 'offTokenRadius', 'offTokenFont', 'clippedText', 'clippedControl', 'doubleEmpty', 'outsideWindow', 'unnamedControl', 'smallTarget', 'lowContrast', 'wrongLanguage']

/** Abre uma sessão no módulo e devolve os desvios da auditoria, em linhas legíveis. */
async function audit(panel, size) {
  const { session } = JSON.parse(await call('ui_open', { workspace: 'demo', demoApi: true, ...size.open }))
  try {
    const button = `nav button[data-panel="${panel}"]`
    await call('ui_wait', { session, selector: button })
    await call('ui_click', { session, selector: button })
    // O módulo está pronto quando o painel dele é o visível e tem conteúdo.
    await call('ui_wait', { session, selector: 'main > div:not([hidden]) :is(button, input, select, h1, h2, p)' })
    await call('ui_wait', { session, ms: 600 })
    const report = JSON.parse(await call('ui_audit', { session, examples: 3 }))
    const found = COUNTED.filter((key) => report[key].count > 0).map((key) => `${key} ${report[key].count}: ${JSON.stringify(report[key].examples.map((e) => [e.name.slice(0, 40), e.value ?? e.ratio ?? e.box]))}`)
    if (report.horizontalScroll) found.push('rolagem horizontal da janela')
    if (panel === 'flows') {
      const labels = JSON.parse(await call('ui_eval', { session, code: `[...document.querySelectorAll('.react-flow__controls button')].map((b) => b.getAttribute('aria-label'))` }))
      assert.deepEqual(labels, ['Aproximar', 'Afastar', 'Ajustar à tela'], 'os botões de zoom do canvas falam o idioma da interface')
    }
    if (size.sweep) {
      // O que cada clique abre (aba, menu, diálogo, formulário) segue o mesmo padrão, e nenhum clique derruba a página.
      const swept = JSON.parse(await call('ui_sweep', { session, selector: 'main > div:not([hidden])', limit: 40, audit: true, reset: { selector: button } }))
      for (const r of swept.results) {
        if (r.effect === 'error') found.push(`o clique em ${r.role} "${r.name}" deu exceção: ${r.errors?.[0] ?? ''}`)
        for (const d of r.deviations ?? []) found.push(`depois de ${r.role} "${r.name}": ${d.kind} em ${d.el} "${d.name.slice(0, 40)}" ${JSON.stringify(d.value ?? d.ratio ?? d.box)}`)
      }
    }
    return found.map((line) => `${panel} (${size.id}): ${line}`)
  } finally {
    await call('ui_close', { session }).catch(() => {})
  }
}

try {
  await call('ui_open', { workspace: 'demo' }).then(async (text) => {
    const { session } = JSON.parse(text)
    await call('ui_wait', { session, selector: 'nav button[data-panel]' })
    globalThis.panels = JSON.parse(await call('ui_eval', { session, code: `[...document.querySelectorAll('nav button[data-panel]')].map((b) => b.getAttribute('data-panel'))` }))
    await call('ui_close', { session })
  })
  const panels = globalThis.panels
  assert.ok(panels.length >= 12, `módulos na barra lateral: ${panels.length}`)
  const jobs = panels.flatMap((panel) => SIZES.map((size) => ({ panel, size })))
  const problems = []
  // Seis sessões de cada vez: cada uma é um VVPost inteiro.
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      while (jobs.length) {
        const job = jobs.shift()
        problems.push(...(await audit(job.panel, job.size)))
      }
    })
  )
  assert.deepEqual(problems.sort(), [], `a auditoria de padrão achou desvios:\n${problems.sort().join('\n')}`)
  console.log(`e2e-ui-audit: ok (${panels.length} módulos em ${SIZES.length} tamanhos de janela, sem desvio do padrão)`)
} finally {
  server.stdin.end()
  await new Promise((done) => {
    const timer = setTimeout(() => (server.kill(), done()), 20_000)
    server.once('exit', () => (clearTimeout(timer), done()))
  })
}
