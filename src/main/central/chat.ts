import { join } from 'node:path'
import { t } from '../i18n'
import { CENTRAL_CLIS, detectCentralClis, modelChoices, pickCli, type CentralCli, type CentralCliId } from './clis'
import { CentralWorkspace, type CentralChoice, type CentralDeps, type CentralThread } from './session'

/**
 * A central no balão do canto: um chat embutido que fala o mesmo contrato das páginas de plugin (chat.threads,
 * chat.thread, chat.send, chat.action, chat.create), então a tela é a do balão. O id reservado é vvpost/central.
 */
export const CENTRAL_PLUGIN = 'vvpost'
export const CENTRAL_PAGE = 'central'
export const isCentral = (pluginId: string, pageId: string) => pluginId === CENTRAL_PLUGIN && pageId === CENTRAL_PAGE

export interface CentralHost {
  userData: string
  workspace(): Promise<string | null>
  mcp: CentralDeps['mcp']
  detect?: () => Promise<CentralCli[]>
  spawn?: CentralDeps['spawn']
}

let current: CentralWorkspace | null = null

function workspaceOf(host: CentralHost, dir: string): CentralWorkspace {
  if (current?.workspace !== dir) {
    current?.dispose()
    current = new CentralWorkspace(dir, { dataDir: join(host.userData, 'central'), mcp: host.mcp, ...(host.spawn && { spawn: host.spawn }) })
  }
  return current
}

/** Fecha as CLIs abertas (o app fechando). */
export function disposeCentral(): void {
  current?.dispose()
  current = null
}

/** Os seletores de CLI, modelo e esforço; o modelo e o esforço de cada CLI aparecem só com ela escolhida. */
export function centralOptions(found: readonly CentralCli[], choice: CentralChoice) {
  const cli = pickCli(found, choice.cli)
  if (!cli) return []
  const when = (c: CentralCli) => (found.length > 1 ? { when: { cli: c.id } } : {})
  return [
    { id: 'cli', label: t('CLI'), value: cli.id, choices: found.map((c) => ({ value: c.id, label: c.label })) },
    { id: 'model', label: t('Modelo'), value: choice.model ?? '', choices: found.flatMap((c) => modelChoices(c).map((m) => ({ ...m, ...when(c) }))) },
    {
      id: 'effort',
      label: t('Esforço'),
      value: choice.effort ?? '',
      choices: found.flatMap((c) => [{ value: '', label: t('Padrão') }, ...c.efforts.map((e) => ({ value: e, label: e }))].map((x) => ({ ...x, ...when(c) })))
    }
  ]
}

/** O que a tela mandou em params.options, já validado contra as CLIs achadas. */
export function choiceOf(raw: unknown, found: readonly CentralCli[]): CentralChoice {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const cli = typeof o['cli'] === 'string' && found.some((c) => c.id === o['cli']) ? (o['cli'] as CentralCliId) : undefined
  return {
    ...(cli && { cli }),
    ...(typeof o['model'] === 'string' && { model: o['model'] }),
    ...(typeof o['effort'] === 'string' && { effort: o['effort'] })
  }
}

const summary = (th: CentralThread) => {
  const cli = CENTRAL_CLIS.find((c) => c.id === th.cli)?.label ?? '?'
  return [cli, th.model || t('modelo padrão'), th.effort].filter(Boolean).join(' · ')
}

/** Uma operação do chat da central, no formato cru que os normalizadores de plugins/pages.ts conferem. */
export async function centralChat(host: CentralHost, op: string, params: Record<string, unknown>): Promise<unknown> {
  const dir = await host.workspace()
  const found = await (host.detect ?? detectCentralClis)()
  if (op === 'threads') {
    const setup = [
      {
        id: 'workspace',
        label: t('A pasta de trabalho'),
        done: !!dir,
        ...(!dir && { detail: t('A central trabalha numa pasta, como o VS Code: escolha uma, vazia ou não.'), action: { label: t('Escolher a pasta'), workspace: true } })
      },
      {
        id: 'cli',
        label: t('Uma CLI de agente nesta máquina'),
        done: found.length > 0,
        ...(!found.length && { detail: t('Instale o Claude Code ou o Codex e entre com a sua conta; com uma só, a central usa ela.') })
      }
    ]
    if (!dir || !found.length) return { threads: [], setup }
    const ws = workspaceOf(host, dir)
    const choice = { ...ws.defaults(), cli: pickCli(found, ws.defaults().cli)!.id }
    return {
      threads: ws.threads().map((th) => ({
        id: th.id,
        title: th.title,
        detail: summary(th),
        ...(ws.running(th.id) && { tone: 'running', badge: t('agindo') })
      })),
      create: {
        placeholder: t('Ex.: crie um projeto de API de reservas com cadastro de salas e agenda'),
        detail: t('A central opera o VVPost e o VVBuilder por você, com a CLI desta máquina.'),
        options: centralOptions(found, choice)
      }
    }
  }
  if (!dir) throw new Error(t('Abra um workspace para usar a central.'))
  if (!found.length) throw new Error(t('Nenhuma CLI de agente nesta máquina: instale o Claude Code ou o Codex.'))
  const ws = workspaceOf(host, dir)
  if (op === 'create') {
    const choice = { ...ws.defaults(), ...choiceOf(params['options'], found) }
    const id = ws.create(String(params['text'] ?? ''), { ...choice, cli: pickCli(found, choice.cli)!.id })
    return { chat: id }
  }
  const id = String(params['id'] ?? '')
  const th = ws.thread(id)
  if (!th) throw new Error(t('Conversa da central não encontrada.'))
  if (op === 'thread') {
    const running = ws.running(id)
    const live = ws.live(id)
    return {
      title: th.title,
      detail: summary(th) + (th.costUsd ? ` · US$ ${th.costUsd.toFixed(2)}` : ''),
      messages: th.messages,
      actions: running ? [{ id: 'parar', label: t('Parar') }] : [],
      compose: { placeholder: running ? t('Escreva a qualquer momento: a central lê no meio do trabalho') : t('Escreva para a central') },
      options: centralOptions(found, { ...th, cli: pickCli(found, th.cli)!.id }),
      ...(live && { live })
    }
  }
  if (op === 'send') {
    const choice = choiceOf(params['options'], found)
    if (Object.keys(choice).length) ws.choose(id, choice)
    if (!th.cli || !found.some((c) => c.id === th.cli)) ws.choose(id, { cli: pickCli(found, th.cli)!.id })
    await ws.send(id, String(params['text'] ?? ''))
    return {}
  }
  if (op === 'action') {
    if (params['action'] === 'parar') return ws.stop(id) ? { message: t('Central parada.') } : { message: t('A central não estava agindo.') }
    if (params['action'] === 'options') {
      ws.choose(id, choiceOf(params['options'], found))
      return {}
    }
    throw new Error(t('Ação desconhecida da central.'))
  }
  throw new Error(t('chat de plugin: operação desconhecida'))
}
