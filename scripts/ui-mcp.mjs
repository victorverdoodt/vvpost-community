#!/usr/bin/env node
// MCP de UI do VVPost: um servidor MCP (stdio) para um agente dirigir o app de verdade e os plugins sem tela e sem o
// mouse do sistema: abrir sessões isoladas (várias em paralelo), ler a tela pela árvore de acessibilidade, clicar,
// digitar, capturar imagens e ler os erros. Ferramenta de desenvolvimento e de teste: não vai no instalador.
//
//   npm run build && npm run mcp:ui
//
// Registro num cliente MCP (o .mcp.json do repositório já faz isto para o Claude Code):
//   { "mcpServers": { "vvpost-ui": { "command": "node", "args": ["scripts/ui-mcp.mjs"] } } }
//
// Variáveis: VVPOST_UI_MCP_MAX (sessões ao mesmo tempo, padrão 8) e VVPOST_UI_MCP_OUT (pasta das capturas).
import { closeAll } from './ui-mcp/sessions.mjs'
import { callTool, TOOLS } from './ui-mcp/tools.mjs'

const LEGACY_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const MODERN_VERSIONS = ['2026-07-28']
const VERSION_META = 'io.modelcontextprotocol/protocolVersion'
const SERVER_INFO = { name: 'vvpost-ui', version: '1.0.0' }
const capabilities = { tools: {} }
const INSTRUCTIONS =
  'Dirige o VVPost de verdade (e as páginas de plugin) sem tela e sem o mouse do sistema. ui_open abre uma sessão isolada ' +
  '(várias em paralelo); ui_snapshot lê a tela e dá um ref por elemento; ui_click, ui_fill e ui_press agem pelo ref; ' +
  'ui_screenshot confere o visual; ui_logs mostra os erros; ui_close no fim. Os refs valem até o próximo ui_snapshot.'

const ok = (id, result) => ({ jsonrpc: '2.0', id, result })
const fail = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } })

async function handle(message) {
  const { id, method } = message
  const params = message.params && typeof message.params === 'object' ? message.params : {}
  // Notificação (sem id): nada a responder.
  if (id === undefined || id === null) return null
  // Era moderna do MCP (a versão vem em _meta a cada pedido): o resultado leva resultType.
  const modern = typeof params._meta?.[VERSION_META] === 'string'
  const done = (result) => ok(id, modern ? { resultType: 'complete', ...result } : result)
  switch (method) {
    case 'initialize': {
      const asked = String(params.protocolVersion ?? '')
      return ok(id, { protocolVersion: LEGACY_VERSIONS.includes(asked) ? asked : LEGACY_VERSIONS[0], capabilities, serverInfo: SERVER_INFO, instructions: INSTRUCTIONS })
    }
    case 'server/discover':
      return done({ supportedVersions: [...MODERN_VERSIONS, ...LEGACY_VERSIONS], capabilities, instructions: INSTRUCTIONS, ttlMs: 60_000, cacheScope: 'private' })
    case 'ping':
      return done({})
    case 'tools/list':
      return done({ tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) })
    case 'tools/call':
      return done(await callTool(String(params.name ?? ''), params.arguments))
    default:
      return fail(id, -32601, `método desconhecido: ${method}`)
  }
}

let buffer = ''
const running = new Set()
const write = (payload) => payload && process.stdout.write(`${JSON.stringify(payload)}\n`)

process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk) => {
  buffer += chunk
  let newline
  while ((newline = buffer.indexOf('\n')) !== -1) {
    const line = buffer.slice(0, newline).trim()
    buffer = buffer.slice(newline + 1)
    if (!line) continue
    let message
    try {
      message = JSON.parse(line)
    } catch {
      write(fail(null, -32700, 'JSON inválido'))
      continue
    }
    // Cada pedido anda sem segurar os outros: é o que deixa as sessões trabalharem em paralelo.
    const job = handle(message)
      .then(write, (err) => write(fail(message.id ?? null, -32603, String(err?.message ?? err))))
      .finally(() => running.delete(job))
    running.add(job)
  }
})

let ending = false
async function end() {
  if (ending) return
  ending = true
  await Promise.allSettled([...running])
  await closeAll()
  process.exit(0)
}
process.stdin.on('end', end)
process.stdin.on('close', end)
process.on('SIGINT', end)
process.on('SIGTERM', end)
