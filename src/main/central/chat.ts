import { skillMessage } from '../project-skills'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { t } from '../i18n'
import { CENTRAL_CLIS, cliById, detectCentralClis, modelChoices, pickCli, RELAY_CLI, type CentralCli, type CentralCliId } from './clis'
import { capsSaid, centralGuardFor, limitText } from './guard'
import { claudeGoalEvaluator, type GoalEvaluator } from './goal'
import { centralMemoryFor } from './memory'
import { CentralWorkspace, juntarModo, juntarSozinhoNo, type CentralChoice, type CentralMessage, type ChatAnexo, type JuntarModo, type CentralDeps, type CentralInboxItem, type CentralThread, type Live } from './session'
import { pedidoAberto, type Pedido, type RelayPedidos } from '../relay/pedidos'
import { SLACK_WEBHOOK_IN_TEXT, type CampainhaEstado } from '../relay/campainha'
import { esteiraModo, modoDaOpcao, ESTEIRA_OPCAO, type EsteiraModo } from './esteira'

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
  /** O modo relay: a fila de pedidos e o túnel. Sem ele (ou com o túnel desligado), a central não oferece o agente do relay. */
  relay?: CentralRelayHost
  /** Mostra um anexo da conversa na pasta dele (shell.showItemInFolder): nunca abre nem roda o arquivo. */
  showItem?: (path: string) => void
}

export interface CentralRelayHost {
  queue: RelayPedidos
  /**
   * O túnel no ar, por quanto tempo o agente segue liberado (0: travado), o código de um pedido de acesso esperando e
   * quantos agentes têm chave (pareados uma vez).
   */
  state(): Promise<{ on: boolean; unlockedForS: number; pairing: string | null; agents?: number; roster?: { id: string; name: string; active?: boolean; controller?: boolean }[] }>
  /** Liga o túnel (o "Ativar túnel" da tela do MCP). */
  start(): Promise<void>
  /** Aprova ou recusa o pedido de acesso com este código. */
  decide(code: string, approve: boolean): Promise<void>
  /** A campainha (relay/campainha.ts): sem ela, a central não oferece colar o webhook. */
  bell?: CentralBellHost
}

/** O que a central usa da campainha: o estado, colar o webhook, tentar de novo e tocar de novo por um pedido. */
export interface CentralBellHost {
  state(): CampainhaEstado
  pedido(id: number): { tocadoEm?: string; naoAtendeu: boolean }
  setSlack(url: string): Promise<{ ok: boolean; message: string }>
  retry(): Promise<{ ok: boolean; message: string }>
  ringAgain(id: number): Promise<{ ok: boolean; message: string }>
  hideNotice(): void
  errorText(): string
}

let current: CentralWorkspace | null = null
export const activeCentralWorkspace = () => current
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
    current = new CentralWorkspace(dir, { dataDir, mcp: host.mcp, ...(host.relay && { relay: host.relay.queue }), guard: centralGuardFor(dataDir, dir), memory: centralMemoryFor(dataDir, dir), goalEvaluator: host.goalEvaluator ?? claudeGoalEvaluator(host.spawn), ...(host.spawn && { spawn: host.spawn }), ...(host.interruptMs !== undefined && { interruptMs: host.interruptMs }) })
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

/** Os seletores de CLI, modelo e esforço; o modelo e o esforço de cada CLI aparecem só com ela escolhida. A Esteira vale para o workspace. */
export function centralOptions(found: readonly CentralCli[], choice: CentralChoice, roster: { id: string; name: string; active?: boolean; controller?: boolean }[] = []) {
  const cli = pickCli(found, choice.cli)
  if (!cli) return []
  const efforts: Record<string, string> = {
    low: t('Esforço baixo'), medium: t('Esforço médio'), high: t('Esforço alto'),
    xhigh: t('Esforço extra'), max: t('Esforço máximo')
  }
  const when = (c: CentralCli) => (found.length > 1 ? { when: { cli: c.id } } : {})
  return [
    { id: 'cli', label: t('Agente'), value: cli.id, choices: found.map((c) => ({ value: c.id, label: c.label })) },
    { id: 'model', label: t('Modelo'), value: choice.model ?? '', choices: found.flatMap((c) => modelChoices(c).map((m) => ({ ...m, ...when(c) }))) },
    {
      id: 'effort',
      label: t('Esforço'),
      value: choice.effort ?? '',
      choices: found.flatMap((c) => [{ value: '', label: t('Esforço padrão') }, ...c.efforts.map((e) => ({ value: e, label: efforts[e] ?? e }))].map((x) => ({ ...x, ...when(c) })))
    },
    ...(found.some(c => c.id !== 'relay') ? [{
      id:'permissions', label:t('Edição e terminal da CLI'), value:choice.permissions ?? 'auto',
      choices:found.filter(c => c.id !== 'relay').flatMap(c => [
        {value:'ask', label:t('Pedir aprovação'), ...when(c)},
        {value:'auto', label:t('Automático'), ...when(c)}
      ])
    }] : []),
    // O pedido ao agente do relay diz se ele trabalha num subagente (padrão: sim); só o relay tem essa escolha.
    ...(found.some((c) => c.id === 'relay')
      ? [
          ...(roster.length ? [{
            id: 'destino', label: t('Destinatário'), value: choice.destino ?? '',
            choices: [
              { value: '', label: t('Automático'), ...when(RELAY_CLI) },
              { value: 'controle', label: t('Controlador'), ...when(RELAY_CLI) },
              ...roster.map(a => ({ value: a.id, label: [a.name, a.controller && t('Controlador'), a.active === true ? t('Atividade recente') : a.active === false ? t('Sem contato recente') : '', roster.some(other => other !== a && other.name === a.name) && a.id.slice(-6)].filter(Boolean).join(' · '), ...when(RELAY_CLI) }))
            ]
          }] : []),
          {
            id: 'subagent',
            label: t('Subagente'),
            value: choice.subagent === false ? 'nao' : 'sim', // i18n-ignore: valores
            choices: [
              { value: 'sim', label: t('Com subagente'), ...when(RELAY_CLI) }, // i18n-ignore: valor
              { value: 'nao', label: t('Sem subagente'), ...when(RELAY_CLI) } // i18n-ignore: valor
            ]
          }
        ]
      : [])
  ]
}

function projectOptions(esteira: EsteiraModo, juntar: JuntarModo) {
  return [
    {
      id: 'esteira',
      label: t('Modo'),
      value: esteira,
      choices: [
        { value: 'sem', label: t('Sem esteira') }, // i18n-ignore: valor
        { value: 'question', label: t('Perguntar') },
        { value: 'plan', label: t('Planejar') },
        { value: 'review', label: t('Revisão assistida') },
        { value: 'docs', label: t('Documentação') },
        { value: 'perguntar', label: t('Perguntar no pedido') },
        { value: 'com', label: t('Com esteira') } // i18n-ignore: valor
      ]
    },
    {
      id: 'juntar',
      label: t('Juntar resultado'),
      value: juntar,
      choices: [
        { value: 'pedir', label: t('Pedir minha aprovação') }, // i18n-ignore: valor
        { value: 'sozinho', label: t('Juntar sozinho') } // i18n-ignore: valor
      ]
    }
  ]
}

/**
 * Juntar sozinho ligado no workspace: o merge_result do MCP junta sem pedir a aprovação. A conversa aberta agora
 * responde pela memória (o arquivo pode estar para ser gravado); outro workspace, pelo arquivo.
 */
export function centralJuntarSozinho(userData: string, dir: string): boolean {
  if (current?.workspace === dir) return current.juntar() === 'sozinho'
  return juntarSozinhoNo(join(userData, 'central'), dir)
}

/** O que a tela mandou em params.options, já validado contra as CLIs achadas. */
export function choiceOf(raw: unknown, found: readonly CentralCli[]): CentralChoice {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const cli = typeof o['cli'] === 'string' && found.some((c) => c.id === o['cli']) ? (o['cli'] as CentralCliId) : undefined
  return {
    ...(cli !== 'relay' && (o.permissions === 'ask' || o.permissions === 'auto') && {permissions:o.permissions}),
    ...(typeof o['destino'] === 'string' && /^(?:controle|[0-9a-f]{12})?$/.test(o['destino']) && { destino: o['destino'] }),
    ...(cli && { cli }),
    ...(typeof o['model'] === 'string' && { model: o['model'] }),
    ...(typeof o['effort'] === 'string' && { effort: o['effort'] }),
    ...((o['subagent'] === 'sim' || o['subagent'] === 'nao') && { subagent: o['subagent'] === 'sim' }), // i18n-ignore: valores
  }
}

/** A linha viva da conversa com o agente do relay, pelo estado do pedido. */
export function relayLive(p: Pedido | undefined, bell?: { tocadoEm?: string; naoAtendeu: boolean }): Live | null {
  if (!p) return null
  const at = p.atualizadoEm
  if (p.estado === 'na_fila' && bell?.naoAtendeu) return { text: t('O agente não atendeu a campainha'), at }
  if (p.estado === 'na_fila' && bell?.tocadoEm) return { text: t('Campainha tocada: esperando o agente'), at: bell.tocadoEm }
  if (p.estado === 'na_fila') return { text: p.devolucoes ? t('De volta na fila do agente do relay') : t('Na fila · o agente ainda não pegou a mensagem'), at }
  if (p.estado === 'entregue') return { text: t('O agente do relay pegou o pedido'), at }
  if (p.estado === 'respondendo') {
    const last = p.respostas[p.respostas.length - 1]
    return { text: last ? t('O agente está trabalhando: {text}', { text: last.texto.slice(0, 120) }) : t('O agente está trabalhando'), at }
  }
  return null
}

const goalLabel = (s: 'not-yet' | 'met' | 'impossible') => (s === 'met' ? t('atingido') : s === 'impossible' ? t('impossível') : t('ainda não'))

const summary = (th: CentralThread) => {
  const cli = cliById(th.cli)?.label ?? '?'
  return [cli, th.model || t('modelo padrão'), th.effort, th.cli === 'relay' && th.subagent === false ? t('sem subagente') : ''].filter(Boolean).join(' · ')
}

const relayBadge = (p: Pedido | undefined): { tone: string; badge: string; waiting?: true } | null => {
  if (!p) return null
  if (p.estado === 'na_fila') return { tone: 'running', badge: t('na fila') }
  if (p.estado === 'entregue' || p.estado === 'respondendo') return { tone: 'running', badge: t('agindo') }
  // Esperando a pessoa (uma pergunta, as opções do agente): conta no "esperam você" do balão, que abre nela.
  if (p.estado === 'esperando') return { tone: 'warning', badge: t('esperando você'), waiting: true }
  if (p.estado === 'falhou' || p.estado === 'expirado') return { tone: 'error', badge: p.estado === 'falhou' ? t('falhou') : t('expirou') }
  return null
}

/** Uma operação do chat da central, no formato cru que os normalizadores de plugins/pages.ts conferem. */
export async function centralChat(host: CentralHost, op: string, params: Record<string, unknown>): Promise<unknown> {
  watchInbox(host)
  const opened = await host.workspace()
  // A pasta lembrada pode ter sumido (apagada, movida, disco fora): a central não roda nela e diz qual foi.
  const gone = !!opened && !existsSync(opened)
  const dir = gone ? null : opened
  if (op === 'action' && params.action === 'project-settings') {
    if (!dir) return { dir: null, options: [] }
    const ws = workspaceOf(host, dir)
    if (params.options !== undefined) {
      if (params.dir !== dir) throw new Error(t('O projeto aberto mudou. Reabra as configurações.'))
      const input = params.options as Record<string, unknown> | null
      const esteira = esteiraModo(input?.esteira)
      const juntar = juntarModo(input?.juntar)
      if (!esteira && !juntar) throw new Error(t('Opção inválida.'))
      ws.choose(null, { ...(esteira && { esteira }), ...(juntar && { juntar }) })
      ws.flush()
    }
    return { dir, options: projectOptions(ws.esteira(), ws.juntar()) }
  }
  const local = await (host.detect ?? detectCentralClis)()
  // Uma chave anterior não substitui um túnel ativo.
  const relay = host.relay ? await host.relay.state().catch(() => null) : null
  const relayPronto = !!relay?.on
  const found = relayPronto ? [...local, RELAY_CLI] : local
  const destinatario = (p?: Pedido) => {
    if (!p) return ''
    const nome = p.agenteNome || relay?.roster?.find(a => a.id === p.destino)?.name
    return nome ? ' · ' + nome : p.destino === 'controle' ? ' · ' + t('Controlador') : ''
  }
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
        label: t('Um agente: a CLI desta máquina ou o relay'),
        done: found.length > 0,
        ...(!found.length && {
          detail: t('Instale o Claude Code ou o Codex e entre com a sua conta, ou ligue o túnel do MCP para o seu agente de fora (como o dots) atender pelo relay.'),
          ...(host.relay && { action: { label: t('Ligar o MCP e o túnel'), relay: true } })
        })
      }
    ]
    if (!dir || !found.length) return { threads: [], setup }
    const ws = workspaceOf(host, dir)
    const choice = { ...ws.defaults(), cli: pickCli(found, ws.defaults().cli)!.id }
    return {
      threads: ws.threads().map((th) => ({
        id: th.id,
        title: th.title,
        detail: summary(th) + (th.cli === 'relay' ? destinatario(ws.relayPedido(th.id)) : ''),
        ...(ws.approval(th.id)
          ? {tone:'warning',badge:t('esperando você'),waiting:true}
          : ws.running(th.id)
          ? { tone: 'running', badge: t('agindo') }
          : th.cli === 'relay'
            ? relayBadge(ws.relayPedido(th.id))
            : askingEsteira(ws.esteira(), th)
              ? { tone: 'warning', badge: t('esperando você'), waiting: true }
              : {})
      })),
      create: {
        placeholder: t('Ex.: crie um projeto de API de reservas com cadastro de salas e agenda'),
        detail: relayPronto ? t('No relay, Automático usa o nome da pasta do workspace para localizar o repositório. Os demais pedidos vão ao controlador.') : t('O agente trabalha na pasta aberta.'),
        options: centralOptions(found, choice, relay?.roster).filter(o => o.id !== 'permissions' || ['sem','perguntar'].includes(ws.esteira())),
        attachments: ANEXOS
      }
    }
  }
  if (gone) throw new Error(t('A pasta {dir} não existe mais (apagada, movida ou num disco desconectado): escolha outra.', { dir: opened }))
  if (!dir) throw new Error(t('Abra um workspace para usar a central.'))
  if (!found.length) throw new Error(t('Nenhuma CLI de agente nesta máquina: instale o Claude Code ou o Codex.'))
  const ws = workspaceOf(host, dir)
  if (op === 'create') {
    const choice = { ...ws.defaults(), ...choiceOf(params['options'], found) }
    const id = ws.create(await skillMessage(dir, String(params['text'] ?? '')), { ...choice, cli: pickCli(found, choice.cli)!.id }, anexosDe(params))
    return { chat: id }
  }
  const id = String(params['id'] ?? '')
  const th = ws.thread(id)
  if (!th) throw new Error(t('Conversa da central não encontrada.'))
  // A conversa com o agente do relay continua dele com o túnel desligado: o pedido espera na fila.
  const isRelay = th.cli === 'relay'
  const forThread = isRelay && !found.includes(RELAY_CLI) ? [...found, RELAY_CLI] : found
  if (op === 'thread') {
    const running = ws.running(id)
    const approval = ws.approval(id)
    const live = ws.live(id)
    const guard = ws.guard
    const limits = guard?.limits() ?? []
    const paused = guard?.paused()
    const memory = ws.memory?.lines() ?? []
    return {
      title: th.title,
      detail:
        summary(th) +
        (isRelay ? destinatario(ws.relayPedido(id)) : '') +
        (th.costUsd ? ` · US$ ${th.costUsd.toFixed(2)}` : '') +
        (limits.length ? ` · ${t('{n} regra: {rules}', { n: limits.length, plural: '{n} regras: {rules}', rules: limits.map(limitText).join('; ') })}` : '') +
        (memory.length ? ` · ${t('{n} linha na memória', { n: memory.length, plural: '{n} linhas na memória' })}` : '') +
        (paused ? ` · ${t('pausada')}` : '') +
        (th.goal ? ` · ${t('pronto quando: {condition}', { condition: th.goal.condition })}${th.goal.verdict ? ` (${goalLabel(th.goal.verdict.state)})` : ''}` : ''),
      ...(approval && {approval}),
      messages: [...th.messages.map(comAnexos), ...(isRelay ? relayNotice(relay, ws.relayPedido(id), host.relay?.bell) : [])],
      actions: [
        ...(isRelay ? relayActions(relay, ws.relayPedido(id), local, host.relay?.bell) : []),
        ...(!isRelay && !running && askingEsteira(ws.esteira(), th) ? esteiraButtons(ws.esteira()) : []),
        ...(running ? [{ id: 'parar', label: t('Parar') }] : []),
        ...(isRelay && pedidoAberto(ws.relayPedido(id)) ? [{ id: 'parar', label: t('Cancelar o pedido') }] : []),
        ...(paused ? [{ id: 'retomar', label: t('Retomar a central') }] : []),
        // Tirar uma regra e ajustar os tetos é só da pessoa: a central não tem ferramenta para isso.
        ...limits.map((l) => ({ id: `tirar:${l.id}`, label: t('Tirar regra: {rule}', { rule: limitText(l) }), confirm: true })),
        ...(guard ? [{ id: 'tetos', label: t('Ajustar tetos'), text: 'required' }] : []),
        // A memória de gestão (C8): a pessoa tira uma linha pelo número ou pelo texto.
        ...(memory.length ? [{ id: 'esquecer', label: t('Esquecer da memória'), text: 'required' }] : [])
      ],
      // Só a CLI que recebe no meio do turno lê a mensagem durante o trabalho; a outra lê quando o turno acaba (C2).
      compose: {
        placeholder: isRelay
          ? t('Escreva para o agente do relay: a mensagem entra no pedido aberto ou vira um pedido novo')
          : !running
          ? t('Escreva para a central')
          : cliById(th.cli)?.midTurn
            ? t('Escreva a qualquer momento: a central lê no meio do trabalho')
            : t('Escreva: a central lê quando o turno acabar'),
        attachments: ANEXOS
      },
      options: centralOptions(forThread, { ...th, cli: pickCli(forThread, th.cli)!.id }, relay?.roster).filter(o => o.id !== 'permissions' || ['sem','perguntar'].includes(ws.esteira())),
      ...((live ?? (isRelay ? relayLiveOf(ws.relayPedido(id), host.relay?.bell) : null)) && { live: live ?? relayLiveOf(ws.relayPedido(id), host.relay?.bell)! })
    }
  }
  if (op === 'send') {
    // Um webhook do Slack colado na caixa da conversa do relay vira a campainha, nunca mensagem para o agente.
    const said = String(params['text'] ?? '')
    if (isRelay && SLACK_WEBHOOK_IN_TEXT.test(said)) {
      if (!host.relay?.bell) return { message: t('A campainha não está disponível neste VVPost: o webhook não foi enviado ao agente.'), tone: 'warning' }
      const out = await host.relay.bell.setSlack(said.match(SLACK_WEBHOOK_IN_TEXT)![0])
      return { message: out.message, ...(!out.ok && { tone: 'warning' }) }
    }
    const choice = choiceOf(params['options'], forThread)
    if (Object.keys(choice).length) ws.choose(id, choice)
    if (!th.cli || !forThread.some((c) => c.id === th.cli)) ws.choose(id, { cli: pickCli(found, th.cli)!.id })
    await ws.send(id, await skillMessage(dir, said), anexosDe(params))
    return {}
  }
  if (op === 'action') {
    const action = typeof params['action'] === 'string' ? params['action'] : ''
    const decision = /^cli:(allow|deny):([0-9a-f-]{36})$/.exec(action)
    if (decision) {
      if (!ws.decideApproval(id, decision[2]!, decision[1] === 'allow')) throw new Error(t('Esta solicitação não está mais pendente.'))
      return {}
    }
    const anexo = /^anexo:([\w-]+):(\d+)$/.exec(action)
    if (anexo) {
      const a = ws.anexo(id, anexo[1]!, Number(anexo[2]))
      if (!a) return { message: t('Esse anexo não está mais nesta máquina.'), tone: 'warning' }
      if (!host.showItem) return { message: t('Anexo guardado em {path}', { path: a.caminho }) }
      host.showItem(a.caminho)
      return {}
    }
    if (isRelay) {
      const out = await relayAction(host, ws, id, action, local, String(params['text'] ?? ''))
      if (out) return out
    }
    const escolha = !isRelay ? modoDaOpcao(action) : undefined
    if (escolha) {
      if (!(await ws.esteiraEscolha(id, escolha))) return { message: t('Essa opção não vale mais.') }
      return { message: escolha === 'com' ? t('Com esteira neste workspace: a central monta a esteira com você.') : t('Sem esteira neste workspace: a central segue o pedido.') }
    }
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
      ws.choose(id, choiceOf(params['options'], forThread))
      return {}
    }
    throw new Error(t('Ação desconhecida da central.'))
  }
  throw new Error(t('chat de plugin: operação desconhecida'))
}

/** Os anexos da caixa da central: os mesmos tetos do chat de plugin (5 por mensagem, 10 MB cada). */
const ANEXOS = { max: 5, maxBytes: 10 * 1024 * 1024 }

/** Os anexos que a tela mandou (já conferidos por chatAttachments no app). */
function anexosDe(params: Record<string, unknown>): ChatAnexo[] {
  const raw = Array.isArray(params['attachments']) ? (params['attachments'] as unknown[]) : []
  return raw.flatMap((v) => {
    const a = v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
    return typeof a['name'] === 'string' && typeof a['data'] === 'string' ? [{ name: a['name'], data: a['data'], ...(typeof a['type'] === 'string' && a['type'] && { type: a['type'] }) }] : []
  })
}

/** A mensagem na tela: os anexos viram botões (mostrar na pasta), sem o caminho do arquivo. */
function comAnexos(m: CentralMessage): Omit<CentralMessage, 'anexos'> & { attachments?: { name: string; size: number; action: string }[] } {
  const { anexos, viaRelay, ...rest } = m
  if (!m.me) {
    if (viaRelay || m.from === RELAY_CLI.label) {
      rest.from = (m.from === RELAY_CLI.label ? t('Central') : m.from) + ' (Relay)' // i18n-ignore
    } else if (CENTRAL_CLIS.some((cli) => cli.label === m.from)) {
      rest.from = t('Central') + ' (' + m.from + ')'
    }
  }
  return anexos?.length ? { ...rest, attachments: anexos.map((a, i) => ({ name: a.nome, size: a.tamanho, action: `anexo:${m.id}:${i}` })) } : rest // i18n-ignore: id da ação
}

/**
 * A pergunta da esteira na conversa com uma CLI desta máquina: com o workspace em perguntar e a última fala da central
 * tocando no assunto, a conversa mostra os dois botões (o toque grava o modo; responder por texto não grava).
 */
function askingEsteira(modo: EsteiraModo, th: CentralThread): boolean {
  const last = [...th.messages].reverse().find((m) => m.kind !== t('ferramentas'))
  return !!last && !last.me && !last.kind && (
    (modo === 'perguntar' && /esteira/i.test(last.text)) ||
    (modo === 'sem' && /(?:Ativar a esteira neste projeto|Enable the pipeline for this project)\?$/i.test(last.text.trim()))
  )
}

const esteiraButtons = (mode: EsteiraModo) => [
  { id: ESTEIRA_OPCAO.com, label: mode === 'sem' ? t('Ativar esteira') : t('Criar esteira'), primary: true },
  { id: ESTEIRA_OPCAO.sem, label: t('Seguir sem') }
]

type RelayState = { on: boolean; unlockedForS: number; pairing: string | null; agents?: number } | null

const relayLiveOf = (p: Pedido | undefined, bell: CentralBellHost | undefined) => relayLive(p, p && bell?.state().canal ? bell.pedido(p.id) : undefined)

/**
 * O aviso do relay no fim da conversa, calculado a cada leitura (não fica gravado): o túnel, o acesso do agente e a
 * campainha (sem campainha, os erros do Slack, o agente que não atendeu). O pedido nunca trava por falta de Slack.
 */
function relayNotice(relay: RelayState, p: Pedido | undefined, bell?: CentralBellHost): CentralThread['messages'] {
  const at = new Date().toISOString()
  const note = (id: string, text: string, open = false) => [{ id: `relay-aviso-${id}`, from: t('Central'), kind: t('relay'), text, at, ...(open && { open: true }) }]
  const waiting = pedidoAberto(p)
  if (!relay?.on) {
    return waiting
      ? note('tunel', t('O túnel do MCP está desligado: o pedido fica na fila até você ligar o túnel, ou mande a conversa para uma CLI desta máquina.'), true)
      : note('tunel', t('O túnel do MCP está desligado. Ligue o túnel para falar com o agente do relay, ou mande a conversa para uma CLI desta máquina.'))
  }
  if (relay.pairing) return note('pareamento', t('O agente pediu acesso com o código {code}. Aprove só se a conversa dele mostrar o mesmo código.', { code: relay.pairing }), true)
  const paired = (relay.agents ?? 0) > 0 || relay.unlockedForS > 0
  if (bell && p && waiting) {
    const b = bell.state()
    if (b.canal && p.estado === 'na_fila' && b.erro) return note('campainha-erro', bell.errorText(), b.erro.tipo === 'recusado')
    if (b.canal && bell.pedido(p.id).naoAtendeu)
      return note('nao-atendeu', t('O agente não atendeu: a campainha tocou 4 vezes e ninguém pegou o pedido. Confira o gatilho dele no Slack, toque de novo ou mande para uma CLI desta máquina.'), true)
    if (!b.canal && paired && !b.semAviso && p.estado === 'na_fila')
      return note('sem-campainha', t('Sem campainha: o agente pega este pedido na próxima vez que chamar o VVPost. Para o VVPost acordá-lo, cole na caixa um webhook do Slack e toque em Colar webhook do Slack.'))
  }
  if (waiting && !relay.unlockedForS && !paired) return note('travado', t('O pedido está na fila. Peça ao seu agente para chamar relay_receive no MCP do VVPost; se ele estiver travado, o código de acesso aparece aqui para você aprovar.'))
  return []
}

/** Os botões do relay: as opções que o agente ofereceu, aprovar o acesso, ligar o túnel, tentar de novo, levar para esta máquina. */
function relayActions(relay: RelayState, p: Pedido | undefined, local: readonly CentralCli[], bell?: CentralBellHost) {
  const last = p?.estado === 'esperando' ? p.respostas[p.respostas.length - 1] : undefined
  const stuck = p?.estado === 'falhou' || p?.estado === 'expirado'
  const b = bell && relay?.on ? bell.state() : null
  const queued = p?.estado === 'na_fila'
  const naoAtendeu = !!(b?.canal && p && queued && bell!.pedido(p.id).naoAtendeu)
  const offLocal = stuck || naoAtendeu || (!relay?.on && pedidoAberto(p))
  const paired = (relay?.agents ?? 0) > 0 || (relay?.unlockedForS ?? 0) > 0
  const bellActions = !b
    ? []
    : !b.canal
      ? paired && !b.semAviso && queued
        ? [
            { id: 'campainha:colar', label: t('Colar webhook do Slack'), text: 'required' as const },
            { id: 'campainha:abrir', label: t('Configurar campainha') },
            { id: 'campainha:ocultar', label: t('Não mostrar de novo') }
          ]
        : []
      : [
          ...(b.erro?.tipo === 'recusado' && b.canal === 'slack' && queued ? [{ id: 'campainha:colar', label: t('Colar outro webhook'), text: 'required' as const }] : []),
          ...(b.erro && queued ? [{ id: 'campainha:tentar', label: b.erro.tipo === 'rede' ? t('Tentar agora') : t('Tentar de novo') }] : []),
          ...(naoAtendeu ? [{ id: `campainha:denovo:${p!.id}`, label: t('Tocar de novo'), primary: true }] : [])
        ]
  return [
    ...(last?.opcoes ?? []).map((o) => ({ id: `opcao:${o.id}`, label: o.rotulo, primary: true })),
    ...(relay?.pairing
      ? [
          { id: `aprovar:${relay.pairing}`, label: t('Aprovar {code}', { code: relay.pairing }), primary: true },
          { id: `recusar:${relay.pairing}`, label: t('Recusar') }
        ]
      : []),
    ...(!relay?.on ? [{ id: 'tunel', label: t('Ativar túnel') }] : []),
    ...bellActions,
    ...(stuck ? [{ id: 'denovo', label: t('Tentar de novo') }] : []),
    ...(offLocal ? local.map((c) => ({ id: `local:${c.id}`, label: t('Mandar para o {cli} desta máquina', { cli: c.label }) })) : [])
  ]
}

/** As ações do relay; null quando a ação não é do relay (cai nas da central). */
async function relayAction(host: CentralHost, ws: CentralWorkspace, id: string, action: string, local: readonly CentralCli[], text = ''): Promise<{ message: string; tone?: string; open?: 'mcp' } | null> {
  if (action.startsWith('campainha:')) {
    const bell = host.relay?.bell
    if (!bell) return { message: t('A campainha não está disponível neste VVPost.') }
    const said = (out: { ok: boolean; message: string }) => ({ message: out.message, ...(!out.ok && { tone: 'warning' }) })
    if (action === 'campainha:colar') {
      const url = text.match(SLACK_WEBHOOK_IN_TEXT)?.[0] ?? text.trim()
      if (!url) return { message: t('Cole o webhook do Slack na caixa e toque de novo.'), tone: 'warning' }
      return said(await bell.setSlack(url))
    }
    if (action === 'campainha:abrir') return { message: t('A campainha fica na tela do MCP, no túnel do MCP.'), open: 'mcp' }
    if (action === 'campainha:ocultar') {
      bell.hideNotice()
      return { message: t('Pronto: a central não mostra mais o aviso da campainha. Ela continua na tela do MCP.') }
    }
    if (action === 'campainha:tentar') return said(await bell.retry())
    const again = /^campainha:denovo:(\d+)$/.exec(action)
    if (again) return said(await bell.ringAgain(Number(again[1])))
    return null
  }
  if (action.startsWith('opcao:')) {
    if (!ws.relayOption(id, action.slice(6))) return { message: t('Essa opção não vale mais: o agente já seguiu ou o pedido acabou.') }
    return { message: t('Resposta enviada ao agente do relay.') }
  }
  const decide = /^(aprovar|recusar):([A-Z0-9]{2}-[0-9]{2})$/.exec(action)
  if (decide) {
    if (!host.relay) return { message: t('O túnel do MCP não está ativo.') }
    await host.relay.decide(decide[2]!, decide[1] === 'aprovar')
    return { message: decide[1] === 'aprovar' ? t('Acesso aprovado. Você pode revogá-lo no painel MCP.') : t('Recusado: o agente não tem acesso.') }
  }
  if (action === 'tunel') {
    if (!host.relay) return { message: t('O modo relay não está disponível neste VVPost.') }
    await host.relay.start()
    return { message: t('Ligando o túnel do MCP: acompanhe na tela do MCP.') }
  }
  if (action === 'denovo') return { message: ws.relayRetry(id) ? t('O pedido voltou para a fila.') : t('Esse pedido não pode ser repetido.') }
  if (action.startsWith('local:')) {
    const cli = local.find((c) => c.id === action.slice(6))
    if (!cli) return { message: t('Essa CLI não está nesta máquina.') }
    return { message: (await ws.relayToLocal(id, cli.id)) ? t('A conversa passou para o {cli} desta máquina.', { cli: cli.label }) : t('Não há pedido do relay nesta conversa.') }
  }
  return null
}
