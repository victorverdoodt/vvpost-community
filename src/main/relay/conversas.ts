import { t } from '../i18n'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { PluginChatMessage, PluginChatView } from '@shared/ipc'
import type { ExecucaoRelay, Pedido, RelayPedidos } from './pedidos'
import { MAX_TEXTO } from './pedidos'

export function estadoEntrega(p: Pedido, pendente = false): string {
  const agente = p.agenteNome || 'agente'
  if (p.estado === 'falhou') return t('Falha na entrega')
  if (p.estado === 'expirado') return t('Entrega expirada')
  if (p.estado === 'cancelado') return t('Cancelada')
  if (pendente || p.estado === 'na_fila') return t('Na fila · aguardando')
  if (p.estado === 'entregue') return t('Recebida por ') + agente
  if (p.estado === 'respondendo') return t('Em andamento · ') + agente
  return t('Respondida por ') + agente
}

export function execucaoRelay(raw: unknown, id: string, ambiente: string): ExecucaoRelay | null {
  const meta = (raw as { relayThread?: Partial<ExecucaoRelay> } | null)?.relayThread
  if (!meta || !Number.isSafeInteger(meta.execucao) || id !== 'job:' + meta.execucao || !meta.repo || typeof meta.repo !== 'string') return null
  return { execucao: meta.execucao!, repo: meta.repo, ambiente, criada: String(meta.criada || ''),
    passo: String(meta.passo || ''), titulo: String(meta.titulo || '').slice(0, 200) }
}

export function conversaJob(workspace: string, job: ExecucaoRelay): string {
  const key = JSON.stringify([workspace, job.ambiente, job.repo, job.execucao, job.criada])
  return 'job-' + createHash('sha256').update(key).digest('hex').slice(0, 48)
}

function linhas(p: Pedido): PluginChatMessage[] {
  const id = 'pedido-' + p.id
  return [
    { id, me: true, from: t('Você'), text: p.texto, at: p.criadoEm, kind: estadoEntrega(p) },
    ...(p.falas ?? []).map((m, i) => ({ id: id + '-m' + i, me: true, from: t('Você'), text: m.texto, at: m.at,
      kind: estadoEntrega(p, i >= (p.falas?.length ?? 0) - p.novas.length) })),
    ...p.respostas.map((r, i) => ({ id: id + '-r' + i, from: r.de === 'vvpost' ? 'Central' : p.agenteNome || 'Agente',
      text: [r.texto, ...(r.opcoes ?? []).map(o => o.rotulo)].join('\n'), at: r.at,
      kind: r.erro ? 'erro' : r.pergunta ? 'pergunta' : r.final ? 'resposta' : 'progresso' }))
  ]
}

// As mensagens continuam na thread mesmo após a remoção de entregas antigas da fila.
export class ConversasExecucao {
  constructor(private readonly queue: RelayPedidos, private readonly dir: string) {
    queue.onChange(p => {
      if (!p?.thread || !/^job-[a-f0-9]{48}$/.test(p.conversa)) return
      const file = join(dir, p.conversa + '.json')
      const msgs = this.ler(p.conversa)
      const atuais = linhas(p)
      const ids = new Set(atuais.map(m => m.id))
      const todas = [...msgs.filter(m => !ids.has(m.id)), ...atuais].sort(ordem).slice(-500)
      mkdirSync(dir, { recursive: true })
      writeFileSync(file + '.tmp', JSON.stringify(todas), { mode: 0o600 })
      renameSync(file + '.tmp', file)
    })
  }

  private ler(key: string): PluginChatMessage[] {
    try { return JSON.parse(readFileSync(join(this.dir, key + '.json'), 'utf8')) }
    catch (err) { if ((err as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw err }
  }

  view(workspace: string, job: ExecucaoRelay, original: PluginChatView, ativo: boolean): PluginChatView {
    const key = conversaJob(workspace, job)
    const local = new Map(this.ler(key).map(m => [m.id, m]))
    for (const p of this.queue.daConversa(key)) for (const msg of linhas(p)) local.set(msg.id, msg)
    const aberto = this.queue.abertoDa(key)
    const pergunta = aberto?.estado === 'esperando' ? aberto.respostas.at(-1) : undefined
    const opcoes = ativo && aberto ? (pergunta?.opcoes ?? []).flatMap((o, i) =>
      pergunta?.de === 'vvpost' && o.id.endsWith(':sozinho') ? [] :
        [{ id: 'relay-opcao:' + aberto.id + ':' + aberto.respostas.length + ':' + i, label: o.rotulo }]) : []
    return {
      ...original,
      actions: [...opcoes, ...original.actions],
      messages: [...original.messages.filter(m => !local.size || m.id !== 'relay-vazio'), ...local.values()].sort(ordem),
      ...(ativo && { compose: { placeholder: t('Mensagem para o agente desta execução'), to: [{ value: 'relay', label: t('Agente do relay') }] } })
    }
  }

  escolher(workspace: string, job: ExecucaoRelay, acao: string): void {
    const match = /^relay-opcao:(\d+):(\d+):(\d+)$/.exec(acao)
    const aberto = this.queue.abertoDa(conversaJob(workspace, job))
    const ultima = aberto?.respostas.at(-1)
    const opcao = match && ultima?.opcoes?.[Number(match[3])]
    if (!match || !opcao || !aberto || aberto.estado !== 'esperando' || aberto.id !== Number(match[1]) ||
        aberto.respostas.length !== Number(match[2]) || (ultima?.de === 'vvpost' && opcao.id.endsWith(':sozinho'))) {
      throw new Error(t('A pergunta não está mais aberta nesta conversa.'))
    }
    const result = this.queue.mensagem(aberto.id, opcao.rotulo, opcao.id)
    if (!result.ok) throw new Error(result.error)
  }

  enviar(workspace: string, job: ExecucaoRelay, original: PluginChatView, texto: string): void {
    if (!texto.trim() || texto.length > MAX_TEXTO) throw new Error(t('Confira o tamanho da mensagem.'))
    const conversa = conversaJob(workspace, job)
    const open = this.queue.abertoDa(conversa)
    if (open) {
      const result = this.queue.mensagem(open.id, texto)
      if (!result.ok) throw new Error(result.error)
      return
    }
    const historico = this.view(workspace, job, original, false).messages.filter(m => m.id !== 'relay-vazio')
      .slice(-12).map(m => ({ de: m.me ? 'pessoa' : m.from, texto: m.text }))
    this.queue.criar({ conversa, workspace, texto, historico, thread: job, subagente: false })
  }
}

function ordem(a: PluginChatMessage, b: PluginChatMessage): number {
  return (Date.parse(a.at ?? '') || 0) - (Date.parse(b.at ?? '') || 0)
}
