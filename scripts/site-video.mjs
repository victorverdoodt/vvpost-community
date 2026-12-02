#!/usr/bin/env node
// Vídeo curto do topo da página do projeto (site/), filmado do app real (build de produção em out/)
// no projeto de demonstração, contra a API de mentira de demo-server.mjs. O roteiro: abrir o
// workspace, ver um endpoint documentado, enviar a requisição, rodar os cenários e um agente
// atualizar o guia pelo MCP (chamadas reais por stdio, como em docs-gifs.mjs). Nada é encenado: o
// único acréscimo é um cursor desenhado sobre a janela, para quem assiste saber onde foi o clique.
// Uso: npm run build && node scripts/site-video.mjs   (Linux sem display: xvfb-run -a)
// Precisa do ffmpeg no PATH. Grava site/img/tour.mp4 (H.264), site/img/tour.webm (VP9) e o
// pôster site/img/tour.webp, com a interface e o projeto de demonstração em inglês; VVPOST_LOCALE=pt-BR
// filma em português, para site/pt-BR/img. VVPOST_VIDEO_DIR troca a pasta de saída e VVPOST_VIDEO_DEBUG=1 grava
// uma captura em cada passo. Só dados fictícios; nenhum segredo aparece.
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'
import { demoServer } from './demo-server.mjs'
import { demoWorkspace, uiText } from './e2e-helpers.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const electronBin = createRequire(import.meta.url)('electron')
const locale = process.env.VVPOST_LOCALE === 'pt-BR' ? 'pt-BR' : 'en'
const L = await uiText(locale)
const R = (pt, en) => (locale === 'en' ? en : pt)
const D = demoWorkspace(locale)
const out = process.env.VVPOST_VIDEO_DIR ?? join(root, locale === 'en' ? 'site/img' : 'site/pt-BR/img')
const debug = !!process.env.VVPOST_VIDEO_DEBUG
const [width, height] = [1280, 800]
mkdirSync(out, { recursive: true })

const server = demoServer()
await new Promise((r) => server.once('error', () => server.listen(0, '127.0.0.1', r)).listen(4010, '127.0.0.1', r))
const origin = `http://127.0.0.1:${server.address().port}`

const workspace = join(mkdtempSync(join(tmpdir(), 'vvpost-video-')), 'acme-payments')
cpSync(D.dir, workspace, { recursive: true })
for (const env of ['dev', 'staging']) {
  const file = join(workspace, `environments/${env}.env.json`)
  writeFileSync(file, readFileSync(file, 'utf8').replace('http://127.0.0.1:4010', origin))
}
mkdirSync(join(workspace, '.vvpost'))
writeFileSync(join(workspace, '.vvpost/secrets.local.json'), JSON.stringify({ 'env.dev': { CLIENT_SECRET: 'demo-secret' } }))
// Sem workspace.json: o app abre vazio e o vídeo começa pelo "Abrir workspace…".
const userData = mkdtempSync(join(tmpdir(), 'vvpost-video-data-'))
const videos = mkdtempSync(join(tmpdir(), 'vvpost-video-raw-'))

const rootUser = process.getuid?.() === 0
let printElectron
if (rootUser) {
  printElectron = join(userData, 'electron-no-sandbox.sh')
  writeFileSync(printElectron, `#!/bin/sh\nexec "${electronBin}" --no-sandbox "$@"\n`, { mode: 0o755 })
}

// Cliente MCP mínimo por stdio, como um agente usaria (o mesmo de docs-gifs.mjs).
const mcp = () => {
  const proc = spawn(process.execPath, [join(root, 'out/main/mcp.js'), '--workspace', workspace], {
    stdio: ['pipe', 'pipe', 'inherit'],
    // As execuções do agente entram no Histórico do app filmado, não no da máquina.
    env: { ...process.env, VVPOST_HISTORY_DB: join(userData, 'vvpost.db'), ...(printElectron && { VVPOST_ELECTRON: printElectron }) }
  })
  const pending = new Map()
  let id = 0
  createInterface({ input: proc.stdout }).on('line', (line) => {
    const msg = JSON.parse(line)
    pending.get(msg.id)?.(msg)
    pending.delete(msg.id)
  })
  const request = (method, params) =>
    new Promise((resolve) => {
      pending.set(++id, resolve)
      proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    })
  return {
    init: async () => {
      await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'site-video', version: '1' } })
      proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')
    },
    call: async (name, args) => {
      const res = await request('tools/call', { name, arguments: args })
      const text = res.result?.content?.[0]?.text ?? '{}'
      if (res.result?.isError) throw new Error(`${name}: ${text}`)
      return JSON.parse(text)
    },
    close: () => proc.kill()
  }
}

const app = await _electron.launch({
  executablePath: electronBin,
  args: [...(rootUser ? ['--no-sandbox'] : []), `--user-data-dir=${userData}`, root],
  env: { ...process.env, VVPOST_MCP_PORT: '0', VVPOST_LOCALE: locale },
  recordVideo: { dir: videos, size: { width, height } }
})
let agent
let start = 0
let win
let t0 = 0
try {
  win = await app.firstWindow()
  // A gravação da janela começa quando ela é criada: t0 marca o início para o corte.
  t0 = Date.now()
  await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [width, height])
  // A escolha da pasta é o diálogo nativo do sistema, que o vídeo não filma: responde com o projeto.
  await app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
  }, workspace)
  const nav = win.getByRole('navigation', { name: L('Módulos'), exact: true })
  await nav.waitFor()
  const panel = win.locator('main > div:not([hidden])')
  const bar = win.getByRole('tablist', { name: L('Abas do workspace') })
  const tree = win.getByRole('tree', { name: L('Arquivos do projeto') })
  const wait = (ms) => win.waitForTimeout(ms)
  let n = 0
  const snap = async (label) => {
    if (debug) await win.screenshot({ path: join(out, `video-${String(++n).padStart(2, '0')}-${label}.png`) })
  }

  // O cursor: um ponto desenhado sobre a janela, que anda até o alvo antes de cada clique.
  await win.evaluate(() => {
    const c = document.createElement('div')
    c.id = 'video-cursor'
    Object.assign(c.style, {
      position: 'fixed', left: '640px', top: '420px', width: '18px', height: '18px', zIndex: '2147483647',
      pointerEvents: 'none', borderRadius: '50%', border: '2px solid #fff', background: 'rgb(139 124 255 / 0.55)',
      boxShadow: '0 0 0 1px rgb(0 0 0 / 0.5)', transform: 'translate(-50%, -50%)',
      transition: 'left 0.55s ease-in-out, top 0.55s ease-in-out, scale 0.15s'
    })
    document.body.append(c)
  })
  const point = async (locator) => {
    await locator.waitFor()
    await locator.scrollIntoViewIfNeeded()
    const box = await locator.boundingBox()
    await win.evaluate(([x, y]) => {
      const c = document.getElementById('video-cursor')
      c.style.left = `${x}px`
      c.style.top = `${y}px`
    }, [box.x + box.width / 2, box.y + box.height / 2])
    await wait(650)
  }
  const click = async (locator) => {
    await point(locator)
    await win.evaluate(() => (document.getElementById('video-cursor').style.scale = '0.7'))
    await locator.click()
    await wait(120)
    await win.evaluate(() => (document.getElementById('video-cursor').style.scale = '1'))
  }
  const explorer = async () => {
    if (!(await tree.isVisible())) await win.keyboard.press('Control+Shift+E')
    await tree.waitFor()
  }
  const noExplorer = async () => {
    if (await tree.isVisible()) await win.keyboard.press('Control+Shift+E')
    await tree.waitFor({ state: 'hidden' })
  }
  const expand = async (name) => {
    const item = tree.getByRole('treeitem').filter({ hasText: name })
    const btn = item.getByRole('button', { name: L('Expandir') })
    if (await btn.count()) await click(btn.first())
  }

  agent = mcp()
  await agent.init()
  await wait(1500)
  start = Date.now()

  // 1. Abrir o workspace: a pasta do projeto, com conectores, fluxos, ambientes e documentos.
  await wait(1200)
  await snap('vazio')
  // O app abre na tela do que criar; o explorador vazio traz o "Abrir workspace…".
  await win.keyboard.press('Control+Shift+E')
  await wait(600)
  await click(win.getByRole('button', { name: L('Abrir workspace…') }).first())
  await tree.waitFor()
  await wait(1800)
  await snap('workspace')

  // 2. Um endpoint documentado: a documentação montada do projeto, com o Testar de cada endpoint.
  await noExplorer()
  await click(nav.getByRole('button', { name: L('Documentação'), exact: true }))
  await click(panel.getByRole('radio', { name: L('Visualizar') }))
  const test = panel.getByRole('button', { name: L('Testar {name} no Quick Request').replace('{name}', D.createCharge) }).first()
  await test.waitFor({ timeout: 30_000 })
  await test.evaluate((b) => b.scrollIntoView({ block: 'center', behavior: 'smooth' }))
  await wait(3000)
  await snap('endpoint')

  // 3. Executar: o Testar abre a requisição com a auth herdada do conector, e ela sai.
  await click(test)
  await wait(1500)
  const env = panel.locator(`select[aria-label="${L('Ambiente')}"]`).first()
  await point(env)
  await env.selectOption('env.dev')
  await wait(1200)
  await snap('quick')
  await click(panel.getByRole('button', { name: R(/^Enviar/, /^Send/) }).first())
  await panel.locator('text=201 Created >> visible=true').first().waitFor()
  await wait(2800)
  await snap('enviado')

  // 4. Rodar os cenários: a matriz por ambiente, com a falha de propósito e a dica dela.
  await click(nav.getByRole('button', { name: L('Cenários de teste'), exact: true }))
  await panel.locator(`select[aria-label="${L('Conector')}"]`).selectOption('connector.payments.v1')
  await wait(1000)
  await click(panel.getByRole('button', { name: R(/^Rodar \d+/, /^Run \d+/) }).first())
  await wait(2500)
  await click(panel.getByRole('button', { name: R(`${D.failingScenario} em Development`, `${D.failingScenario} in Development`) }))
  await wait(3200)
  await snap('cenarios')

  // 5. O agente documenta pelo MCP: acha onde o endpoint aparece, escreve no guia aberto e
  // exporta o PDF. A caixa "Agente · MCP do VVPost" é a do app.
  await explorer()
  await click(tree.getByRole('button', { name: D.guide, exact: true }))
  await bar.getByRole('tab', { name: D.guide, exact: true }).waitFor()
  await click(panel.getByText(L('Lado a lado')).first())
  await panel.getByRole('heading', { name: /POST \/charges/ }).first().waitFor()
  await noExplorer()
  await wait(1200)
  const activity = win.getByRole('status', { name: L('Atividade do agente pelo MCP') })
  const step = async (fn) => {
    await fn()
    await activity.waitFor()
    await wait(2200)
  }
  await step(() => agent.call('find_references', { terms: ['get_charge'] }))
  await step(() =>
    agent.call('write_docs_page', {
      file: `docs/${D.guide}`,
      edits: [{ find: D.errorsHeading, replace: `${D.getChargeHeading}\n\n{{> endpoint connector.payments.v1/get_charge}}\n\n${D.errorsHeading}` }]
    })
  )
  await panel.getByRole('heading', { name: /GET \/charges/ }).first().waitFor({ timeout: 15_000 })
  await panel.getByRole('heading', { name: /GET \/charges/ }).first().scrollIntoViewIfNeeded()
  await wait(1500)
  await step(() => agent.call('export_docs', { format: 'pdf' }))
  await wait(2000)
  await snap('agente')
} finally {
  const end = Date.now()
  agent?.close()
  const raw = await win?.video()?.path()
  await app.close()
  server.close()
  rmSync(userData, { recursive: true, force: true })
  rmSync(dirname(workspace), { recursive: true, force: true })
  if (raw && start) {
    // O vídeo da janela começa no launch: corta a abertura do app e fica com o roteiro.
    const offset = Math.max(0, (start - t0) / 1000)
    const length = (end - start) / 1000
    const ff = (args) => {
      const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', offset.toFixed(2), '-t', length.toFixed(2), '-i', raw, ...args], { stdio: 'inherit' })
      if (r.status !== 0) throw new Error('ffmpeg falhou')
    }
    ff(['-vf', 'fps=30', '-c:v', 'libx264', '-preset', 'slow', '-crf', '26', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', join(out, 'tour.mp4')])
    ff(['-vf', 'fps=30', '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '38', '-row-mt', '1', '-an', join(out, 'tour.webm')])
    // Pôster: o quadro do agente escrevendo no guia, perto do fim.
    spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-sseof', '-6', '-i', join(out, 'tour.mp4'), '-frames:v', '1', '-c:v', 'libwebp', '-quality', '82', join(out, 'tour.webp')], { stdio: 'inherit' })
    console.log(join(out, 'tour.mp4'), `${length.toFixed(1)} s`)
  }
  rmSync(videos, { recursive: true, force: true })
}
