import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { main, type Io } from '../src/main/cli/index'
import { isIgnored, type DevRound } from '../src/main/cli/plugin-dev'
import { DevBrowser } from '../src/main/cli/plugin-dev-render'

const ROOT = resolve(__dirname, '..')

let tmp: string
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'vvpost-pdev-'))
})
afterEach(() => rmSync(tmp, { recursive: true, force: true }))

function write(path: string, data: unknown): void {
  mkdirSync(dirname(join(tmp, path)), { recursive: true })
  writeFileSync(join(tmp, path), typeof data === 'string' ? data : JSON.stringify(data, null, 2))
}

const io = (signal?: AbortSignal) => {
  const out: string[] = []
  const err: string[] = []
  const env: NodeJS.ProcessEnv = { VVPOST_LOCALE: 'pt-BR', ...(process.env['VVPOST_PLUGIN_DEV_BROWSER'] && { VVPOST_PLUGIN_DEV_BROWSER: process.env['VVPOST_PLUGIN_DEV_BROWSER'] }) }
  const value: Io = { stdout: (s) => void out.push(s), stderr: (s) => void err.push(s), env, cwd: join(tmp, 'plugin'), isTTY: false, appDir: ROOT, ...(signal && { signal }) }
  const rounds = () => out.join('').split('\n').filter(Boolean).map((l) => JSON.parse(l) as DevRound)
  return { value, out, err, rounds }
}

const manifest = (over: Record<string, unknown> = {}) => ({
  id: 'acme-painel',
  name: 'Acme Painel',
  version: '0.1.0',
  main: 'index.js',
  apiVersion: 1,
  contributes: { nodes: [{ type: 'acme.greet', title: 'Greet' }] },
  ...over
})

const NODE = `module.exports = { nodes: { 'acme.greet': { run: (ctx) => 'Olá' } } }\n`

describe('vvpost plugin dev: carga e manifesto', () => {
  it('uma rodada com --once: carrega o main, confere o que ele exporta e sai com 0', async () => {
    write('plugin/vvpost-plugin.json', manifest())
    write('plugin/index.js', `console.log('carregando')\n${NODE}`)
    const r = io()
    expect(await main(['plugin', 'dev', '.', '--once', '--json', '-'], r.value)).toBe(0)
    const [round] = r.rounds()
    expect(round).toMatchObject({ event: 'round', n: 1, ok: true, plugin: { id: 'acme-painel', version: '0.1.0' }, manifest: { ok: true }, load: { ok: true, problems: [] } })
    expect(round!.load!.exported!['nodes']).toEqual(['acme.greet'])
    expect(round!.load!.logs.join('\n')).toContain('carregando')
  })

  it('o nó declarado que o main não exporta e o main que lança ao carregar falham a rodada, com o motivo', async () => {
    write('plugin/vvpost-plugin.json', manifest())
    write('plugin/index.js', 'module.exports = { nodes: {} }\n')
    const a = io()
    expect(await main(['plugin', 'dev', '.', '--once', '--json', '-'], a.value)).toBe(1)
    expect(a.rounds()[0]!.load!.problems.join('\n')).toContain('acme.greet')

    write('plugin/index.js', "throw new Error('quebrou no topo')\n")
    const b = io()
    expect(await main(['plugin', 'dev', '.', '--once', '--json', '-'], b.value)).toBe(1)
    expect(b.rounds()[0]!.load!.problems.join('\n')).toContain('quebrou no topo')
  })

  it('o manifesto inválido vira o erro da rodada, sem subir processo', async () => {
    write('plugin/vvpost-plugin.json', '{ "id": ')
    write('plugin/index.js', NODE)
    const r = io()
    expect(await main(['plugin', 'dev', '.', '--once', '--json', '-'], r.value)).toBe(1)
    expect(r.rounds()[0]).toMatchObject({ ok: false, manifest: { ok: false } })
    expect(r.rounds()[0]!.manifest.error).toContain('JSON')
    expect(r.rounds()[0]!.load).toBeUndefined()
  })

  it('recarrega a cada gravação: o main novo roda num processo novo, e a pasta node_modules não dispara rodada', async () => {
    write('plugin/vvpost-plugin.json', manifest())
    write('plugin/index.js', 'module.exports = { nodes: {} }\n')
    const controller = new AbortController()
    const r = io(controller.signal)
    const running = main(['plugin', 'dev', '.', '--json', '-'], r.value)
    const until = async (n: number) => {
      for (let i = 0; i < 200 && r.rounds().length < n; i++) await new Promise((res) => setTimeout(res, 50))
      return r.rounds()
    }
    expect((await until(1))[0]!.ok).toBe(false)
    // Dá tempo ao watcher de começar a olhar.
    await new Promise((res) => setTimeout(res, 300))
    write('plugin/node_modules/x/index.js', '// não conta\n')
    write('plugin/index.js', NODE)
    const rounds = await until(2)
    controller.abort()
    expect(await running).toBe(0)
    expect(rounds[1]).toMatchObject({ n: 2, ok: true, changed: ['index.js'] })
  })

  it('isIgnored: node_modules, .git, a assinatura e arquivos temporários de editor', () => {
    expect(isIgnored('node_modules/a/index.js')).toBe(true)
    expect(isIgnored(join('sub', '.git', 'HEAD'))).toBe(true)
    expect(isIgnored('vvpost-plugin.sig.json')).toBe(true)
    expect(isIgnored('index.js~')).toBe(true)
    expect(isIgnored('ui/painel.html')).toBe(false)
  })
})

/** As páginas abrem num Chromium sem janela: no CI há o Chrome do runner; fora dele, sem navegador, o bloco fica de fora. */
let browserReady = false
beforeAll(async () => {
  const browser = new DevBrowser([ROOT], process.env['VVPOST_PLUGIN_DEV_BROWSER'])
  try {
    await browser.render({ html: '<p>ok</p>', context: {}, call: async () => ({ ok: true, value: null }), timeoutMs: 2_000 })
    browserReady = true
  } catch (err) {
    if (process.env['CI']) throw err
  } finally {
    await browser.close()
  }
}, 60_000)
afterAll(() => undefined)

const PAGE = `<!doctype html><html><body><h1>Painel</h1><ul id="jobs"></ul><p id="saudacao"></p><script>
  vvpost.call('saudar', { nome: 'Ana' }).then((r) => { document.getElementById('saudacao').textContent = r.texto })
  vvpost.request({ method: 'GET', url: '/jobs' }).then((res) => {
    for (const j of res.json()) {
      const li = document.createElement('li'); li.textContent = j.nome + ': ' + j.estado; document.getElementById('jobs').appendChild(li)
    }
  })
  document.body.style.background = getComputedStyle(document.documentElement).getPropertyValue('--vvpost-surface')
</script></body></html>`

const pageManifest = manifest({
  contributes: { nodes: [{ type: 'acme.greet', title: 'Greet' }], pages: [{ id: 'painel', title: 'Painel', file: 'ui/painel.html', connector: 'acme', explorer: { title: 'Acme' } }] }
})
const PAGE_CODE = `module.exports = {
  nodes: { 'acme.greet': { run: () => 'Olá' } },
  pages: {
    painel: {
      async call(ctx) {
        if (ctx.method === 'explorer') {
          const res = await ctx.http.send({ method: 'GET', url: '/jobs' })
          return { items: res.json().map((j) => ({ id: j.nome, label: j.nome })) }
        }
        return { texto: 'Olá, ' + ctx.params.nome }
      }
    }
  }
}
`

describe('vvpost plugin dev: o que cada página desenhou', () => {
  it('abre a página com a ponte do app: vvpost.call no processo do plugin, vvpost.request pelo --responses, o explorer e a captura', async ({ skip }) => {
    if (!browserReady) skip()
    write('plugin/vvpost-plugin.json', pageManifest)
    write('plugin/index.js', PAGE_CODE)
    write('plugin/ui/painel.html', PAGE)
    write('respostas.json', { 'GET /jobs': { body: [{ nome: 'job-1', estado: 'rodando' }] } })
    const r = io()
    expect(await main(['plugin', 'dev', '.', '--once', '--json', '-', '--responses', '../respostas.json', '--capture', '../capturas'], r.value)).toBe(0)
    const [round] = r.rounds()
    const page = round!.pages[0]!
    expect(page).toMatchObject({ id: 'painel', ok: true })
    expect(page.render!.text).toContain('Painel')
    expect(page.render!.text).toContain('Olá, Ana')
    expect(page.render!.text).toContain('job-1: rodando')
    expect(page.render!.calls.map((c) => `${c.op} ${c.method}${c.url ? ` ${c.url}` : ''} ${c.ok}`).sort()).toEqual(['call saudar true', 'request GET /jobs true'])
    expect(page.calls!['explorer']).toEqual({ ok: true, value: { items: [{ id: 'job-1', label: 'job-1' }] } })
    expect(page.render!.screenshot).toBe(join(tmp, 'capturas', 'painel-1.png'))
    expect(existsSync(page.render!.screenshot!)).toBe(true)
  }, 60_000)

  it('o erro sem tratamento da página e a chamada sem resposta voltam no JSON, e a rodada falha', async ({ skip }) => {
    if (!browserReady) skip()
    write('plugin/vvpost-plugin.json', pageManifest)
    write('plugin/index.js', PAGE_CODE)
    write('plugin/ui/painel.html', `<!doctype html><body><p>antes</p><script>
      vvpost.request({ method: 'GET', url: '/sem-resposta' }).catch((e) => { document.body.dataset.code = e.code; console.warn('falhou: ' + e.code) })
      setTimeout(() => { null.quebra }, 10)
    </script></body>`)
    const r = io()
    expect(await main(['plugin', 'dev', '.', '--once', '--json', '-'], r.value)).toBe(1)
    const page = r.rounds()[0]!.pages[0]!
    expect(page.ok).toBe(false)
    expect(page.render!.errors.join('\n')).toMatch(/null|quebra/)
    expect(page.render!.calls).toEqual([expect.objectContaining({ op: 'request', url: '/sem-resposta', ok: false, code: 'DEV_NO_RESPONSE' })])
    expect(page.render!.console.map((c) => c.text)).toContain('falhou: DEV_NO_RESPONSE')
    // O explorer pediu /jobs sem resposta: o erro do plugin aparece no método.
    expect(page.calls!['explorer']!.ok).toBe(false)
  }, 60_000)
})
