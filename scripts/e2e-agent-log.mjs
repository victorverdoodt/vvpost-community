#!/usr/bin/env node
// Teste ponta a ponta do log do agente no app real (build de produção em out/): as chamadas pelo MCP
// e os avisos de revisão das alterações da IA aparecem num painel com altura máxima, que se arrasta
// para outro canto e recolhe num botão sem sumir. O aviso de revisão fica pendente até ser resolvido,
// e o log guarda como saiu (aprovado no painel, ou resolvido em outro lugar).
// Uso: npm run build && node scripts/e2e-agent-log.mjs   (Linux sem display: xvfb-run -a)
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const electronBin = createRequire(import.meta.url)('electron')
const screenshot = process.env.E2E_SCREENSHOT

const workspace = mkdtempSync(join(tmpdir(), 'vvpost-agent-log-'))
const put = (path, data) => {
  mkdirSync(dirname(join(workspace, path)), { recursive: true })
  writeFileSync(join(workspace, path), typeof data === 'string' ? data : JSON.stringify(data, null, 2))
}
put('connectors/billing.connector.vvpost.json', {
  id: 'connector.billing',
  name: 'Billing',
  version: '1.0.0',
  config: { baseUrl: 'https://billing.example.com' },
  endpoints: [{ id: 'charge', name: 'Cobrar', method: 'POST', path: '/charges' }]
})
const REVIEW = '.vvpost/mcp-review.local.json'
const mark = (at) => ({ at, reason: 'destino: https://billing.example.com', file: 'connectors/billing.connector.vvpost.json', before: null })

// O arquivo de atividade do workspace (src/main/mcp/activity.ts): o mesmo que o vvpost-mcp grava.
const user = typeof process.getuid === 'function' ? `-${process.getuid()}` : ''
// No Windows a raiz vai em minúsculas, como o app e o vvpost-mcp a gravam.
const rootKey = process.platform === 'win32' ? resolve(workspace).toLowerCase() : resolve(workspace)
const activity = join(tmpdir(), `vvpost-mcp${user}`, `${createHash('sha256').update(rootKey).digest('hex').slice(0, 16)}.jsonl`)
mkdirSync(dirname(activity), { recursive: true })
const emit = (...events) => appendFileSync(activity, events.map((e) => `${JSON.stringify(e)}\n`).join(''))

const userData = mkdtempSync(join(tmpdir(), 'vvpost-e2e-'))
writeFileSync(join(userData, 'workspace.json'), JSON.stringify({ dir: workspace }))
const app = await _electron.launch({
  executablePath: electronBin,
  args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--user-data-dir=${userData}`, root],
  env: { ...process.env, VVPOST_MCP_PORT: '0' }
})
try {
  const win = await app.firstWindow()
  const errors = []
  win.on('pageerror', (e) => errors.push(e.message))
  await win.getByRole('navigation', { name: 'Módulos' }).waitFor()
  await win.waitForTimeout(500)

  // Muitas chamadas: o painel tem altura máxima e o log rola.
  const now = Date.now()
  const at = (s) => new Date(now + s * 1000).toISOString()
  for (let i = 0; i < 40; i++) {
    emit(
      { call: `c${i}`, phase: 'start', at: at(i), tool: 'get_api_catalog', surface: 'stdio' },
      { call: `c${i}`, phase: 'end', at: at(i), tool: 'get_api_catalog', result: `${i} endpoints`, ms: 3, surface: 'stdio' }
    )
  }
  const panel = win.getByRole('status', { name: 'Atividade do agente pelo MCP' })
  const log = panel.getByRole('list', { name: 'Log do agente nesta sessão' })
  await log.getByText('39 endpoints').waitFor()
  const box = await panel.boundingBox()
  const viewport = win.viewportSize() ?? (await win.evaluate(() => ({ width: innerWidth, height: innerHeight })))
  assert.ok(box.height <= Math.min(viewport.height * 0.7, 560) + 1, `o painel passa da altura máxima: ${box.height}`)
  assert.ok(await log.evaluate((el) => el.scrollHeight > el.clientHeight), 'o log rola')

  // Leituras seguidas da mesma ferramenta viram uma linha só, que abre com cada uma.
  for (let i = 0; i < 3; i++) {
    emit(
      { call: `r${i}`, phase: 'start', at: at(40), tool: 'get_source', surface: 'stdio', readOnly: true },
      { call: `r${i}`, phase: 'end', at: at(40), tool: 'get_source', args: `{ id: "fonte-${i}" }`, result: 'ok', ms: 2, surface: 'stdio' }
    )
  }
  const group = log.getByText('get_source ×3', { exact: false })
  await group.waitFor()
  await group.click()
  await log.getByText('get_source { id: "fonte-1" }').waitFor()

  // A IA altera algo que pede revisão: o aviso fica no topo, com Ver detalhes e Aprovar.
  emit({ call: 'w1', phase: 'start', at: at(41), tool: 'edit_project', surface: 'stdio' })
  put(REVIEW, { 'connector.billing': mark(at(41)) })
  emit({ call: 'w1', phase: 'end', at: at(41), tool: 'edit_project', result: 'ok', surface: 'stdio' })
  await win.evaluate(() => window.dispatchEvent(new Event('focus')))
  const review = panel.getByRole('region', { name: 'Alterações da IA para revisar' })
  await review.getByText('A IA alterou o conector Billing').waitFor()
  await log.getByText('aguardando sua revisão (acima)').waitFor()

  // Recolher não some: vira um botão com o que falta revisar, e o aviso continua lá ao abrir de novo.
  await panel.getByRole('button', { name: 'Recolher o log do agente' }).click()
  const pill = win.getByRole('button', { name: 'Mostrar o log do agente' })
  await pill.getByText('1 para revisar').waitFor()
  await win.waitForTimeout(500)
  assert.equal(await panel.count(), 0)
  await pill.click()
  await review.getByText('A IA alterou o conector Billing').waitFor()

  // Arrastar até o canto de cima à esquerda: o painel se ancora lá (e a escolha fica salva).
  const grip = panel.getByRole('button', { name: 'Arrastar para outro canto' })
  const g = await grip.boundingBox()
  await win.mouse.move(g.x + g.width / 2, g.y + g.height / 2)
  await win.mouse.down()
  await win.mouse.move(60, 80, { steps: 8 })
  await win.mouse.up()
  await win.waitForFunction(() => {
    const el = document.querySelector('[aria-label="Atividade do agente pelo MCP"]')
    const r = el?.getBoundingClientRect()
    return r && r.left < innerWidth / 2 && r.top < innerHeight / 2
  })
  assert.equal(await win.evaluate(() => localStorage.getItem('vvpost.agentLog.corner')), 'top-left')

  // Ver detalhes abre o diff; Aprovar limpa a marca no disco e o log registra a aprovação.
  await review.getByRole('button', { name: 'Ver detalhes' }).click()
  const dialog = win.getByRole('dialog')
  await dialog.waitFor()
  await win.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  await review.getByRole('button', { name: 'Aprovar', exact: true }).click()
  await review.waitFor({ state: 'detached' })
  await log.getByText(/aprovada às/).waitFor()
  assert.deepEqual(JSON.parse(readFileSync(join(workspace, REVIEW), 'utf8')), {})

  // Uma alteração resolvida fora do painel (salva no editor, pela linha de comando) também fica no log.
  put(REVIEW, { 'connector.billing': mark(at(60)) })
  await win.evaluate(() => window.dispatchEvent(new Event('focus')))
  await review.getByText('A IA alterou o conector Billing').waitFor()
  put(REVIEW, {})
  await win.evaluate(() => window.dispatchEvent(new Event('focus')))
  await review.waitFor({ state: 'detached' })
  await log.getByText(/saiu da revisão às/).waitFor()

  if (screenshot) await win.screenshot({ path: screenshot })
  assert.deepEqual(errors, [])
} finally {
  await app.close()
}
rmSync(userData, { recursive: true, force: true })
rmSync(workspace, { recursive: true, force: true })
rmSync(activity, { force: true })
console.log('E2E do log do agente: ok')
