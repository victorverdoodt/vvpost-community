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
 *
 * A alternativa é o GitHub: com a conta do GitHub entrada no VVPost, a campainha abre um PR rascunho "VVPost relay (não
 * juntar)" na branch vvpost-relay de um repositório privado que a pessoa escolhe, e cada toque é um comentário nele com
 * a mesma mensagem. O gatilho do agente é "comentário novo no PR". Um canal de cada vez: escolher um tira o outro.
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
/** O aviso de acesso liberado (sem pedido esperando) vale por este tempo: com o túnel fora, depois disso não toca mais. */
export const ACESSO_MS = 10 * 60_000
/** A conferência periódica (insistência, teste sem resposta, a rede de volta). */
export const TICK_MS = 15_000
/** O repositório do GitHub da campainha: dono/nome. */
export const GITHUB_REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/
/** A branch e o título do PR da campainha do GitHub. */
export const GITHUB_BRANCH = 'vvpost-relay'
export const GITHUB_TITULO = 'VVPost relay (não juntar)' // i18n-ignore: título do PR no GitHub

export interface CampainhaCofre {
  disponivel(): boolean
  cifrar(texto: string): string
  decifrar(cifrado: string): string
}

export type CampainhaPost = (url: string, body: string) => Promise<{ status: number; text: string }>
/** Uma chamada à API do GitHub com o token da conta (o corpo em JSON). */
export type CampainhaGitHubApi = (method: string, path: string, token: string, body?: unknown) => Promise<{ status: number; json: unknown }>

export interface CampainhaOptions {
  cofre?: CampainhaCofre
  post?: CampainhaPost
  /** O túnel no ar: sem ele o agente não alcança o VVPost, então não adianta acordá-lo. */
  pronto?: () => boolean
  now?: () => number
  /** Sem a conferência periódica (testes chamam verificar). */
  semTick?: boolean
  /** O token da conta do GitHub entrada no VVPost (null sem conta). */
  githubToken?: () => Promise<string | null>
  githubApi?: CampainhaGitHubApi
}

export interface CampainhaErro {
  tipo: 'recusado' | 'rede'
  /** O código curto do Slack (no_service, channel_is_archived...), o status HTTP ou, no GitHub, sem_conta. */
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
  canal: 'slack' | 'github' | null
  /** O webhook mascarado (só o fim). */
  mascarado?: string
  /** A campainha do GitHub: o repositório e o número do PR dos comentários. */
  github?: { repo: string; pr: number }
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
  github?: { repo: string; pr: number }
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

/** As recusas do GitHub que a conversa explica. */
export function githubErroTexto(codigo: string): string {
  if (codigo === 'sem_conta') return t('o VVPost não tem conta do GitHub entrada (entre no Explorador)')
  if (codigo === '401') return t('a conta do GitHub do VVPost expirou ou saiu')
  if (codigo === '403') return t('o GitHub recusou o comentário (sem permissão no repositório ou limite de uso)')
  if (codigo === '404' || codigo === '410') return t('o repositório ou o PR da campainha não existe mais')
  return t('o GitHub recusou ({code})', { code: codigo })
}

const defaultGitHubApi: CampainhaGitHubApi = async (method, path, token, body) => {
  const r = await fetch(`https://api.github.com${path}`, {
    method,
    headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${token}`, 'user-agent': 'vvpost', ...(body !== undefined && { 'content-type': 'application/json' }) },
    ...(body !== undefined && { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(15_000)
  })
  return { status: r.status, json: await r.json().catch(() => null) }
}

const ok = (status: number) => status >= 200 && status < 300
const campo = (v: unknown, k: string): unknown => (v && typeof v === 'object' ? (v as Record<string, unknown>)[k] : undefined)

const defaultPost: CampainhaPost = async (url, body) => {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(15_000) })
  return { status: r.status, text: (await r.text().catch(() => '')).slice(0, 200) }
}

export class RelayCampainha {
  private webhook: string | null = null
  private github: { repo: string; pr: number } | null = null
  /** A etapa da esteira do VVBuilder que espera o relay (a vigia do services.ts conta): toca como um pedido. */
  private etapaAviso: (Aviso & { tarefa: string }) | null = null
  /** O aviso de acesso liberado (acordar sem pedido esperando): até quando ainda vale tocar por ele; 0, nenhum. */
  private acessoAte = 0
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
  private readonly githubApi: CampainhaGitHubApi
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
    this.githubApi = options.githubApi ?? defaultGitHubApi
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
    if (v.github && typeof v.github.repo === 'string' && GITHUB_REPO.test(v.github.repo) && Number.isInteger(v.github.pr) && v.github.pr > 0) {
      this.github = { repo: v.github.repo, pr: v.github.pr }
      return
    }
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
      ...(this.github && { github: this.github }),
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
    return !!this.webhook || !!this.github
  }

  /** O canal em uso, para notar uma troca durante um toque. */
  private alvo(): string | null {
    return this.webhook ?? (this.github ? `github:${this.github.repo}#${this.github.pr}` : null) // i18n-ignore: chave interna
  }

  estado(): CampainhaEstado {
    return {
      canal: this.webhook ? 'slack' : this.github ? 'github' : null,
      ...(this.webhook && { mascarado: mascarar(this.webhook) }),
      ...(this.github && { github: { ...this.github } }),
      // O GitHub não guarda segredo: o token é o da conta do VVPost, lido a cada toque.
      guardado: this.github ? true : this.guardado,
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
    this.github = null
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

  /**
   * Usar o GitHub: com a conta do GitHub do VVPost, acha (ou abre) o PR rascunho da campainha na branch vvpost-relay
   * do repositório privado e toca o teste. Só repositório privado: os comentários ficam fora da vista de quem não é do
   * repositório. Tira o webhook do Slack.
   */
  async definirGitHub(repoTexto: string): Promise<{ ok: boolean; message: string }> {
    const repo = repoTexto.trim().replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/+$/, '')
    if (!GITHUB_REPO.test(repo)) return { ok: false, message: t('Escreva o repositório como dono/nome (por exemplo, victor/vvpost-relay).') }
    const token = await this.options.githubToken?.().catch(() => null)
    if (!token) return { ok: false, message: t('Entre com a conta do GitHub no VVPost (no Explorador) antes de usar o GitHub como campainha.') }
    const api = this.githubApi
    const falha = (status: number) =>
      status === 0 || status === 429 || status >= 500
        ? t('O GitHub não respondeu: tente de novo em instantes.')
        : t('A campainha não ficou pronta: {why}.', { why: githubErroTexto(String(status)) })
    let r: { status: number; json: unknown }
    try {
      r = await api('GET', `/repos/${repo}`, token)
      if (!ok(r.status)) return { ok: false, message: falha(r.status) }
      if (campo(r.json, 'private') !== true) return { ok: false, message: t('Use um repositório privado: os comentários da campainha ficam visíveis para quem vê o repositório.') }
      if (campo(campo(r.json, 'permissions'), 'push') === false) return { ok: false, message: t('A conta do GitHub do VVPost não pode escrever nesse repositório.') }
      const base = String(campo(r.json, 'default_branch') ?? 'main')
      const owner = repo.split('/')[0]!
      // O PR da campainha que já está aberto (de uma vez anterior) serve.
      r = await api('GET', `/repos/${repo}/pulls?state=open&head=${encodeURIComponent(`${owner}:${GITHUB_BRANCH}`)}`, token)
      let pr = Array.isArray(r.json) && r.json.length ? Number(campo(r.json[0], 'number')) : 0
      if (!pr) {
        r = await api('GET', `/repos/${repo}/git/ref/heads/${encodeURIComponent(base)}`, token)
        const sha = campo(campo(r.json, 'object'), 'sha')
        if (!ok(r.status) || typeof sha !== 'string') return { ok: false, message: t('O repositório precisa de um primeiro commit na branch {base}.', { base }) }
        r = await api('POST', `/repos/${repo}/git/refs`, token, { ref: `refs/heads/${GITHUB_BRANCH}`, sha })
        // 422: a branch já existe (de uma vez anterior): segue com ela.
        if (!ok(r.status) && r.status !== 422) return { ok: false, message: falha(r.status) }
        r = await api('GET', `/repos/${repo}/contents/.vvpost-relay.md?ref=${GITHUB_BRANCH}`, token)
        if (r.status === 404) {
          const texto = 'Este PR é a campainha do relay do VVPost: cada comentário "VVPost: pedido N" acorda o agente. Não junte.\n' // i18n-ignore: arquivo no GitHub
          r = await api('PUT', `/repos/${repo}/contents/.vvpost-relay.md`, token, { message: 'VVPost relay', content: Buffer.from(texto).toString('base64'), branch: GITHUB_BRANCH }) // i18n-ignore: commit no GitHub
          if (!ok(r.status)) return { ok: false, message: falha(r.status) }
        }
        r = await api('POST', `/repos/${repo}/pulls`, token, {
          title: GITHUB_TITULO,
          head: GITHUB_BRANCH,
          base,
          draft: true,
          body: 'A campainha do relay do VVPost: cada comentário "VVPost: pedido N" acorda o agente pelo gatilho de comentário no PR. Não junte.' // i18n-ignore: corpo do PR no GitHub
        })
        pr = Number(campo(r.json, 'number'))
        if (!ok(r.status) || !Number.isInteger(pr) || pr <= 0) return { ok: false, message: falha(r.status) }
      }
      this.github = { repo, pr }
    } catch {
      return { ok: false, message: t('O GitHub não respondeu: tente de novo em instantes.') }
    }
    this.webhook = null
    this.guardado = false
    this.erro = undefined
    this.redeAte = 0
    this.eventosOk = undefined
    this.save()
    this.changed()
    const out = await this.testar()
    if (!out.ok) return out
    return { ok: true, message: t('Campainha ligada no PR {pr} de {repo}: teste comentado. Quando o agente responder ao teste, a tela do MCP mostra Eventos ok.', { pr: this.github!.pr, repo }) }
  }

  /** Tira a campainha (o webhook ou o GitHub). O PR do GitHub fica: a pessoa fecha quando quiser. */
  remover(): void {
    this.webhook = null
    this.github = null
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
    if (!this.ligada()) return { ok: false, message: t('Cole o webhook do Slack antes de testar.') }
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
    if (!this.ligada()) return { ok: false, message: t('A campainha não está ligada.') }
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
    if (this.erro.tipo === 'rede') return this.github ? t('A campainha não tocou (o GitHub não respondeu); tento de novo em 1 min.') : t('A campainha não tocou (o Slack não respondeu); tento de novo em 1 min.')
    return t('A campainha falhou: {why}. O pedido fica na fila.', { why: this.github ? githubErroTexto(this.erro.codigo) : slackErroTexto(this.erro.codigo) })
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
    // O que espera o agente: o pedido na fila e o que já está com ele mas ganhou resposta da pessoa (mensagem ou opção).
    const fila = this.queue.pendentes()
    const ids = new Set(fila.map((p) => p.id))
    // O que saiu da fila (o agente pegou, a pessoa cancelou) para de tocar; se voltar, começa de novo.
    for (const id of [...this.avisos.keys()]) if (!ids.has(id)) this.avisos.delete(id)
    for (const id of [...this.naoAtendeu]) if (!ids.has(id)) this.naoAtendeu.delete(id)
    const etapa = this.etapaAviso
    if (this.acessoAte && (fila.length || now >= this.acessoAte)) this.acessoAte = 0
    const acesso = this.acessoAte > 0
    if (!this.ligada() || this.tocando || (!fila.length && !etapa && !acesso)) return 'nada'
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
    if (!devidos.length && !etapaDevida && !acesso) return 'nada'
    if (!forcar && now - this.ultimoMs < JUNTA_MS) return 'nada'
    const r = await this.tocar(devidos, etapaDevida, acesso && !devidos.length && !etapaDevida)
    return r === 'ok' ? 'ok' : 'erro'
  }

  /**
   * A pessoa respondeu fora da fila (aprovou o acesso do chat no pareamento): o agente que esperava precisa saber agora.
   * Os pedidos que esperam tocam já (sem esperar a insistência de 5, 15 ou 30 minutos, e mesmo os que ele não atendeu);
   * sem pedido esperando, um toque só diz "acesso liberado", para o agente seguir o que fazia.
   */
  acordar(): void {
    const now = this.now()
    const fila = this.queue.pendentes()
    for (const p of fila) {
      const a = this.avisos.get(p.id)
      if (a) a.proximo = Math.min(a.proximo, now)
      else this.avisos.set(p.id, { toques: 0, proximo: now })
      this.naoAtendeu.delete(p.id)
    }
    if (!fila.length) this.acessoAte = now + ACESSO_MS
    this.changed()
    void this.verificar()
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

  /** Um toque (no Slack ou no PR do GitHub) pelos pedidos e pela etapa da esteira; conta a insistência de cada um. */
  private async tocar(ids: number[], etapa = false, acesso = false): Promise<'ok' | 'erro' | 'teto'> {
    const alvo = this.alvo()
    const webhook = this.webhook
    const github = this.github
    if (!alvo) return 'erro'
    const now = this.now()
    while (this.toquesHora.length && now - this.toquesHora[0]! >= 60 * 60_000) this.toquesHora.shift()
    if (this.toquesHora.length >= TETO_HORA) return 'teto'
    this.toquesHora.push(now)
    this.tocando = true
    const sorted = [...ids].sort((a, b) => a - b)
    // A mensagem do gatilho leva só números: nada do texto, do projeto ou da etapa.
    const partes = [
      ...(sorted.length ? [sorted.length === 1 ? `pedido ${sorted[0]}` : `pedidos ${sorted.join(', ')}`] : []), // i18n-ignore: mensagem do gatilho
      ...(etapa ? ['etapa da esteira'] : []), // i18n-ignore: mensagem do gatilho
      ...(acesso ? ['acesso liberado'] : []) // i18n-ignore: mensagem do gatilho
    ]
    const text = `VVPost: ${partes.join(' e ')}` // i18n-ignore: mensagem do gatilho
    let status = 0
    let body = ''
    try {
      if (webhook) {
        const r = await this.post(webhook, JSON.stringify({ text }))
        status = r.status
        body = r.text.trim()
      } else if (github) {
        const token = await this.options.githubToken?.().catch(() => null)
        if (!token) {
          status = -1
          body = 'sem_conta'
        } else {
          const r = await this.githubApi('POST', `/repos/${github.repo}/issues/${github.pr}/comments`, token, { body: text })
          status = r.status
        }
      }
    } catch {
      status = 0
    } finally {
      this.tocando = false
    }
    // O canal pode ter sido trocado ou tirado durante o POST: o resultado não vale para o novo.
    if (this.alvo() !== alvo) return 'erro'
    if (status >= 200 && status < 300) {
      this.ultimoMs = now
      this.ultimoToque = { at: this.iso(now), pedidos: sorted }
      this.erro = undefined
      if (acesso) this.acessoAte = 0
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
      this.erro = { tipo: 'recusado', codigo: body === 'sem_conta' || (webhook && SLACK_CODIGO.test(body)) ? body : String(status), at: this.iso(now) }
    }
    this.changed()
    return 'erro'
  }
}
