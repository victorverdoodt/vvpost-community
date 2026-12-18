import { randomInt } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { t } from '../i18n'
import type { Pedido, RelayPedidos } from './pedidos'

/**
 * A campainha do relay (docs/mcp.md, "Campainha"): quando a central manda um pedido e o agente do relay (o dots, por
 * exemplo) está parado, o VVPost posta "VVPost: pedido 42" num canal do Slack pelo webhook de entrada que a pessoa colou.
 * O gatilho do agente nesse canal o acorda, e ele busca o pedido pelo MCP (proximo_pedido). A mensagem leva só o número:
 * nem o texto do pedido, nem projeto, nem workspace.
 *
 * Quando toca: só com o agente parado (RelayPedidos.agenteAtivo), 30 segundos depois de o pedido entrar na fila (ele
 * pode estar no meio de uma chamada), com o túnel no ar. Junta pedidos em sequência num toque (no máximo um por minuto),
 * insiste em 5, 15 e 30 minutos se ninguém pegar e, depois do quarto toque, diz que o agente não atendeu. Teto de 30
 * toques por hora.
 *
 * O webhook é segredo (quem tem posta no canal): fica cifrado pelo cofre do sistema (safeStorage) em
 * <userData>/relay/campainha.json; sem cofre, só na memória até fechar o VVPost. Nunca vai para log, MCP ou página.
 */

/** O formato do webhook de entrada do Slack. */
export const SLACK_WEBHOOK = /^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9]{6,20}\/[A-Za-z0-9]{6,20}\/[A-Za-z0-9]{16,40}$/
/** Um webhook do Slack no meio de um texto (para não deixar um colado na conversa ir ao agente). */
export const SLACK_WEBHOOK_IN_TEXT = /https:\/\/hooks\.slack\.com\/services\/\S+/
/** O pedido acabou de entrar: espera antes de tocar (o agente pode estar no meio de uma chamada). */
export const GRACA_MS = 30_000
/** No máximo um toque por minuto: pedidos em sequência viram um toque. */
export const JUNTA_MS = 60_000
/** Depois de cada toque sem ninguém pegar, o próximo: 5, 15 e 30 minutos (o quarto toque, 50 minutos depois do primeiro). */
export const INSISTE_MS: readonly number[] = [5 * 60_000, 15 * 60_000, 30 * 60_000]
/** Depois do último toque, quanto esperar até dizer que o agente não atendeu. */
export const ULTIMA_ESPERA_MS = 10 * 60_000
export const TETO_HORA = 30
/** Slack fora do ar ou sem internet: tenta de novo em 1 minuto. */
export const REDE_MS = 60_000
/** O teste espera a resposta do agente por 10 minutos. */
export const TESTE_MS = 10 * 60_000
/** A conversa reservada dos pedidos de teste: nenhuma conversa da central tem esse id. */
export const TESTE_CONVERSA = 'relay-teste'
/** A conferência periódica (insistência, teste sem resposta, a rede de volta). */
export const TICK_MS = 15_000

export interface CampainhaCofre {
  disponivel(): boolean
  cifrar(texto: string): string
  decifrar(cifrado: string): string
}

export type CampainhaPost = (url: string, body: string) => Promise<{ status: number; text: string }>

export interface CampainhaOptions {
  cofre?: CampainhaCofre
  post?: CampainhaPost
  /** O túnel no ar: sem ele o agente não alcança o VVPost, então não adianta acordá-lo. */
  pronto?: () => boolean
  now?: () => number
  /** Sem a conferência periódica (testes chamam verificar). */
  semTick?: boolean
}

export interface CampainhaErro {
  tipo: 'recusado' | 'rede'
  /** O código curto do Slack (no_service, channel_is_archived...) ou o status HTTP. */
  codigo: string
  at: string
}

export interface CampainhaTeste {
  pedido: number
  codigo: string
  enviadoEm: string
  estado: 'esperando' | 'ok' | 'sem_resposta'
  voltaS?: number
}

/** O que a tela do MCP e a central mostram (sem o webhook). */
export interface CampainhaEstado {
  canal: 'slack' | null
  /** O webhook mascarado (só o fim). */
  mascarado?: string
  /** false: sem o cofre do sistema, vale até fechar o VVPost. */
  guardado: boolean
  ultimoToque?: { at: string; pedidos: number[] }
  erro?: CampainhaErro
  teste?: CampainhaTeste
  /** A última vez que o agente respondeu ao teste (a lista de conferência mostra "Eventos · ok"). */
  eventosOk?: { at: string; voltaS: number }
  /** Os pedidos que tocaram 4 vezes sem ninguém pegar. */
  naoAtendeu: number[]
  /** A pessoa pediu para a central não mostrar o aviso "sem campainha". */
  semAviso: boolean
}

interface Arquivo {
  slack?: { webhook: string; cifrado: true }
  eventosOk?: { at: string; voltaS: number }
  semAviso?: boolean
}

interface Aviso {
  /** Quando o primeiro toque saiu (o relógio da insistência). */
  primeiro?: number
  toques: number
  /** Quando pode tocar de novo por este pedido. */
  proximo: number
  tocadoEm?: string
}

const SLACK_CODIGO = /^[a-z_]{2,40}$/

export function mascarar(webhook: string): string {
  return `hooks.slack.com/services/…${webhook.slice(-4)}` // i18n-ignore
}

/** Os códigos de recusa do Slack que a conversa explica. */
export function slackErroTexto(codigo: string): string {
  if (codigo === 'no_service' || codigo === 'invalid_token' || codigo === '404' || codigo === '403') return t('o webhook foi revogado ou não existe mais')
  if (codigo === 'channel_is_archived') return t('o canal do webhook foi arquivado')
  if (codigo === 'channel_not_found') return t('o canal do webhook não existe mais')
  if (codigo === 'action_prohibited') return t('o administrador do Slack bloqueou o webhook')
  return t('o Slack recusou ({code})', { code: codigo })
}

const defaultPost: CampainhaPost = async (url, body) => {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(15_000) })
  return { status: r.status, text: (await r.text().catch(() => '')).slice(0, 200) }
}

export class RelayCampainha {
  private webhook: string | null = null
  /** A etapa da esteira do VVBuilder que espera o relay (a vigia do services.ts conta): toca como um pedido. */
  private etapaAviso: (Aviso & { tarefa: string }) | null = null
  private guardado = false
  private semAviso = false
  private eventosOk: CampainhaEstado['eventosOk']
  private erro: CampainhaErro | undefined
  private redeAte = 0
  private teste: CampainhaTeste | undefined
  private ultimoToque: CampainhaEstado['ultimoToque']
  private ultimoMs = 0
  private readonly toquesHora: number[] = []
  private readonly avisos = new Map<number, Aviso>()
  private readonly naoAtendeu = new Set<number>()
  private readonly listeners = new Set<() => void>()
  private readonly now: () => number
  private readonly post: CampainhaPost
  private readonly pronto: () => boolean
  private tocando = false
  private readonly timer: ReturnType<typeof setInterval> | null
  private readonly off: () => void

  /** file: <userData>/relay/campainha.json; null só em memória (testes). */
  constructor(
    private readonly file: string | null,
    private readonly queue: RelayPedidos,
    private readonly options: CampainhaOptions = {}
  ) {
    this.now = options.now ?? Date.now
    this.post = options.post ?? defaultPost
    this.pronto = options.pronto ?? (() => true)
    this.load()
    this.off = queue.onChange((p) => {
      this.notarTeste(p)
      void this.verificar()
    })
    this.timer = options.semTick ? null : setInterval(() => void this.verificar(), TICK_MS)
    this.timer?.unref?.()
  }

  dispose(): void {
    this.off()
    if (this.timer) clearInterval(this.timer)
  }

  private iso(ms = this.now()): string {
    return new Date(ms).toISOString()
  }

  private load(): void {
    if (!this.file) return
    let v: Arquivo
    try {
      v = JSON.parse(readFileSync(this.file, 'utf8')) as Arquivo
    } catch {
      return
    }
    this.semAviso = v.semAviso === true
    if (v.eventosOk && typeof v.eventosOk.at === 'string' && typeof v.eventosOk.voltaS === 'number') this.eventosOk = v.eventosOk
    const cofre = this.options.cofre
    if (v.slack && typeof v.slack.webhook === 'string' && cofre?.disponivel()) {
      try {
        const url = cofre.decifrar(v.slack.webhook)
        if (SLACK_WEBHOOK.test(url)) {
          this.webhook = url
          this.guardado = true
        }
      } catch {
        // O cofre mudou (outra conta, outra máquina): a pessoa cola de novo.
      }
    }
  }

  private save(): void {
    if (!this.file) return
    const cofre = this.options.cofre
    const out: Arquivo = {
      ...(this.webhook && this.guardado && cofre && { slack: { webhook: cofre.cifrar(this.webhook), cifrado: true as const } }),
      ...(this.eventosOk && { eventosOk: this.eventosOk }),
      ...(this.semAviso && { semAviso: true })
    }
    mkdirSync(dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    writeFileSync(tmp, JSON.stringify(out, null, 2), { encoding: 'utf8', mode: 0o600 })
    renameSync(tmp, this.file)
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private changed(): void {
    for (const l of [...this.listeners]) l()
  }

  ligada(): boolean {
    return !!this.webhook
  }

  estado(): CampainhaEstado {
    return {
      canal: this.webhook ? 'slack' : null,
      ...(this.webhook && { mascarado: mascarar(this.webhook) }),
      guardado: this.guardado,
      ...(this.ultimoToque && { ultimoToque: this.ultimoToque }),
      ...(this.erro && { erro: this.erro }),
      ...(this.teste && { teste: this.teste }),
      ...(this.eventosOk && { eventosOk: this.eventosOk }),
      naoAtendeu: [...this.naoAtendeu],
      semAviso: this.semAviso
    }
  }

  /** O que a conversa do pedido mostra: quando a campainha tocou por ele e se o agente não atendeu. */
  doPedido(id: number): { tocadoEm?: string; naoAtendeu: boolean } {
    const a = this.avisos.get(id)
    return { ...(a?.tocadoEm && { tocadoEm: a.tocadoEm }), naoAtendeu: this.naoAtendeu.has(id) }
  }

  /** Colar webhook do Slack: confere o formato, guarda (cifrado) e toca o teste. */
  async definirSlack(url: string): Promise<{ ok: boolean; message: string }> {
    const webhook = url.trim()
    if (!SLACK_WEBHOOK.test(webhook)) return { ok: false, message: t('Isso não é um webhook do Slack: o endereço começa com https://hooks.slack.com/services/ e tem três partes depois.') }
    this.webhook = webhook
    this.guardado = !!this.options.cofre?.disponivel()
    this.erro = undefined
    this.redeAte = 0
    this.eventosOk = undefined
    this.save()
    this.changed()
    const out = await this.testar()
    if (!out.ok) return out
    return {
      ok: true,
      message: this.guardado
        ? t('Campainha ligada: teste enviado ao canal. Quando o agente responder ao teste, a tela do MCP mostra Eventos ok.')
        : t('Campainha ligada até fechar o VVPost (este sistema não tem cofre para guardar o webhook): teste enviado ao canal.')
    }
  }

  /** Tira o webhook. */
  remover(): void {
    this.webhook = null
    this.guardado = false
    this.erro = undefined
    this.teste = undefined
    this.eventosOk = undefined
    this.avisos.clear()
    this.naoAtendeu.clear()
    this.save()
    this.changed()
  }

  /** Não mostrar de novo (o aviso "sem campainha" da central); false volta a mostrar. */
  ocultarAviso(sim = true): void {
    this.semAviso = sim
    this.save()
    this.changed()
  }

  /**
   * Testar: um pedido de teste com um código (T-4821) e um toque na hora. O agente acordado pega o teste e responde o
   * código; a tela marca Eventos ok com o tempo da volta. Sem resposta em 10 minutos, o teste sai da fila.
   */
  async testar(): Promise<{ ok: boolean; message: string }> {
    if (!this.webhook) return { ok: false, message: t('Cole o webhook do Slack antes de testar.') }
    if (this.teste?.estado === 'esperando') this.queue.cancelar(this.teste.pedido)
    const codigo = `T-${randomInt(1000, 10000)}`
    const p = this.queue.criar({
      conversa: TESTE_CONVERSA,
      workspace: '',
      texto: `Teste da campainha do VVPost: responda com o código ${codigo}.`, // i18n-ignore: vai ao agente pelo MCP
      subagente: false,
      teste: codigo
    })
    this.teste = { pedido: p.id, codigo, enviadoEm: this.iso(), estado: 'esperando' }
    this.erro = undefined
    this.redeAte = 0
    const r = await this.tocar([p.id])
    this.changed()
    if (r === 'ok') return { ok: true, message: t('Teste enviado ao canal: esperando o agente responder.') }
    if (r === 'teto') return { ok: false, message: t('A campainha já tocou 30 vezes na última hora: tente de novo mais tarde.') }
    return { ok: false, message: this.erroTexto() }
  }

  /** Tentar agora: esquece a espera da rede (ou a recusa, depois de a pessoa conferir o Slack) e toca o que está na fila. */
  async tentarAgora(): Promise<{ ok: boolean; message: string }> {
    if (!this.webhook) return { ok: false, message: t('A campainha não está ligada.') }
    this.erro = undefined
    this.redeAte = 0
    this.ultimoMs = 0
    for (const a of this.avisos.values()) a.proximo = Math.min(a.proximo, this.now())
    const r = await this.verificar(true)
    this.changed()
    if (r === 'ok') return { ok: true, message: t('Campainha tocada.') }
    if (r === 'erro') return { ok: false, message: this.erroTexto() }
    return { ok: true, message: t('Nada na fila para tocar.') }
  }

  /** Tocar de novo um pedido que o agente não atendeu: a insistência recomeça. */
  async tocarDeNovo(id: number): Promise<{ ok: boolean; message: string }> {
    this.naoAtendeu.delete(id)
    this.avisos.delete(id)
    const p = this.queue.get(id)
    if (!p || p.estado !== 'na_fila') return { ok: false, message: t('Esse pedido não está mais na fila.') }
    this.avisos.set(id, { toques: 0, proximo: this.now() })
    return this.tentarAgora()
  }

  erroTexto(): string {
    if (!this.erro) return ''
    if (this.erro.tipo === 'rede') return t('A campainha não tocou (o Slack não respondeu); tento de novo em 1 min.')
    return t('A campainha falhou: {why}. O pedido fica na fila.', { why: slackErroTexto(this.erro.codigo) })
  }

  /** O pedido do teste voltou: com o código, Eventos ok. */
  private notarTeste(p: Pedido | null): void {
    const tst = this.teste
    if (!tst || tst.estado !== 'esperando' || !p || p.id !== tst.pedido) return
    if (p.estado === 'concluido' || p.estado === 'esperando') {
      const respondeu = p.respostas.some((r) => r.texto.includes(tst.codigo))
      if (!respondeu) return
      const voltaS = Math.max(0, Math.round((this.now() - Date.parse(tst.enviadoEm)) / 1000))
      tst.estado = 'ok'
      tst.voltaS = voltaS
      this.eventosOk = { at: this.iso(), voltaS }
      if (p.estado === 'esperando') this.queue.cancelar(p.id)
      this.save()
      this.changed()
    } else if (p.estado === 'cancelado' || p.estado === 'expirado' || p.estado === 'falhou') {
      tst.estado = 'sem_resposta'
      this.changed()
    }
  }

  /**
   * A conta de quando tocar; roda a cada mudança da fila, a cada 15 s e quando o túnel muda. forcar: sem a carência
   * e com o agente ativo (Tentar agora).
   */
  async verificar(forcar = false): Promise<'ok' | 'erro' | 'nada'> {
    const now = this.now()
    const tst = this.teste
    if (tst?.estado === 'esperando' && now - Date.parse(tst.enviadoEm) >= TESTE_MS) {
      tst.estado = 'sem_resposta'
      this.queue.cancelar(tst.pedido)
      this.changed()
    }
    const fila = this.queue.pendentes().filter((p) => p.estado === 'na_fila')
    const ids = new Set(fila.map((p) => p.id))
    // O que saiu da fila (o agente pegou, a pessoa cancelou) para de tocar; se voltar, começa de novo.
    for (const id of [...this.avisos.keys()]) if (!ids.has(id)) this.avisos.delete(id)
    for (const id of [...this.naoAtendeu]) if (!ids.has(id)) this.naoAtendeu.delete(id)
    const etapa = this.etapaAviso
    if (!this.webhook || this.tocando || (!fila.length && !etapa)) return 'nada'
    for (const p of fila) if (!this.avisos.has(p.id)) this.avisos.set(p.id, { toques: 0, proximo: now + GRACA_MS })
    if (!this.pronto() || this.erro?.tipo === 'recusado' || now < this.redeAte) return 'nada'
    if (!forcar && this.queue.agenteAtivo()) return 'nada'
    const devidos: number[] = []
    let desistiu = false
    for (const p of fila) {
      const a = this.avisos.get(p.id)!
      if (this.naoAtendeu.has(p.id)) continue
      if (!forcar && a.proximo > now) continue
      if (a.toques > INSISTE_MS.length) {
        this.naoAtendeu.add(p.id)
        desistiu = true
        continue
      }
      devidos.push(p.id)
    }
    if (desistiu) this.changed()
    // A etapa insiste como um pedido (5, 15 e 30 min) e depois para: a esteira mostra a etapa parada.
    const etapaDevida = !!etapa && etapa.toques <= INSISTE_MS.length && (forcar || etapa.proximo <= now)
    if (!devidos.length && !etapaDevida) return 'nada'
    if (!forcar && now - this.ultimoMs < JUNTA_MS) return 'nada'
    return (await this.tocar(devidos, etapaDevida)) === 'ok' ? 'ok' : 'erro'
  }

  /**
   * A vigia da esteira: a etapa que espera o relay agora (null: nenhuma). Uma etapa nova toca depois da carência, como
   * um pedido; a mesma etapa não recomeça a insistência.
   */
  etapa(tarefa: string | null): void {
    const atual = this.etapaAviso
    if (!tarefa) {
      if (atual) this.etapaAviso = null
      return
    }
    if (atual?.tarefa === tarefa) return
    this.etapaAviso = { tarefa, toques: 0, proximo: this.now() + GRACA_MS }
    void this.verificar()
  }

  /** Um toque no Slack pelos pedidos (e pela etapa da esteira); conta a insistência de cada um. */
  private async tocar(ids: number[], etapa = false): Promise<'ok' | 'erro' | 'teto'> {
    const webhook = this.webhook
    if (!webhook) return 'erro'
    const now = this.now()
    while (this.toquesHora.length && now - this.toquesHora[0]! >= 60 * 60_000) this.toquesHora.shift()
    if (this.toquesHora.length >= TETO_HORA) return 'teto'
    this.toquesHora.push(now)
    this.tocando = true
    const sorted = [...ids].sort((a, b) => a - b)
    // A mensagem do gatilho leva só números: nada do texto, do projeto ou da etapa.
    const partes = [
      ...(sorted.length ? [sorted.length === 1 ? `pedido ${sorted[0]}` : `pedidos ${sorted.join(', ')}`] : []), // i18n-ignore: mensagem do gatilho
      ...(etapa ? ['etapa da esteira'] : []) // i18n-ignore: mensagem do gatilho
    ]
    const text = `VVPost: ${partes.join(' e ')}` // i18n-ignore: mensagem do gatilho
    let status = 0
    let body = ''
    try {
      const r = await this.post(webhook, JSON.stringify({ text }))
      status = r.status
      body = r.text.trim()
    } catch {
      status = 0
    } finally {
      this.tocando = false
    }
    // O webhook pode ter sido trocado ou tirado durante o POST: o resultado não vale para o novo.
    if (this.webhook !== webhook) return 'erro'
    if (status >= 200 && status < 300) {
      this.ultimoMs = now
      this.ultimoToque = { at: this.iso(now), pedidos: sorted }
      this.erro = undefined
      for (const id of sorted) {
        const a = this.avisos.get(id) ?? { toques: 0, proximo: now }
        a.primeiro ??= now
        a.toques++
        a.tocadoEm = this.iso(now)
        a.proximo = a.toques <= INSISTE_MS.length ? now + INSISTE_MS[a.toques - 1]! : now + ULTIMA_ESPERA_MS
        this.avisos.set(id, a)
      }
      const e = etapa ? this.etapaAviso : null
      if (e) {
        e.toques++
        e.tocadoEm = this.iso(now)
        e.proximo = e.toques <= INSISTE_MS.length ? now + INSISTE_MS[e.toques - 1]! : Number.POSITIVE_INFINITY
      }
      this.changed()
      return 'ok'
    }
    if (status === 0 || status === 429 || status >= 500) {
      this.erro = { tipo: 'rede', codigo: status ? String(status) : 'rede', at: this.iso(now) }
      this.redeAte = now + REDE_MS
    } else {
      this.erro = { tipo: 'recusado', codigo: SLACK_CODIGO.test(body) ? body : String(status), at: this.iso(now) }
    }
    this.changed()
    return 'erro'
  }
}
