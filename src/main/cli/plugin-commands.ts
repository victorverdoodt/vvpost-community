import { existsSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { defaultUserDataDir, pluginLocations } from '@vvpost/core/paths'
import { commandOutputText, commandUsage, parseCommandArgv, RESERVED_NAMESPACES, type PluginCommandEntry } from '@vvpost/core/plugins/commands'
import { enclosingProjectDir, projectDir } from '@vvpost/core/projects'
import { t } from '../i18n'
import { CommandError } from '../plugin-commands'
import { workspaceFor } from './call'
import type { Io } from './index'

/**
 * `vvpost <namespace> <comando>`: os comandos que os plugins ligados acrescentam (contributes.commands). O despacho da
 * CLI só chega aqui com um primeiro nome que não é comando do VVPost, então o gerenciador de plugins não pesa na partida
 * dos outros comandos. Devolve null quando nenhum plugin ligado usa o nome: o "comando desconhecido" de sempre.
 */
export async function pluginNamespaceCommand(argv: string[], io: Io): Promise<number | null> {
  const namespace = argv[0]
  if (!namespace || namespace.startsWith('-') || RESERVED_NAMESPACES.has(namespace)) return null
  if (io.env['VVPOST_NO_PLUGINS'] === '1' || !io.appDir) return null
  const [{ PluginManager }, { VVPOST_VERSION }] = await Promise.all([import('@vvpost/core/plugins/manager'), import('../version')])
  const manager = new PluginManager(pluginLocations(io.appDir, defaultUserDataDir(io.env), VVPOST_VERSION))
  try {
    const entries = (await manager.commands()).filter((e) => e.namespace === namespace)
    if (!entries.length) return null
    return await runFromArgv(entries, argv.slice(1), io, manager)
  } finally {
    await manager.shutdown()
  }
}

interface Globals {
  workspace?: string
  project?: string
  env?: string
  json: boolean
  yes: boolean
  help: boolean
}

/** As opções que valem em todo comando de plugin; o resto fica para os argumentos do comando. */
function splitGlobals(argv: readonly string[]): { globals: Globals; rest: string[] } {
  const globals: Globals = { json: false, yes: false, help: false }
  const rest: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]!
    const [flag, inline] = token.startsWith('--') && token.includes('=') ? [token.slice(0, token.indexOf('=')), token.slice(token.indexOf('=') + 1)] : [token, undefined]
    if (flag === '--help' || flag === '-h') globals.help = true
    else if (flag === '--yes' || flag === '-y') globals.yes = true
    else if (flag === '--json') {
      globals.json = true
      if (inline === undefined && argv[i + 1] === '-') i++
    } else if (flag === '--workspace' || flag === '--project' || flag === '--env') {
      const value = inline ?? argv[++i]
      if (value === undefined) throw new CommandError(t('{flag} precisa de um valor', { flag }), 'USAGE')
      globals[flag.slice(2) as 'workspace' | 'project' | 'env'] = value
    } else rest.push(token)
  }
  return { globals, rest }
}

function namespaceHelp(entries: PluginCommandEntry[]): string {
  const first = entries[0]!
  const width = Math.max(...entries.map((e) => e.command.name.length))
  const lines = entries.map((e) => `  ${e.command.name.padEnd(width)}  ${e.command.description.split('\n')[0]}${e.command.access === 'person' ? t(' (só pela pessoa)') : ''}`)
  return [
    t('vvpost {namespace}: comandos do plugin {plugin} {version}', { namespace: first.namespace, plugin: first.pluginName, version: first.version }),
    '',
    t('Uso: vvpost {namespace} <comando> [argumentos] [opções]', { namespace: first.namespace }),
    '',
    t('Comandos:'),
    ...lines,
    '',
    t('Opções de todo comando:'),
    ...(first.connector ? [t('  --env <id>          Ambiente do conector {connector} (padrão: o único que não é protegido)', { connector: first.connector })] : []),
    t('  --workspace <pasta> Pasta do workspace (padrão: a atual; ou VVPOST_WORKSPACE)'),
    t('  --project <id>      Projeto do workspace (ou VVPOST_PROJECT)'),
    t('  --json              A resposta do plugin em JSON'),
    t('  --yes               Não pergunta antes de um comando destrutivo'),
    '',
    t('vvpost {namespace} <comando> --help mostra os argumentos.', { namespace: first.namespace }),
    ''
  ].join('\n')
}

function commandHelp(entry: PluginCommandEntry): string {
  const args = entry.command.args ?? []
  return [
    commandUsage(entry.namespace, entry.command),
    '',
    entry.command.description,
    ...(args.length ? ['', t('Argumentos:'), ...args.map((a) => `  ${a.positional ? `<${a.name}>` : `--${a.name}`}  ${a.type}${a.required ? t(', obrigatório') : ''}${a.enum ? ` (${a.enum.join(', ')})` : ''}${a.description ? `: ${a.description}` : ''}`)] : []),
    '',
    entry.command.access === 'person'
      ? t('Só pela pessoa: não vira ferramenta do MCP.')
      : entry.command.access === 'destructive'
        ? t('Destrutivo: pergunta antes (--yes pula). No MCP, o cliente do agente pede confirmação.')
        : '',
    ''
  ].join('\n')
}

async function runFromArgv(entries: PluginCommandEntry[], argv: string[], io: Io, manager: import('../plugin-commands').CommandInvoker): Promise<number> {
  const namespace = entries[0]!.namespace
  const fail = (message: string, code = 2) => {
    io.stderr(`vvpost ${namespace}: ${message}\n`)
    return code
  }
  let split: ReturnType<typeof splitGlobals>
  try {
    split = splitGlobals(argv)
  } catch (err) {
    return fail((err as Error).message)
  }
  const { globals, rest } = split
  const name = rest[0]
  if (!name) {
    io.stdout(namespaceHelp(entries))
    return 0
  }
  const entry = entries.find((e) => e.command.name === name)
  if (!entry) return fail(t('comando desconhecido "{name}" (use {names})', { name, names: entries.map((e) => e.command.name).join(', ') }))
  if (globals.help) {
    io.stdout(commandHelp(entry))
    return 0
  }
  let args: Record<string, unknown>
  try {
    args = parseCommandArgv(entry.command, rest.slice(1))
  } catch (err) {
    return fail(`${(err as Error).message}\n${t('uso')}: ${commandUsage(namespace, entry.command)}`)
  }
  if (entry.command.access === 'destructive' && !globals.yes) {
    const answer = io.confirm ? await io.confirm(t('Rodar vvpost {namespace} {name}?', { namespace, name })) : null
    if (answer === null) return fail(t('{name} é destrutivo: confirme com --yes', { name }))
    if (!answer) return fail(t('cancelado'), 130)
  }

  const [{ loadWorkspace }, { createAuthEngine }, { createHttpDispatcher }, { createSecretSanitizer }, { protectWorkspace }, { runPluginCommand }] = await Promise.all([
    import('@vvpost/core/connectors/workspace'),
    import('@vvpost/core/connectors/auth'),
    import('@vvpost/core/http/dispatcher'),
    import('@vvpost/core/sanitizer'),
    import('@vvpost/core/protect'),
    import('../plugin-commands')
  ])
  const sanitizer = createSecretSanitizer()
  let workspace
  try {
    const folder = resolve(io.cwd, globals.workspace ?? io.env['VVPOST_WORKSPACE'] ?? '.')
    if (!existsSync(folder) || !statSync(folder).isDirectory()) throw new Error(t('workspace não encontrado: {folder}', { folder }))
    const projectId = globals.project ?? io.env['VVPOST_PROJECT']
    const found = workspaceFor(folder)
    workspace = await loadWorkspace(projectId ? projectDir(enclosingProjectDir(found) ?? found, projectId) : (enclosingProjectDir(found) ?? found))
    protectWorkspace(sanitizer, workspace)
  } catch (err) {
    return fail((err as Error).message)
  }
  const http: Parameters<typeof runPluginCommand>[0]['http'] & { close?: () => Promise<void> } = io.http ?? createHttpDispatcher({}, { proxy: { mode: 'env' } })
  try {
    const value = await runPluginCommand({
      invoker: manager,
      entry,
      args,
      workspace,
      auth: createAuthEngine(),
      http,
      ...(globals.env !== undefined && { environment: globals.env }),
      ...(io.signal && { signal: io.signal })
    })
    const text = globals.json ? JSON.stringify(value ?? null, null, 2) : commandOutputText(value)
    io.stdout(sanitizer.text(text.endsWith('\n') ? text : `${text}\n`))
    return 0
  } catch (err) {
    const e = err as Error & { code?: string; hint?: string }
    const message = sanitizer.text(e.message) + (e.hint ? `\n${t('dica')}: ${e.hint}` : '')
    if (err instanceof CommandError) return fail(message, err.code === 'POLICY_DENIED' ? 3 : 2)
    return fail(message, 1)
  } finally {
    await http.close?.()
  }
}
