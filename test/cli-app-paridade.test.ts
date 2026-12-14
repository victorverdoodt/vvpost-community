import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CLI_APP_PARITY } from '../src/shared/cli-app-parity'
import { CLI_MCP_PARITY } from '../src/main/mcp/cli-tool'

// O core é um só para o terminal, o MCP e a interface (decisão do Victor, 07/12): todo comando do vvpost tem o caminho
// no app, ou o porquê de ficar no terminal. Comando novo do CLI sem entrada falha aqui, como no cli-mcp-paridade.

const ROOT = join(__dirname, '..')

/** Os métodos da ponte do preload (src/preload/index.ts): o que a tela pode chamar. */
function bridgeMethods(): Set<string> {
  const text = readFileSync(join(ROOT, 'src/preload/index.ts'), 'utf8')
  return new Set([...text.matchAll(/^ {2}([a-zA-Z]+): /gm)].map((m) => m[1]!))
}

/** O texto de todas as telas, para conferir que alguém chama cada método. */
function rendererText(): string {
  const out: string[] = []
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name)
      if (statSync(path).isDirectory()) walk(path)
      else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(readFileSync(path, 'utf8'))
    }
  }
  walk(join(ROOT, 'src/renderer/src'))
  return out.join('\n')
}

describe('paridade entre o CLI e o app', () => {
  it('todo comando do CLI tem caminho no app ou o motivo de ficar no terminal', () => {
    // A lista de comandos é a mesma do mapa do MCP, que o cli-mcp-paridade confere contra o despachante do CLI.
    const commands = Object.keys(CLI_MCP_PARITY).sort()
    expect(commands.filter((c) => !(c in CLI_APP_PARITY)), 'comando do CLI sem caminho no app: faça a tela e ponha em CLI_APP_PARITY').toEqual([])
    expect(Object.keys(CLI_APP_PARITY).filter((c) => !commands.includes(c)), 'entrada do mapa sem comando no CLI').toEqual([])
  })

  it('os métodos do mapa existem na ponte e alguma tela os chama', () => {
    const bridge = bridgeMethods()
    const screens = rendererText()
    for (const [command, entry] of Object.entries(CLI_APP_PARITY)) {
      if (!('app' in entry)) continue
      for (const method of entry.app) {
        expect(bridge.has(method), `${command} → ${method} não está no preload`).toBe(true)
        expect(new RegExp(`window\\.vvpost\\s*\\.${method}\\b`).test(screens), `${command} → nenhuma tela chama window.vvpost.${method}`).toBe(true)
      }
    }
  })

  it('o que fica no terminal diz por quê, e é pouco', () => {
    const terminal = Object.entries(CLI_APP_PARITY).filter(([, e]) => 'terminal' in e)
    for (const [command, entry] of terminal) expect(('terminal' in entry && entry.terminal.length) || 0, command).toBeGreaterThan(20)
    expect(terminal.map(([c]) => c).sort()).toEqual(['plugin', 'release', 'secrets engine-token'])
  })
})
