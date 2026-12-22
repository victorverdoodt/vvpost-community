import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { DiagramJob, PrintJob } from './print-worker'
import type { PdfPagesRequest, PdfPagesResult } from '@shared/pdf-pages'
import { t } from '../i18n'

/** Limite por fase. O primeiro carregamento do Electron não consome o tempo do Mermaid. */
const PRINT_TIMEOUT_MS = 180_000

/**
 * Executável e argumentos que abrem o VVPost em modo de impressão, de onde quer que o chamador
 * rode: dentro do app (o próprio executável), no mcp.js pelo executável do app com
 * ELECTRON_RUN_AS_NODE (instalado, app.asar) ou em Node puro no código-fonte (o Electron do
 * node_modules com out/main/index.js). VVPOST_ELECTRON troca o executável.
 */
export function printCommand(flag: string): { command: string; args: string[] } | null {
  const override = process.env['VVPOST_ELECTRON']
  const entry = process.argv[1] ?? ''
  const packaged = entry.includes('app.asar') || __dirname.includes('app.asar')
  // No código-fonte, o index.js fica ao lado do mcp.js e do cli.js em out/main.
  const index = [join(dirname(entry), 'index.js'), join(__dirname, 'index.js'), join(__dirname, '..', 'index.js')].find((p) => existsSync(p))
  if (process.versions['electron'] && !override) {
    if (packaged) return { command: process.execPath, args: [flag] }
    return index ? { command: process.execPath, args: [index, flag] } : null
  }
  const electron = override ?? installedElectron(join(process.cwd(), 'noop.js')) ?? installedElectron(__filename)
  if (!electron || !index) return null
  return { command: electron, args: [index, flag] }
}

/**
 * O executável do pacote electron do node_modules, sem o require('electron'): sem o binário,
 * o require baixa o Electron escrevendo no stdout (quebra o protocolo do mcp.js) e trava sem rede.
 */
function installedElectron(from: string): string | null {
  try {
    const dir = dirname(createRequire(from).resolve('electron/package.json'))
    const pathFile = join(dir, 'path.txt')
    if (!existsSync(pathFile)) return null
    const executable = join(dir, 'dist', readFileSync(pathFile, 'utf8').trim())
    return existsSync(executable) ? executable : null
  } catch {
    return null
  }
}

/**
 * Imprime o pedido num processo do VVPost em modo de impressão e espera o PDF ficar pronto. Com
 * view, o mesmo processo devolve as páginas pedidas do PDF (export_docs { pages }).
 */
export async function printInSubprocess(job: PrintJob, view?: PdfPagesRequest): Promise<PdfPagesResult | undefined> {
  if (!view) return void (await runPrintProcess(job))
  const dir = await mkdtemp(join(tmpdir(), 'vvpost-pages-'))
  try {
    const out = join(dir, 'pages.json')
    await runPrintProcess({ ...job, view: { request: view, out } })
    return JSON.parse(await readFile(out, 'utf8')) as PdfPagesResult
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

/**
 * Desenha diagramas Mermaid num processo do VVPost em modo de impressão (o CLI não tem o
 * Mermaid). null quando não há executável do VVPost por perto (o pacote npm sozinho).
 */
export async function renderDiagramsInSubprocess(diagrams: { id: string; source: string }[], format: 'svg' | 'png'): Promise<{ id: string; data: Uint8Array }[] | null> {
  if (!diagrams.length) return []
  // O CLI no Windows não precisa iniciar o aplicativo inteiro só para desenhar SVG.
  // Uma escolha explícita do executável continua sendo respeitada.
  const browserFirst = format === 'svg' && process.platform === 'win32' && !process.versions.electron && !process.env['VVPOST_ELECTRON']
  if (browserFirst) {
    const rendered = await renderSvgInBrowser(diagrams).catch(() => null)
    if (rendered) return rendered
  }
  if (!printCommand('--vvpost-print=x')) return null
  const dir = await mkdtemp(join(tmpdir(), 'vvpost-diagrams-'))
  try {
    const out = join(dir, 'diagrams.json')
    try {
      await runPrintProcess({ kind: 'diagrams', diagrams, format, out })
    } catch (error) {
      if (browserFirst || !(error instanceof PrintStartupTimeout) || format !== 'svg' || process.env['VVPOST_ELECTRON']) throw error
      const retry = await renderSvgInBrowser(diagrams).catch(() => null)
      if (!retry) throw error
      return retry
    }
    const list = JSON.parse(await readFile(out, 'utf8')) as { id: string; base64: string }[]
    return list.map((d) => ({ id: d.id, data: new Uint8Array(Buffer.from(d.base64, 'base64')) }))
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

async function runPrintProcess(job: PrintJob | DiagramJob): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'vvpost-print-'))
  const jobFile = join(dir, `${randomUUID()}.json`)
  try {
    await writeFile(jobFile, JSON.stringify(job))
    const cmd = printCommand(`--vvpost-print=${jobFile}`)
    if (!cmd) throw new Error(t('não achei o executável do VVPost para imprimir o PDF (instale o app, defina VVPOST_ELECTRON ou, no código-fonte, baixe o Electron com npx install-electron)'))
    const env = { ...process.env }
    delete env['ELECTRON_RUN_AS_NODE']
    delete env['ELECTRON_RENDERER_URL']
    await new Promise<void>((resolve, reject) => {
      const child = spawn(cmd.command, [...cmd.args, ...sandboxArgs(cmd.command), `--user-data-dir=${join(dir, 'profile')}`], {
        env,
        stdio: ['ignore', 'ignore', 'pipe'],
        windowsHide: true
      })
      let stderr = ''
      let rendering = false
      let timedOut = false
      const timer = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) timedOut = child.kill()
      }, PRINT_TIMEOUT_MS)
      child.stderr.on('data', (d: Buffer) => {
        stderr = (stderr + d.toString()).slice(-4000)
        // Uma única transição, mesmo que a saída repita o marcador ou chegue em partes.
        if (!rendering && !timedOut && stderr.includes('VVPOST_PRINT_READY')) {
          rendering = true
          timer.refresh()
        }
      })
      child.on('error', (err) => {
        clearTimeout(timer)
        reject(err)
      })
      child.on('close', (code, signal) => {
        clearTimeout(timer)
        if (timedOut) return reject(rendering
          ? new Error(t('A renderização excedeu {seconds} segundos.', { seconds: PRINT_TIMEOUT_MS / 1000 }))
          : new PrintStartupTimeout(t('A página de impressão do Electron não abriu em {seconds} segundos.', { seconds: PRINT_TIMEOUT_MS / 1000 })))
        if (code === 0) return resolve()
        const reason = /VVPOST_PRINT_ERROR: (.+)/.exec(stderr)?.[1]
        reject(new Error(reason ?? t('a impressão saiu com código {code}', { code: code ?? signal ?? '?' })))
      })
    })
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

/**
 * --no-sandbox quando o Chromium não abriria com a sandbox: como root no Linux (o contêiner de CI
 * comum) ou num Linux que restringe user namespaces sem privilégio (Ubuntu 24.04 com AppArmor, o
 * runner do GitHub) com um chrome-sandbox que não é setuid root (o Electron do node_modules). Ali o
 * processo de impressão morria na hora e os diagramas do site exportado não viravam imagem.
 */
export function sandboxArgs(executable: string): string[] {
  if (process.platform !== 'linux') return []
  if (process.getuid?.() === 0) return ['--no-sandbox']
  try {
    if (readFileSync('/proc/sys/kernel/apparmor_restrict_unprivileged_userns', 'utf8').trim() !== '1') return []
  } catch {
    return []
  }
  try {
    const helper = statSync(join(dirname(executable), 'chrome-sandbox'))
    if (helper.uid === 0 && (helper.mode & 0o4000) !== 0) return []
  } catch {
    // Sem o chrome-sandbox não há sandbox de setuid para cair.
  }
  return ['--no-sandbox']
}

class PrintStartupTimeout extends Error {}

/**
 * A página de impressão do build (o script em assets/), a única que o navegador consegue abrir. No código-fonte (o
 * Vitest, o CLI rodando de src/) o print.html carrega ./src/print.ts, que não existe para o navegador: o Chrome abria,
 * a página ficava sem o desenhista e, sem o Chrome, a tentativa do Edge somava outros 15 s.
 */
export function builtPrintPage(renderer: string): boolean {
  try {
    return /<script[^>]+src="\.\/assets\//.test(readFileSync(join(renderer, 'print.html'), 'utf8'))
  } catch {
    return false
  }
}

/** Reusa a página empacotada, em contexto descartável, sem servidor de arquivos nem acesso à rede. */
export async function renderSvgInBrowser(diagrams: DiagramJob['diagrams'], renderer = join(__dirname, '../../renderer')) {
  if (!builtPrintPage(renderer)) return null
  const { chromium } = createRequire(__filename)('playwright-core') as typeof import('playwright-core')
  const { svgFile } = await import('@vvpost/core/docs/publish')
  for (const channel of ['chrome', 'msedge']) {
    const browser = await chromium.launch({ channel, headless: true, chromiumSandbox: true, timeout: 15000 }).catch(() => null)
    if (!browser) continue
    const deadline = setTimeout(() => void browser.close().catch(() => undefined), PRINT_TIMEOUT_MS)
    try {
      const context = await browser.newContext({ viewport: { width: 1024, height: 1400 }, serviceWorkers: 'block' })
      await context.route('**/*', route => {
        const url = new URL(route.request().url())
        if (url.origin !== 'http://localhost' || !/^\/(?:print\.html|assets\/[a-zA-Z0-9_.-]+\.(?:js|css|woff2?))$/.test(url.pathname))
          return route.abort()
        return route.fulfill({ path: join(renderer, url.pathname.slice(1)) })
      })
      const page = await context.newPage()
      await page.goto('http://localhost/print.html')
      const result = await page.evaluate(items => {
        const api = globalThis as unknown as { vvpostRenderDiagrams: (items: DiagramJob['diagrams']) => Promise<{id:string; svg:string}[]> }
        return api.vvpostRenderDiagrams(items)
      }, diagrams.slice(0, 500))
      if (result.length !== diagrams.length || result.some(d => !d.svg.startsWith('<svg'))) return null
      return result.map(d => ({ id:d.id, data:new TextEncoder().encode(svgFile(d.svg)) }))
    } finally {
      clearTimeout(deadline)
      await browser.close()
    }
  }
  return null
}
