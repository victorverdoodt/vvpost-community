// Sessões do MCP de UI: cada uma é um VVPost de verdade (o build de produção em out/), com pasta de dados, cofre e
// projeto próprios, dirigido pelo protocolo de depuração do Chromium (Playwright). Nada passa pelo mouse nem pelo
// teclado do sistema, e as sessões não se enxergam: várias rodam ao mesmo tempo. No Linux sem DISPLAY o servidor sobe
// um Xvfb só dele, então roda em contêiner e na nuvem sem tela.
import { spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const require = createRequire(import.meta.url)

/** Teto de sessões abertas ao mesmo tempo (cada uma é um Electron inteiro). */
export const MAX_SESSIONS = Math.max(1, Number(process.env.VVPOST_UI_MCP_MAX) || 8)
const LOG_LIMIT = 500
/** Onde ficam as capturas (sobrevivem ao fim da sessão): VVPOST_UI_MCP_OUT ou uma pasta no temporário. */
export const OUT_DIR = process.env.VVPOST_UI_MCP_OUT ? resolve(process.env.VVPOST_UI_MCP_OUT) : join(tmpdir(), 'vvpost-ui-mcp-out')

/** Erro com texto para o agente (vira isError no resultado da ferramenta). */
export class UiError extends Error {}

const sessions = new Map()
let counter = 0
let display = null

/** O Xvfb do servidor, criado na primeira sessão quando o Linux não tem DISPLAY. Devolve o DISPLAY a usar. */
function ensureDisplay() {
  if (process.platform !== 'linux' || process.env.DISPLAY || process.env.WAYLAND_DISPLAY) return process.env.DISPLAY
  // A promessa fica guardada: sessões abertas ao mesmo tempo esperam o mesmo Xvfb em vez de subir um cada.
  display ??= new Promise((done, fail) => {
    const hint = 'sem DISPLAY e sem Xvfb: instale o xvfb (apt-get install -y xvfb) ou rode com xvfb-run -a'
    // -displayfd: o Xvfb escolhe um número livre e o escreve no fd 3 quando está pronto.
    const child = spawn('Xvfb', ['-displayfd', '3', '-screen', '0', '1920x1200x24', '-nolisten', 'tcp'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe'] })
    const gone = () => {
      display = null
      fail(new UiError(hint))
    }
    child.once('error', gone)
    child.once('exit', gone)
    process.once('exit', () => child.kill())
    let text = ''
    child.stdio[3].on('data', (chunk) => {
      text += chunk
      if (text.includes('\n')) done({ name: `:${text.trim()}`, child })
    })
  })
  return display.then((d) => d.name)
}

/** A pasta do projeto da sessão: "demo" (cópia do projeto de demonstração), um caminho, ou nenhuma (app sem projeto). */
function prepareWorkspace(workspace, copy, locale, temp) {
  if (!workspace) return null
  const demo = workspace === 'demo'
  const source = demo ? join(root, 'examples', locale === 'en' ? 'demo-workspace-en' : 'demo-workspace') : resolve(workspace)
  if (!existsSync(source)) throw new UiError(`workspace não encontrado: ${source}`)
  if (!demo && !copy) return source
  const dir = join(temp, 'workspace', basename(source))
  cpSync(source, dir, { recursive: true })
  return dir
}

/** Copia cada plugin (pasta com vvpost-plugin.json) para a pasta de plugins da sessão. Devolve os ids. */
function installPlugins(plugins, userData) {
  const ids = []
  for (const entry of plugins ?? []) {
    const dir = resolve(entry)
    const manifest = join(dir, 'vvpost-plugin.json')
    if (!existsSync(manifest)) throw new UiError(`plugin sem vvpost-plugin.json: ${dir}`)
    const id = JSON.parse(readFileSync(manifest, 'utf8')).id
    if (typeof id !== 'string' || !/^[\w.-]+$/.test(id)) throw new UiError(`id de plugin inválido em ${manifest}`)
    cpSync(dir, join(userData, 'plugins', id), { recursive: true, filter: (src) => !/[\\/](node_modules|\.git)$/.test(src) })
    ids.push(id)
  }
  return ids
}

const pendingServers = []

/** A API de mentira do projeto de demonstração numa porta livre, com os ambientes da cópia apontados para ela. */
async function startDemoApi(asked, workspace) {
  if (asked !== 'demo') throw new UiError('demoApi só vale com workspace "demo"')
  const { demoServer } = await import('../demo-server.mjs')
  const server = demoServer()
  pendingServers.push(server)
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  const origin = `http://127.0.0.1:${server.address().port}`
  for (const env of ['dev', 'staging']) {
    const file = join(workspace, 'environments', `${env}.env.obk`)
    if (existsSync(file)) writeFileSync(file, readFileSync(file, 'utf8').replaceAll('http://127.0.0.1:4010', origin))
  }
  mkdirSync(join(workspace, '.vvpost'), { recursive: true })
  writeFileSync(join(workspace, '.vvpost', 'secrets.local.json'), JSON.stringify({ 'env.dev': { CLIENT_SECRET: 'demo-secret' } }))
  return { server, origin }
}

function watchPage(session, page) {
  if (session.watched.has(page)) return
  session.watched.add(page)
  const push = (kind, text) => {
    session.logs.push({ at: Date.now(), kind, text: String(text).slice(0, 2000) })
    if (session.logs.length > LOG_LIMIT) session.logs.splice(0, session.logs.length - LOG_LIMIT)
  }
  page.on('pageerror', (err) => push('pageerror', err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error' || msg.type() === 'warning') push(msg.type(), msg.text())
  })
  page.on('crash', () => push('crash', 'a janela caiu'))
}

/**
 * Abre uma sessão: um VVPost novo, isolado. options: workspace ("demo" | caminho), copy, plugins, locale, width, height,
 * env, userDataDir (pasta de dados que fica de uma sessão para a outra; sem ela, uma temporária que some no fim).
 */
export async function openSession(options = {}) {
  if (sessions.size >= MAX_SESSIONS) throw new UiError(`limite de ${MAX_SESSIONS} sessões abertas (VVPOST_UI_MCP_MAX): feche uma com ui_close`)
  if (!existsSync(join(root, 'out', 'main', 'index.js'))) throw new UiError('sem o build do app em out/: rode npm run build')
  const { _electron } = await import('playwright-core')
  const locale = options.locale === 'en' ? 'en' : 'pt-BR'
  const temp = mkdtempSync(join(tmpdir(), 'vvpost-ui-mcp-'))
  let app
  try {
    const userData = options.userDataDir ? resolve(options.userDataDir) : join(temp, 'user-data')
    mkdirSync(userData, { recursive: true })
    const workspace = prepareWorkspace(options.workspace, options.copy === true, locale, temp)
    if (workspace) writeFileSync(join(userData, 'workspace.json'), JSON.stringify({ dir: workspace }))
    const plugins = installPlugins(options.plugins, userData)
    const demoApi = options.demoApi ? await startDemoApi(options.workspace, workspace) : null
    const xDisplay = await ensureDisplay()
    const env = {
      ...process.env,
      ...(xDisplay && { DISPLAY: xDisplay }),
      // O cofre da sessão fica na pasta de dados dela, com a chave em arquivo: nada toca o keychain da máquina.
      VVPOST_VAULT_DIR: join(userData, 'vault'),
      VVPOST_VAULT_KEYSTORE: 'file',
      VVPOST_LOCALE: locale,
      ...options.env
    }
    app = await _electron.launch({
      executablePath: require('electron'),
      env,
      args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--user-data-dir=${userData}`, root]
    })
    const id = `s${++counter}`
    const session = { id, app, temp, userData, workspace, plugins, locale, demoApi, external: [], logs: [], watched: new WeakSet(), queue: Promise.resolve(), openedAt: Date.now(), out: join(OUT_DIR, `${process.pid}-${id}`) }
    mkdirSync(session.out, { recursive: true })
    app.process().stderr?.on('data', (chunk) => {
      for (const line of String(chunk).split('\n')) if (line.includes('VVPOST_')) session.logs.push({ at: Date.now(), kind: 'main', text: line.trim() })
    })
    app.on('window', (page) => watchPage(session, page))
    const win = await app.firstWindow()
    for (const page of app.windows()) watchPage(session, page)
    await win.waitForLoadState('domcontentloaded')
    if (options.width || options.height) {
      await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0]?.setSize(size.width, size.height), {
        width: Math.round(options.width || 1280),
        height: Math.round(options.height || 800)
      })
    }
    // Link externo não abre navegador e diálogo nativo não abre janela do sistema (que ninguém fecharia): os dois ficam
    // anotados na sessão (ui_sweep e ui_logs os mostram). Sem ui_dialog, todo diálogo volta cancelado.
    await app.evaluate(({ shell, dialog }) => {
      const noted = (globalThis.__uiExternal = [])
      const calls = (globalThis.__uiDialogs = [])
      shell.openExternal = async (url) => void noted.push(String(url))
      const note = (kind, options) => calls.push(`${kind}: ${options?.title ?? options?.message ?? options?.buttonLabel ?? ''}`.trim())
      const pick = (args) => args.find((a) => a && typeof a === 'object' && !a.webContents)
      dialog.showOpenDialog = async (...args) => (note('abrir', pick(args)), globalThis.__uiAnswers?.open ? { canceled: false, filePaths: globalThis.__uiAnswers.open } : { canceled: true, filePaths: [] })
      dialog.showOpenDialogSync = (...args) => (note('abrir', pick(args)), globalThis.__uiAnswers?.open ?? undefined)
      dialog.showSaveDialog = async (...args) => (note('salvar', pick(args)), globalThis.__uiAnswers?.save ? { canceled: false, filePath: globalThis.__uiAnswers.save } : { canceled: true, filePath: '' })
      dialog.showSaveDialogSync = (...args) => (note('salvar', pick(args)), globalThis.__uiAnswers?.save ?? undefined)
      dialog.showMessageBox = async (...args) => (note('mensagem', pick(args)), { response: globalThis.__uiAnswers?.message ?? 0, checkboxChecked: false })
      dialog.showMessageBoxSync = (...args) => (note('mensagem', pick(args)), globalThis.__uiAnswers?.message ?? 0)
      dialog.showErrorBox = (title, content) => void calls.push(`erro: ${title} ${content}`.trim())
    })
    app.once('close', () => {
      sessions.delete(id)
      demoApi?.server.close()
    })
    pendingServers.length = 0
    sessions.set(id, session)
    return session
  } catch (err) {
    await app?.close().catch(() => {})
    for (const s of pendingServers.splice(0)) s.close()
    rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
    throw err
  }
}

export function getSession(id) {
  const session = sessions.get(String(id ?? ''))
  if (!session) throw new UiError(`sessão "${id}" não existe: abra com ui_open (abertas: ${[...sessions.keys()].join(', ') || 'nenhuma'})`)
  return session
}

export const listSessions = () => [...sessions.values()]

/** Uma janela da sessão pelo índice (0 = a principal). */
export function windowOf(session, index = 0) {
  const windows = session.app.windows()
  const win = windows[index]
  if (!win) throw new UiError(`a sessão ${session.id} tem ${windows.length} janela(s): não há a de índice ${index}`)
  return win
}

/** Roda fn na vez da sessão: as chamadas de uma sessão não se atropelam; sessões diferentes andam juntas. */
export function inSession(session, fn) {
  const run = session.queue.then(fn, fn)
  session.queue = run.catch(() => {})
  return run
}

export async function closeSession(id) {
  const session = getSession(id)
  sessions.delete(session.id)
  await session.app.close().catch(() => {})
  session.demoApi?.server.close()
  rmSync(session.temp, { recursive: true, force: true, maxRetries: 3 })
}

/** Fecha tudo (fim do servidor): as sessões e o Xvfb próprio. */
export async function closeAll() {
  await Promise.all([...sessions.keys()].map((id) => closeSession(id).catch(() => {})))
  const xvfb = await display?.catch(() => null)
  xvfb?.child.kill()
  display = null
}
