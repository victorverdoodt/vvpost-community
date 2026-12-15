import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { t } from '../i18n'
import { CENTRAL_CLIS, cliById, detectCentralClis, modelChoices, pickCli, type CentralCli, type CentralCliId } from './clis'
import { capsSaid, centralGuardFor, limitText } from './guard'
import { claudeGoalEvaluator, type GoalEvaluator } from './goal'
import { centralMemoryFor } from './memory'
import { CentralWorkspace, type CentralChoice, type CentralDeps, type CentralInboxItem, type CentralThread } from './session'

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
  /** O avaliador do pronto (C9); padrão, o Haiku pelo Claude Code desta máquina. */
  goalEvaluator?: GoalEvaluator
  interruptMs?: CentralDeps['interruptMs']
  /**
   * A caixa da central em cada plugin que a tem (method "central.inbox", como o do VVBuilder): o que as frentes
   * escreveram para a central depois do cursor de cada um.
   */
  inbox?: (cursor: (source: string) => number) => Promise<{ source: string; cursor: number; items: CentralInboxItem[] }[]>
}

let current: CentralWorkspace | null = null
let inboxTimer: ReturnType<typeof setInterval> | null = null
let inboxBusy = false
export const INBOX_EVERY_MS = 30_000

/**
 * Lê a caixa dos plugins e acorda a central com o que chegou (plano chat central, fatia 5). Só com uma conversa da
 * central aberta neste workspace: sem ela não há quem acordar, e o cursor fica onde estava.
 */
export async function pollCentralInbox(host: CentralHost): Promise<number> {
  if (inboxBusy || !host.inbox) return 0
  inboxBusy = true
  try {
    const dir = await host.workspace()
    if (!dir) return 0
    const ws = workspaceOf(host, dir)
    if (!ws.threads().length) return 0
    let n = 0
    for (const box of await host.inbox((source) => ws.inboxCursor(source))) n += await ws.fromFronts(box.source, box.cursor, box.items)
    return n
  } finally {
    inboxBusy = false
  }
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : '')

/** O que o plugin devolveu em central.inbox, conferido: até 20 itens, textos curtos, o cursor só para a frente. */
export function normalizeCentralInbox(raw: unknown, after: number): { cursor: number; items: CentralInboxItem[] } {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const cursor = typeof o['cursor'] === 'number' && Number.isFinite(o['cursor']) && o['cursor'] > after ? Math.floor(o['cursor']) : after
  const items: CentralInboxItem[] = []
  for (const v of Array.isArray(o['items']) ? (o['items'] as unknown[]).slice(0, 20) : []) {
    const m = v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
    const id = str(m['id'], 64)
    const from = str(m['from'], 60)
    const text = str(m['text'], 4000)
    if (!id || !from || !text) continue
    const thread = str(m['thread'], 64)
    const reply = str(m['reply'], 200)
    items.push({ id, from, text, ...(thread && { thread }), ...(m['question'] === true && { question: true }), ...(reply && { reply }) })
  }
  return { cursor, items }
}

function watchInbox(host: CentralHost): void {
  if (inboxTimer || !host.inbox) return
  inboxTimer = setInterval(() => void pollCentralInbox(host).catch(() => undefined), INBOX_EVERY_MS)
  inboxTimer.unref?.()
}

function workspaceOf(host: CentralHost, dir: string): CentralWorkspace {
  if (current?.workspace !== dir) {
    current?.dispose()
    const dataDir = join(host.userData, 'central')
    // A mesma trava que o servidor MCP do app usa para as chamadas da central (services.ts, centralGuard).
    current = new CentralWorkspace(dir, { dataDir, mcp: host.mcp, guard: centralGuardFor(dataDir, dir), memory: centralMemoryFor(dataDir, dir), goalEvaluator: host.goalEvaluator ?? claudeGoalEvaluator(host.spawn), ...(host.spawn && { spawn: host.spawn }), ...(host.interruptMs !== undefined && { interruptMs: host.interruptMs }) })
  }
  return current
}

/** Fecha as CLIs abertas (o app fechando). */
export function disposeCentral(): void {
  if (inboxTimer) clearInterval(inboxTimer)
  inboxTimer = null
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

const goalLabel = (s: 'not-yet' | 'met' | 'impossible') => (s === 'met' ? t('atingido') : s === 'impossible' ? t('impossível') : t('ainda não'))

const summary = (th: CentralThread) => {
  const cli = CENTRAL_CLIS.find((c) => c.id === th.cli)?.label ?? '?'
  return [cli, th.model || t('modelo padrão'), th.effort].filter(Boolean).join(' · ')
}

/** Uma operação do chat da central, no formato cru que os normalizadores de plugins/pages.ts conferem. */
export async function centralChat(host: CentralHost, op: string, params: Record<string, unknown>): Promise<unknown> {
  watchInbox(host)
  const opened = await host.workspace()
  // A pasta lembrada pode ter sumido (apagada, movida, disco fora): a central não roda nela e diz qual foi.
  const gone = !!opened && !existsSync(opened)
  const dir = gone ? null : opened
  const found = await (host.detect ?? detectCentralClis)()
  if (op === 'threads') {
    const setup = [
      {
        id: 'workspace',
        label: t('A pasta de trabalho'),
        done: !!dir,
        ...(!dir && {
          detail: gone
            ? t('A pasta {dir} não existe mais (apagada, movida ou num disco desconectado): escolha outra.', { dir: opened })
            : t('A central trabalha numa pasta, como o VS Code: escolha uma, vazia ou não.'),
          action: { label: t('Escolher a pasta'), workspace: true }
        })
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
  if (gone) throw new Error(t('A pasta {dir} não existe mais (apagada, movida ou num disco desconectado): escolha outra.', { dir: opened }))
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
    const guard = ws.guard
    const limits = guard?.limits() ?? []
    const paused = guard?.paused()
    const memory = ws.memory?.lines() ?? []
    return {
      title: th.title,
      detail:
        summary(th) +
        (th.costUsd ? ` · US$ ${th.costUsd.toFixed(2)}` : '') +
        (limits.length ? ` · ${t('{n} regra: {rules}', { n: limits.length, plural: '{n} regras: {rules}', rules: limits.map(limitText).join('; ') })}` : '') +
        (memory.length ? ` · ${t('{n} linha na memória', { n: memory.length, plural: '{n} linhas na memória' })}` : '') +
        (paused ? ` · ${t('pausada')}` : '') +
        (th.goal ? ` · ${t('pronto quando: {condition}', { condition: th.goal.condition })}${th.goal.verdict ? ` (${goalLabel(th.goal.verdict.state)})` : ''}` : ''),
      messages: th.messages,
      actions: [
        ...(running ? [{ id: 'parar', label: t('Parar') }] : []),
        ...(paused ? [{ id: 'retomar', label: t('Retomar a central') }] : []),
        // Tirar uma regra e ajustar os tetos é só da pessoa: a central não tem ferramenta para isso.
        ...limits.map((l) => ({ id: `tirar:${l.id}`, label: t('Tirar regra: {rule}', { rule: limitText(l) }), confirm: true })),
        ...(guard ? [{ id: 'tetos', label: t('Ajustar tetos'), text: 'required' }] : []),
        // A memória de gestão (C8): a pessoa tira uma linha pelo número ou pelo texto.
        ...(memory.length ? [{ id: 'esquecer', label: t('Esquecer da memória'), text: 'required' }] : [])
      ],
      // Só a CLI que recebe no meio do turno lê a mensagem durante o trabalho; a outra lê quando o turno acaba (C2).
      compose: {
        placeholder: !running
          ? t('Escreva para a central')
          : cliById(th.cli)?.midTurn
            ? t('Escreva a qualquer momento: a central lê no meio do trabalho')
            : t('Escreva: a central lê quando o turno acabar')
      },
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
    if (params['action'] === 'retomar') {
      if (ws.guard?.resume()) ws.noteGuard(id, [{ kind: 'resumed', text: '' }])
      return { message: t('Central retomada.') }
    }
    if (params['action'] === 'tetos') {
      if (!ws.guard) return { message: t('A central não tem travas neste workspace.') }
      let caps
      try {
        caps = ws.guard.setCaps(capsSaid(String(params['text'] ?? '')))
      } catch (err) {
        throw new Error(t('Tetos: {message}. Ex.: "frentes 3, disjuntor 5, total 30" ou "padrão".', { message: (err as Error).message }))
      }
      const text = t('Tetos da central: {starts} frentes por pedido seu; pausa com {streak} recusas seguidas ou {total} no mesmo pedido.', {
        starts: caps.startsPerRequest,
        streak: caps.breakerStreak,
        total: caps.breakerTotal
      })
      ws.noteGuard(id, [{ kind: 'caps', text }])
      return { message: text }
    }
    if (params['action'] === 'esquecer') {
      const said = String(params['text'] ?? '').trim()
      const removed = said ? ws.memory?.remove(said) : null
      if (!removed) return { message: t('Nada na memória com isso. Linhas: {lines}', { lines: (ws.memory?.lines() ?? []).map((l, i) => `${i + 1}. ${l}`).join('; ') || '-' }) }
      return { message: t('Saiu da memória: {line}.', { line: removed.text }) }
    }
    const tirar = typeof params['action'] === 'string' && params['action'].startsWith('tirar:') ? params['action'].slice(6) : null
    if (tirar !== null) {
      const removed = ws.guard?.removeLimit(tirar, false)
      if (!removed) return { message: t('Essa regra já não vale.') }
      ws.noteGuard(id, [removed])
      return { message: t('Regra tirada.') }
    }
    if (params['action'] === 'options') {
      ws.choose(id, choiceOf(params['options'], found))
      return {}
    }
    throw new Error(t('Ação desconhecida da central.'))
  }
  throw new Error(t('chat de plugin: operação desconhecida'))
}
