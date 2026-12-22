import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { t } from '../i18n'

/**
 * As CLIs que podem ser a central (docs/central.md): as instaladas nesta máquina, cada uma com o login dela. A central
 * roda a CLI aqui, na pasta do workspace, com o MCP do app; não usa o VVBuilder para isso. Com uma CLI só, ela é a
 * central; com várias, a pessoa escolhe no seletor do chat.
 */

export type CentralCliId = 'claude-code' | 'codex' | 'gemini' | 'opencode' | 'copilot' | 'relay'

export interface CentralCli {
  id: CentralCliId
  label: string
  /** O executável no PATH. */
  bin: string
  /** Os modelos do seletor; '' é o padrão da CLI. */
  models: { value: string; label: string }[]
  /** Os esforços do seletor; '' é o padrão da CLI. */
  efforts: string[]
  /**
   * O que a sessão da CLI aceita (aprendizados do Claude Code, C2): receber a mensagem no meio do turno, na mesma sessão
   * (entrada em fluxo), e interromper a resposta sem matar a sessão. Sem a primeira, a tela diz que a mensagem espera o
   * turno; sem a segunda, Parar mata o processo e a próxima mensagem retoma a sessão.
   */
  midTurn: boolean
  softInterrupt: boolean
  /**
   * Os argumentos que abrem a CLI no modo ACP (Agent Client Protocol, central/acp.ts): a central fala JSON-RPC com ela
   * pela entrada e pela saída, com o MCP do app por HTTP. Sem ele, a CLI tem linha de comando própria (adapters.ts).
   */
  acp?: string[]
}

const DEFAULT = (): { value: string; label: string } => ({ value: '', label: t('Padrão da CLI') })

export const CENTRAL_CLIS: readonly CentralCli[] = [
  {
    id: 'claude-code',
    label: 'Claude Code', // i18n-ignore
    bin: 'claude',
    models: [
      { value: 'fable', label: 'Fable' }, // i18n-ignore
      { value: 'opus', label: 'Opus' }, // i18n-ignore
      { value: 'sonnet', label: 'Sonnet' }, // i18n-ignore
      { value: 'haiku', label: 'Haiku' } // i18n-ignore
    ],
    efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
    midTurn: true,
    softInterrupt: true
  },
  { id: 'codex', label: 'Codex', bin: 'codex', models: [], efforts: ['low', 'medium', 'high', 'xhigh'], midTurn: false, softInterrupt: false }, // i18n-ignore
  // Pelo ACP: a sessão fica de pé entre as mensagens, a do meio do turno espera o fim dele, e Parar manda o
  // session/cancel sem matar a sessão. O modelo vem da própria CLI (o padrão dela, ou o que ela lista na sessão).
  { id: 'gemini', label: 'Gemini CLI', bin: 'gemini', models: [], efforts: [], midTurn: false, softInterrupt: true, acp: ['--acp'] }, // i18n-ignore
  { id: 'opencode', label: 'OpenCode', bin: 'opencode', models: [], efforts: [], midTurn: false, softInterrupt: true, acp: ['acp'] }, // i18n-ignore
  { id: 'copilot', label: 'GitHub Copilot CLI', bin: 'copilot', models: [], efforts: [], midTurn: false, softInterrupt: true, acp: ['--acp', '--stdio'] } // i18n-ignore
]

/**
 * O agente do relay (relay/pedidos.ts): não roda aqui. A mensagem vira um pedido na fila, que o agente externo ligado ao
 * MCP do relay (um chat na nuvem, como o dots) pega e responde pelo próprio MCP. Só aparece no seletor com o túnel
 * ligado: sem túnel, o agente não alcança o VVPost. O modelo e o esforço vão no pedido; quem roda é o agente.
 */
export const RELAY_CLI: CentralCli = {
  id: 'relay',
  // O idioma vale na hora de mostrar, não na de carregar o módulo.
  get label() {
    return t('Agente do relay')
  },
  bin: '',
  models: CENTRAL_CLIS[0]!.models,
  efforts: CENTRAL_CLIS[0]!.efforts,
  midTurn: true,
  softInterrupt: false
}

export const cliById = (id: string | undefined): CentralCli | undefined => (id === RELAY_CLI.id ? RELAY_CLI : CENTRAL_CLIS.find((c) => c.id === id))

/** O modelo do config.toml do Codex, para o seletor mostrar o que a pessoa já usa. */
export function codexConfiguredModel(home = homedir()): string | null {
  const file = join(process.env['CODEX_HOME'] || join(home, '.codex'), 'config.toml')
  if (!existsSync(file)) return null
  const m = /^\s*model\s*=\s*"([^"]{1,80})"/m.exec(readFileSync(file, 'utf8'))
  return m ? m[1]! : null
}

/** Os modelos do seletor de uma CLI: o padrão primeiro, depois os conhecidos. */
export function modelChoices(cli: CentralCli): { value: string; label: string }[] {
  const extra = cli.id === 'codex' ? codexConfiguredModel() : null
  return [DEFAULT(), ...cli.models, ...(extra ? [{ value: extra, label: extra }] : [])]
}

export type RunVersion = (bin: string) => Promise<boolean>

/** A CLI responde ao --version? No Windows as CLIs do npm são .cmd e precisam do shell. */
export const runVersion: RunVersion = (bin) =>
  new Promise((resolve) => {
    const child = spawn(bin, ['--version'], { shell: process.platform === 'win32', stdio: 'ignore', windowsHide: true })
    const timer = setTimeout(() => {
      child.kill()
      resolve(false)
    }, 8000)
    child.on('error', () => {
      clearTimeout(timer)
      resolve(false)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve(code === 0)
    })
  })

let cache: { at: number; found: CentralCli[] } | null = null
const CACHE_MS = 60_000

/** As CLIs instaladas, relidas a cada minuto (instalar uma com o app aberto aparece sem reiniciar). */
export async function detectCentralClis(run: RunVersion = runVersion, now = Date.now()): Promise<CentralCli[]> {
  if (cache && run === runVersion && now - cache.at < CACHE_MS) return cache.found
  const ok = await Promise.all(CENTRAL_CLIS.map((c) => run(c.bin)))
  const found = CENTRAL_CLIS.filter((_, i) => ok[i])
  if (run === runVersion) cache = { at: now, found }
  return found
}

/** A CLI da central: a escolhida, se ainda está instalada; senão a primeira achada (com uma só, sempre ela). */
export function pickCli(found: readonly CentralCli[], chosen: string | undefined): CentralCli | undefined {
  return found.find((c) => c.id === chosen) ?? found[0]
}
