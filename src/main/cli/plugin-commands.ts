import { existsSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { defaultUserDataDir, pluginLocations } from '@vvpost/core/paths'
import { commandOutputText, commandUsage, parseCommandArgv, RESERVED_NAMESPACES, type PluginCommandEntry } from '@vvpost/core/plugins/commands'
import type { PluginManager, PluginPageEntry } from '@vvpost/core/plugins/manager'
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
    // A página com containers do mesmo plugin ganha vvpost <namespace> containers (a aba Instalação, pelo terminal).
    const page = (await manager.pages()).find((p) => p.pluginId === entries[0]!.pluginId && p.containers)
    if (page && argv[1] === 'containers') return await runContainers(namespace, page, manager, argv.slice(2), io)
    return await runFromArgv(entries, argv.slice(1), io, manager, page)
  } finally {
    await manager.shutdown()
  }
}

/** A pasta do workspace (ou do projeto dele) que o comando usa: --workspace, VVPOST_WORKSPACE ou a atual. */
function workspaceDirFor(globals: Globals, io: Io): string {
  const folder = resolve(io.cwd, globals.workspace ?? io.env['VVPOST_WORKSPACE'] ?? '.')
  if (!existsSync(folder) || !statSync(folder).isDirectory()) throw new Error(t('workspace não encontrado: {folder}', { folder }))
  const projectId = globals.project ?? io.env['VVPOST_PROJECT']
  const found = workspaceFor(folder)
  return projectId ? projectDir(enclosingProjectDir(found) ?? found, projectId) : (enclosingProjectDir(found) ?? found)
}

/** vvpost <namespace> containers <op>: down pergunta antes (--yes pula); connect grava o conector da página no workspace. */
async function runContainers(namespace: string, page: PluginPageEntry, manager: PluginManager, argv: string[], io: Io): Promise<number> {
  const fail = (message: string, code = 2) => {
    io.stderr(`vvpost ${namespace} containers: ${message}\n`)
    return code
  }
  let split: ReturnType<typeof splitGlobals>
  try {
    split = splitGlobals(argv)
  } catch (err) {
    return fail((err as Error).message)
  }
  const { globals } = split
  let url: string | undefined
  const kitOptions: { source?: string; clear?: boolean; use?: string[] } = {}
  let agents = false
  const list = (v: string | undefined) => (v ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  const rest: string[] = []
  for (let i = 0; i < split.rest.length; i++) {
    const token = split.rest[i]!
    if (token === '--url') url = split.rest[++i]
    else if (token.startsWith('--url=')) url = token.slice(6)
    else if (token === '--source') kitOptions.source = split.rest[++i]
    else if (token.startsWith('--source=')) kitOptions.source = token.slice(9)
    else if (token === '--clear') kitOptions.clear = true
    else if (token === '--use') kitOptions.use = list(split.rest[++i])
    else if (token.startsWith('--use=')) kitOptions.use = list(token.slice(6))
    else if (token === '--none') kitOptions.use = []
    else if (token === '--agents') agents = true
    else rest.push(token)
  }
  const { containersHelp, containersCommand, CONTAINER_OPS } = await import('./plugin-containers')
  const op = rest[0]
  if (!op || globals.help) {
    io.stdout(containersHelp(namespace, page))
    return 0
  }
  if (!(CONTAINER_OPS as readonly string[]).includes(op)) return fail(t('operação desconhecida "{op}" (use {ops})', { op, ops: CONTAINER_OPS.join(', ') }))
  if (op === 'down' && !globals.yes) {
    const answer = io.confirm ? await io.confirm(t('Remover os contêineres de {project}? Os volumes ficam.', { project: page.containers!.project })) : null
    if (answer === null) return fail(t('{name} é destrutivo: confirme com --yes', { name: 'down' }))
    if (!answer) return fail(t('cancelado'), 130)
  }
  const deps = { userData: defaultUserDataDir(io.env), env: io.env, ...(page.containers?.kits && { pluginKits: await manager.kitsFor(page.pluginId) }), ...io.containers }
  if (op === 'kits') {
    try {
      return (await (await import('./plugin-containers')).kitsCommand(page, kitOptions, io, deps, globals.json)).code
    } catch (err) {
      return fail((err as Error).message, 1)
    }
  }
  if (op === 'login') {
    try {
      return (await (await import('./plugin-containers')).loginCommand(page, { ...(kitOptions.use && { use: kitOptions.use }), agents }, io, deps, globals.json)).code
    } catch (err) {
      return fail((err as Error).message, 1)
    }
  }
  if (op !== 'connect') {
    try {
      return (await containersCommand(page, async () => (await manager.pageCompose(page.pluginId, page.id)).compose, op, io, deps, globals.json)).code
    } catch (err) {
      return fail((err as Error).message, 1)
    }
  }
  if (!page.connector) return fail(t('A página {pageId} não declara connector: não há conector para criar.', { pageId: page.id }))
  const given = url?.trim().replace(/\/+$/, '')
  if (url !== undefined && !(given && /^https?:\/\/[^\s/?#]+(\/[^\s?#]*)?$/.test(given))) return fail(t('A URL precisa começar com http:// ou https://.'))
  try {
    const dir = workspaceDirFor(globals, io)
    const [{ loadWorkspace }, { saveConnector }, { saveConnectorInFormat }] = await Promise.all([
      import('@vvpost/core/connectors/workspace'),
      import('@vvpost/core/connectors/edit'),
      import('../project/save-connector')
    ])
    const existing = (await loadWorkspace(dir)).connectors.get(page.connector)
    let result: Record<string, unknown>
    if (existing) result = { connector: page.connector, created: false, baseUrl: existing.config?.baseUrl ?? null }
    else {
      const baseUrl = given ?? (await containersCommand(page, async () => '', 'connect', { stdout: () => {}, stderr: () => {} }, deps, false)).status?.url
      if (!baseUrl) return fail(t('Suba os contêineres antes de ligar o conector.'))
      const connector = { id: page.connector, name: page.title, version: '1.0.0', description: t('Criado pelo setup da página {title} (vvpost.containers).', { title: page.title }), config: { baseUrl }, endpoints: [] }
      const saved = (await saveConnectorInFormat(dir, connector)) ?? (await saveConnector(dir, connector))
      result = { connector: page.connector, created: true, baseUrl, file: saved.file }
    }
    io.stdout(
      globals.json
        ? `${JSON.stringify(result, null, 2)}\n`
        : result.created
          ? t('Conector {connector} criado ({baseUrl}) em {file}', { connector: page.connector, baseUrl: String(result.baseUrl), file: String(result.file) }) + '\n'
          : t('O conector {connector} já existe ({baseUrl}): nada mudou.', { connector: page.connector, baseUrl: String(result.baseUrl ?? '-') }) + '\n'
    )
    return 0
  } catch (err) {
    return fail((err as Error).message, 1)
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

function namespaceHelp(entries: PluginCommandEntry[], page?: PluginPageEntry): string {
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
    ...(page ? [`  ${'containers'.padEnd(width)}  ${t('A instalação de {title} no Docker desta máquina (status, up, stop, down, connect, kits)', { title: page.title })}`] : []),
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

async function runFromArgv(entries: PluginCommandEntry[], argv: string[], io: Io, manager: import('../plugin-commands').CommandInvoker, page?: PluginPageEntry): Promise<number> {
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
    io.stdout(namespaceHelp(entries, page))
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
    workspace = await loadWorkspace(workspaceDirFor(globals, io))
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
