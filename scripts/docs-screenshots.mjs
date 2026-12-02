#!/usr/bin/env node
// Capturas da documentação a partir do app real (build de produção em out/): abre o projeto de
// demonstração (examples/demo-workspace, ou o -en em inglês) contra a API de mentira, passa pelas telas que as docs
// mostram e grava cada uma em docs/assets/screenshots, em 1280x800. Só dados fictícios do projeto
// de demonstração; o único segredo é o demo-secret de Development, que nunca aparece na tela.
// Uso: npm run build && node scripts/docs-screenshots.mjs [nome...]   (Linux sem display: xvfb-run -a)
// Com nomes, grava só essas capturas (ex.: workspace novo). VVPOST_SHOTS_DIR troca a pasta de saída,
// VVPOST_SHOTS_SIZE o tamanho lógico (padrão 1280x800) e VVPOST_SHOTS_SCALE a densidade (padrão 1);
// o site usa 1440x900 em 2x. VVPOST_LOCALE=en tira as capturas com a interface em inglês, em
// docs/assets/screenshots/en (as dos docs em inglês); sem ela, em português, na pasta de sempre.
import { spawn } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'
import { demoServer } from './demo-server.mjs'
import { demoWorkspace, setExplorer, uiText } from './e2e-helpers.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const electronBin = createRequire(import.meta.url)('electron')
const locale = process.env.VVPOST_LOCALE === 'en' ? 'en' : 'pt-BR'
const L = await uiText(locale)
/** Um padrão por idioma, para os textos com número ou nome no meio. */
const R = (pt, en) => (locale === 'en' ? en : pt)
const D = demoWorkspace(locale)
const out = process.env.VVPOST_SHOTS_DIR ?? join(root, 'docs/assets/screenshots', locale === 'en' ? 'en' : '')
const [width, height] = (process.env.VVPOST_SHOTS_SIZE ?? '1280x800').split('x').map(Number)
const scale = process.env.VVPOST_SHOTS_SCALE ?? '1'
mkdirSync(out, { recursive: true })
const only = new Set(process.argv.slice(2))

const server = demoServer()
// Na porta de sempre do projeto de demonstração (4010), para as URLs saírem como no guia.
await new Promise((r) => server.once('error', () => server.listen(0, '127.0.0.1', r)).listen(4010, '127.0.0.1', r))
const origin = `http://127.0.0.1:${server.address().port}`

const workspace = join(mkdtempSync(join(tmpdir(), 'vvpost-shots-')), 'acme-payments')
cpSync(D.dir, workspace, { recursive: true })
for (const env of ['dev', 'staging']) {
  const file = join(workspace, `environments/${env}.env.json`)
  writeFileSync(file, readFileSync(file, 'utf8').replace('http://127.0.0.1:4010', origin))
}
mkdirSync(join(workspace, '.vvpost'))
writeFileSync(join(workspace, '.vvpost/secrets.local.json'), JSON.stringify({ 'env.dev': { CLIENT_SECRET: 'demo-secret' } }))
const userData = mkdtempSync(join(tmpdir(), 'vvpost-shots-data-'))
writeFileSync(join(userData, 'workspace.json'), JSON.stringify({ dir: workspace }))


/** O agente: o vvpost-mcp do build por stdio, gravando as execuções no histórico da janela das capturas. */
function mcpAgent() {
  const child = spawn(process.execPath, [join(root, 'out/main/mcp.js'), '--workspace', workspace], {
    env: { ...process.env, VVPOST_HISTORY_DB: join(userData, 'vvpost.db'), VVPOST_VAULT_DIR: join(userData, 'vault'), VVPOST_LOCALE: locale },
    stdio: ['pipe', 'pipe', 'pipe']
  })
  let buf = ''
  let err = ''
  let id = 0
  const waiting = new Map()
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk) => {
    buf += chunk
    let i
    while ((i = buf.indexOf('\n')) !== -1) {
      const msg = JSON.parse(buf.slice(0, i))
      buf = buf.slice(i + 1)
      waiting.get(msg.id)?.(msg)
      waiting.delete(msg.id)
    }
  })
  child.stderr.on('data', (c) => (err += c))
  return {
    request(method, params) {
      const msgId = ++id
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: msgId, method, params })}\n`)
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`MCP sem resposta para ${method}: ${err}`)), 30_000)
        waiting.set(msgId, (msg) => (clearTimeout(timer), resolve(msg)))
      })
    },
    close() {
      child.stdin.end()
      return new Promise((resolve) => child.once('exit', resolve))
    }
  }
}

const app = await _electron.launch({
  executablePath: electronBin,
  args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--force-device-scale-factor=${scale}`, `--user-data-dir=${userData}`, root],
  env: { ...process.env, VVPOST_MCP_PORT: '0', VVPOST_LOCALE: locale }
})
try {
  const win = await app.firstWindow()
  await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [width, height])
  const nav = win.getByRole('navigation', { name: L('Módulos'), exact: true })
  await nav.waitFor()
  const panel = win.locator('main > div:not([hidden])')
  const bar = win.getByRole('tablist', { name: L('Abas do workspace') })
  const tree = win.getByRole('tree', { name: L('Arquivos do projeto') })
  const module = (name) => nav.getByRole('button', { name, exact: true }).click()
  const settle = (ms = 600) => win.waitForTimeout(ms)
  const shot = async (name, fn) => {
    if (only.size && !only.has(name)) return
    await fn()
    await settle()
    // A captura vem do Electron, com a janela inteira (barra de título incluída).
    const png = await app.evaluate(async ({ BrowserWindow }) =>
      (await BrowserWindow.getAllWindows()[0].webContents.capturePage()).toPNG().toString('base64')
    )
    writeFileSync(join(out, `${name}.png`), Buffer.from(png, 'base64'))
    console.log(join(out, `${name}.png`))
  }
  const noExplorer = () => setExplorer(win, false, L)
  const explorer = () => setExplorer(win, true, L)
  const openFile = async (name) => {
    await explorer()
    await tree.getByRole('button', { name, exact: true }).click()
    await bar.getByRole('tab', { name, exact: true }).waitFor()
  }
  const expand = async (name) => {
    const item = tree.getByRole('treeitem').filter({ hasText: name })
    if (await item.getByRole('button', { name: L('Expandir') }).count()) await item.getByRole('button', { name: L('Expandir') }).click()
  }

  // Workspace: explorador, abas por tipo e um .md como documentação viva, lado a lado.
  await shot('workspace', async () => {
    await openFile(D.guide)
    await panel.getByText(L('Lado a lado')).click()
    await panel.locator('.monaco-editor').waitFor()
    await panel.getByRole('heading', { name: /POST \/charges/ }).first().waitFor()
  })

  await shot('documento-md', async () => {
    await openFile(D.project)
    await panel.getByText(L('Prévia viva')).click()
    await panel.locator('svg[id^="mermaid"], .mermaid svg, svg[aria-roledescription]').first().waitFor({ timeout: 30_000 })
  })

  await shot('novo', async () => {
    await win.keyboard.press('Control+Shift+N')
    await win.getByRole('dialog', { name: L('Novo') }).waitFor()
  })
  await win.keyboard.press('Escape')

  await shot('diagrama', async () => {
    await openFile(D.diagram)
    await panel.getByText(R(/^Prévia ao vivo/, /^Live preview/)).waitFor()
    await panel.locator('svg').first().waitFor()
  })

  // Vista Visual do mesmo diagrama: colunas e mensagens para arrastar; volta à Prévia depois.
  await shot('diagrama-visual', async () => {
    await openFile(D.diagram)
    await panel.getByRole('radio', { name: L('Visual'), exact: true }).click()
    await panel.getByTestId('visual-message-0').waitFor()
    await panel.getByTestId('visual-message-2').click()
  })
  if (!only.size || only.has('diagrama-visual')) await panel.getByRole('radio', { name: L('Prévia'), exact: true }).click()

  await shot('endpoint', async () => {
    await explorer()
    await expand('Payments Service v1')
    await tree.getByRole('button', { name: new RegExp(D.createCharge) }).click()
    await bar.getByRole('tab', { name: D.createCharge, exact: true }).waitFor()
    await panel.getByRole('button', { name: R(/^Enviar/, /^Send/) }).first().click()
    await panel.locator('text=201 Created >> visible=true').first().waitFor()
  })

  await shot('documentacao-editor', async () => {
    await module(L('Documentação'))
    await panel.getByRole('radio', { name: L('Editor'), exact: true }).click()
    const editor = panel.getByRole('region', { name: L('Editor da documentação do projeto') })
    await editor.getByText(L('Lado a lado'), { exact: true }).click()
    await editor.locator('[data-testid="pdf-pages"] canvas').nth(1).waitFor({ timeout: 60_000 })
  })

  await shot('documentacao', async () => {
    await module(L('Documentação'))
    await panel.getByRole('radio', { name: L('Visualizar'), exact: true }).click()
    await panel.getByRole('region', { name: L('Documentação gerada') }).waitFor()
  })

  await shot('catalogo', async () => {
    await noExplorer()
    await module(L('Catálogo'))
    await panel.getByRole('button', { name: /Payments Service v1/ }).first().click()
  })

  // Requisição: o cliente HTTP com a herança do conector, o corpo pelo formulário do schema e a
  // mesma requisição como fluxo (Simples | Canvas).
  await shot('quick-request', async () => {
    await module('Quick Request')
    // O app abre sem aba: a requisição nasce do Ctrl+N.
    await win.keyboard.press('Control+n')
    await bar.getByRole('tab', { name: L('Nova requisição'), exact: true }).click()
    await panel.locator(`select[aria-label="${L('Conector')}"]`).selectOption('connector.payments.v1')
    await panel.locator('select[aria-label="Endpoint"]').selectOption('create_charge')
    await panel.getByRole('button', { name: L('Enviar') }).first().click()
    await panel.locator('text=201 >> visible=true').first().waitFor()
  })

  await shot('formulario', async () => {
    await panel.getByRole('tab', { name: /^Body/ }).first().click()
    await panel.getByRole('radiogroup', { name: L('Edição do corpo') }).getByRole('radio', { name: L('Formulário') }).click()
    await panel.getByLabel(L('Formulário do corpo')).waitFor()
  })

  await shot('requisicao-fluxo', async () => {
    await explorer()
    await tree.getByRole('button', { name: D.pixFlow }).click()
    await panel.getByText(R(`Antes: ${D.pixCustomer}`, `Before: ${D.pixCustomer}`)).first().waitFor()
    await noExplorer()
    await panel.getByRole('button', { name: L('Enviar') }).first().click()
    // A aba da requisição anterior continua montada (escondida): espera o 201 visível.
    await panel.locator('text=201 Created >> visible=true').first().waitFor()
  })

  await shot('requisicao-canvas', async () => {
    await panel.getByRole('radiogroup', { name: L('Visão do documento') }).getByRole('radio', { name: 'Canvas' }).click()
    await panel.getByTestId(`flow-node-${D.pixCharge}`).waitFor()
  })

  await shot('cenarios', async () => {
    await module(L('Cenários de teste'))
    await panel.locator(`select[aria-label="${L('Conector')}"]`).selectOption('connector.payments.v1')
    await panel.getByRole('button', { name: R(/^Rodar \d+ cenários/, /^Run \d+ scenarios/) }).click()
    await settle(1500)
    // A célula da falha: o inspector mostra o esperado, o recebido e o corpo da resposta.
    await panel.getByRole('button', { name: R(`${D.failingScenario} em Development`, `${D.failingScenario} in Development`) }).click()
  })

  await shot('flow-studio', async () => {
    await module('Flow Studio')
    await panel.getByRole('button', { name: L('Esconder os endpoints do catálogo') }).click().catch(() => {})
    await settle(300)
    await panel.locator('.react-flow__controls-fitview').click().catch(() => {})
    await panel.getByRole('button', { name: R(/Rodar fluxo/, /Run flow/) }).click()
    await settle(1500)
    await panel.getByTestId('flow-node-Charge').click().catch(() => {})
  })

  // Importar: a revisão de uma spec OpenAPI antes de gravar (nada é gravado aqui).
  await shot('importar', async () => {
    const spec = join(root, 'test/fixtures/openapi/petstore.openapi.yaml')
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
    }, spec)
    await module(L('Importar e exportar'))
    await win.getByRole('button', { name: L('Escolher arquivos…') }).click()
    await win.getByLabel(L('Resumo da importação')).waitFor()
    await win.getByRole('tree', { name: L('Conectores do import') }).getByText('/pets/{petId}/photo', { exact: true }).click().catch(() => {})
  })

  await shot('mcp', async () => {
    await module(L('MCP & IA'))
  })

  await shot('historico', async () => {
    await module(L('Histórico'))
    await panel.getByText(R('Cenários de Payments Service v1', 'Payments Service v1 scenarios')).first().click()
  })

  // O agente pelo MCP (o vvpost-mcp por stdio, no mesmo workspace e no histórico desta janela): a execução dele
  // aparece no app e a mudança de destino que ele faz espera a sua aprovação.
  if (!only.size || ['agente-execucao', 'agente-lote', 'aprovacao-ia'].some((n) => only.has(n))) {
    const agent = mcpAgent()
    try {
      await agent.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'docs', version: '1' } })
      const tool = async (name, args = {}) => {
        const res = await agent.request('tools/call', { name, arguments: args })
        if (res.result?.isError) throw new Error(`${name}: ${res.result.content[0].text}`)
        return res
      }
      // O log do agente recolhe sozinho uns segundos depois da última chamada: as capturas o abrem de novo.
      const openLog = async () => {
        const show = win.getByRole('button', { name: L('Mostrar o log do agente') })
        if (await show.isVisible().catch(() => false)) await show.click()
        await win.getByRole('status', { name: L('Atividade do agente pelo MCP') }).waitFor()
      }
      // Antes de rodar, o agente lê o que precisa, como numa sessão de verdade: as leituras aparecem no log.
      await tool('get_api_catalog')
      await tool('get_source', { kind: 'flow', id: 'flow.checkout' })
      await tool('find_references', { terms: ['create_charge'] })
      await shot('agente-execucao', async () => {
        await noExplorer()
        await module('Flow Studio')
        await panel.locator(`select[aria-label="${L('Fluxo')}"]`).selectOption('flow.checkout')
        await settle(300)
        await panel.locator('.react-flow__controls-fitview').click().catch(() => {})
        await tool('execute_flow', { flowId: 'flow.checkout', environmentId: 'env.dev' })
        await panel.getByText(R(/Execução do agente de IA pelo MCP/, /AI agent run through MCP/)).first().waitFor({ timeout: 15_000 })
        await openLog()
      })
      // Lote: uma massa de valores de cobrança numa chamada só, em paralelo; o resumo conta os status e o
      // where devolve só as recusadas, com os campos do select. A execução entra no Histórico como do agente.
      await shot('agente-lote', async () => {
        const valores = [150, 89.9, 12500, 40, 0, 230, 18000, 75, 990, -10, 310, 11000]
        const lote = await agent.request('tools/call', {
          name: 'execute_dry_run',
          arguments: {
            connectorId: 'connector.payments.v1',
            environmentIds: ['env.dev'],
            request: { endpointId: 'create_charge', overrides: { body: { amount: '{{valor}}', currency: 'BRL' } }, select: ['error', 'status'] },
            data: valores.map((v) => ({ valor: String(v) })),
            concurrency: 6,
            where: [{ target: 'status', operator: 'equals', expected: 402 }]
          }
        })
        if (lote.result?.isError) throw new Error(lote.result.content[0].text)
        await module(L('Histórico'))
        await panel.getByRole('radio', { name: L('Agente'), exact: true }).click().catch(() => {})
        await settle(800)
        await panel.getByText(/^(Lote do agente|Agent batch)/).first().click()
        await openLog()
      })
      await shot('aprovacao-ia', async () => {
        const edit = await agent.request('tools/call', {
          name: 'edit_project',
          arguments: { ops: [{ op: 'patchConnector', id: 'connector.payments.v1', set: { config: { baseUrl: 'https://sandbox.acme-payments.example' } } }] }
        })
        if (edit.result?.isError) throw new Error(edit.result.content[0].text)
        // A mudança de destino espera a revisão: o aviso fica preso no topo do log, com Ver detalhes e Aprovar.
        // (No Catálogo e no MCP & IA o aviso fica na própria tela; aqui, no Flow Studio, ele vai para o log.)
        await noExplorer()
        await module('Flow Studio')
        await win.getByRole('region', { name: L('Alterações da IA para revisar') }).waitFor({ timeout: 15_000 })
        await openLog()
        await settle(800)
      })
    } finally {
      await agent.close()
    }
  }
} finally {
  await app.close()
  server.close()
  rmSync(userData, { recursive: true, force: true })
  rmSync(dirname(workspace), { recursive: true, force: true })
}
