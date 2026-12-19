import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { t } from '../i18n'
import { esteiraModo, type EsteiraModo } from '../central/esteira'

/**
 * A fila de pedidos do relay (docs/mcp.md, "Pedidos da central"): a central do VVPost manda um pedido para o agente
 * externo (um chat na nuvem ligado ao MCP do relay, como o dots), e o agente pega e responde pelo próprio MCP, com
 * proximo_pedido e responder_pedido. Nada sai do VVPost: o agente só vê o pedido quando chama o servidor do relay
 * (pareado), então o pedido espera na fila, em disco, até ele aparecer.
 *
 * Só a central (a pessoa, pela conversa) cria pedidos. O que o agente responde é texto de agente: a conversa mostra,
 * nunca vira regra nem aprovação da pessoa.
 *
 * Estados: na_fila (esperando o agente), entregue (o agente pegou; prazo de 15 min, renovado a cada resposta parcial),
 * respondendo (mandou parciais), esperando (perguntou: espera a pessoa), concluido, cancelado (pela pessoa), expirado
 * (24 h na fila sem ninguém pegar) e falhou (o agente disse que falhou, ou pegou e sumiu 3 vezes).
 */

export type PedidoEstado = 'na_fila' | 'entregue' | 'respondendo' | 'esperando' | 'concluido' | 'cancelado' | 'expirado' | 'falhou'

export interface RelayOwner {
  identity(): string | undefined
  agents: import('./agentes').RelayAgentes
}

// Nunca aceita identidade da mensagem MCP. A sessão é revalidada inclusive após espera longa.
export function permitido(p: Pedido, owner?: RelayOwner): boolean {
  if (!owner) return true
  const id = owner.identity()
  if (!id) return false
  const destino = p.agente || (p.destino === 'controle' || p.devolucoes > 0 && !p.destino
    ? owner.agents.controlador() : p.destino || owner.agents.responsavel(p.thread?.repo || basename(p.workspace)))
  return id === destino
}

export interface PedidoOpcao {
  id: string
  rotulo: string
}

/** Uma resposta do agente (responder_pedido). */
export interface PedidoResposta {
  texto: string
  final: boolean
  at: string
  pergunta?: boolean
  opcoes?: PedidoOpcao[]
  erro?: string
  modelo?: string
  esforco?: string
  subagente?: boolean
  /** Escrita pelo VVPost, não pelo agente (o pedido de aprovação do merge_result): a conversa mostra como da Central. */
  de?: 'vvpost'
  /** Os arquivos que o agente mandou com a resposta (ids de Pedido.anexos). */
  anexos?: string[]
}

/**
 * Um arquivo do pedido, nos dois sentidos (Victor, 18/12): o que a pessoa anexou no chat (o agente baixa com
 * relay_download_attachment) e o que o agente mandou com a resposta (upload_file e responder_pedido { anexos }), que a conversa
 * mostra como anexo. O caminho é do VVPost e nunca vai ao agente.
 */
export interface PedidoAnexo {
  id: string
  nome: string
  tipo: string
  tamanho: number
  de: 'pessoa' | 'agente'
  caminho: string
}

/** Um arquivo já gravado no disco, para entrar no pedido. */
export interface AnexoArquivo {
  nome: string
  tipo?: string
  tamanho: number
  caminho: string
}

/** O que o agente vê de um anexo: sem o caminho. */
export type AnexoEntrega = Omit<PedidoAnexo, 'caminho' | 'de'>

/** Uma mensagem da pessoa no pedido em andamento (ou a opção que ela tocou), ainda não entregue ao agente. */
export interface PedidoMensagem {
  texto: string
  at: string
  opcao?: string
  /** Os arquivos que a pessoa anexou nesta mensagem (ids de Pedido.anexos). */
  anexos?: string[]
}

export interface ExecucaoRelay {
  execucao: number
  repo: string
  passo: string
  criada: string
  titulo: string
  ambiente: string
}

export interface Pedido {
  thread?: ExecucaoRelay
  destino?: string
  agente?: string
  agenteNome?: string
  falas?: PedidoMensagem[]
  delegado?: boolean
  id: number
  /** A conversa da central que criou o pedido. */
  conversa: string
  workspace: string
  titulo: string
  texto: string
  /** As últimas mensagens da conversa, para o agente ter o contexto (a central não tem sessão no agente). */
  historico: { de: string; texto: string }[]
  modelo?: string
  esforco?: string
  subagente: boolean
  estado: PedidoEstado
  criadoEm: string
  atualizadoEm: string
  /** A primeira vez que o agente pegou (o pedido inteiro já foi; dali em diante, só as mensagens novas). */
  entregueEm?: string
  /** Até quando o agente que pegou segura o pedido sem responder. */
  prazo?: string
  /** Quantas vezes o prazo venceu e o pedido voltou para a fila. */
  devolucoes: number
  novas: PedidoMensagem[]
  respostas: PedidoResposta[]
  /** Por que falhou ou expirou, para a conversa. */
  motivo?: string
  /** O teste da campainha (relay/campainha.ts): o código que o agente responde para provar que acordou. */
  teste?: string
  /** O modo da esteira do workspace (central/esteira.ts); ausente nos pedidos antigos e no teste. */
  esteira?: EsteiraModo
  /** A pessoa mudou o modo depois que o agente pegou: a próxima entrega leva o modo de novo. */
  esteiraMudou?: boolean
  /** Os arquivos do pedido, nos dois sentidos; os do texto inicial vão na entrega nova. */
  anexos?: PedidoAnexo[]
}

/** O que proximo_pedido entrega ao agente. */
export interface PedidoEntrega {
  thread?: ExecucaoRelay
  pedido: number
  /** novo: o pedido inteiro; continuacao: só as mensagens novas da pessoa num pedido que o agente já viu. */
  tipo: 'novo' | 'continuacao'
  conversa: string
  titulo: string
  texto: string
  historico?: { de: string; texto: string }[]
  mensagens?: { texto: string; opcao?: string; anexos?: AnexoEntrega[] }[]
  /** Os arquivos que a pessoa anexou ao pedido: relay_download_attachment { pedido, anexo } traz cada um. */
  anexos?: AnexoEntrega[]
  modelo?: string
  esforco?: string
  subagente: boolean
  mais_na_fila: number
  /** O teste da campainha: responder com este código. */
  teste?: string
  /** O modo da esteira do workspace: vai no pedido novo e de novo quando a pessoa muda. */
  esteira?: EsteiraModo
}

export interface NovoPedido {
  thread?: ExecucaoRelay
  destino?: string
  conversa: string
  workspace: string
  texto: string
  historico?: { de: string; texto: string }[]
  modelo?: string
  esforco?: string
  subagente?: boolean
  /** O teste da campainha (o código que o agente responde). */
  teste?: string
  esteira?: EsteiraModo
  /** Os arquivos que a pessoa anexou ao pedido (já gravados pela central). */
  anexos?: AnexoArquivo[]
}

export interface RespostaInput {
  texto: string
  final: boolean
  pergunta?: boolean
  opcoes?: PedidoOpcao[]
  erro?: string
  modelo?: string
  esforco?: string
  subagente?: boolean
  /** Os arquivos que o agente manda com a resposta (já gravados; guardarAnexos copia para a pasta do pedido). */
  anexos?: AnexoArquivo[]
}

export type Resultado = { ok: true; pedido: Pedido } | { ok: false; code: 'NOT_FOUND' | 'ENCERRADO' | 'INVALID_ARGS'; error: string }

/** A aprovação que a pessoa deu num botão do VVPost (juntar o resultado) vale por este tempo, uma vez. */
export const APROVACAO_MS = 30 * 60_000
/** As opções do pedido de aprovação do merge_result: juntar este, juntar e ligar o juntar sozinho, ou agora não. */
export const JUNTAR_OPCAO = /^juntar:(\d{1,9})(?::(sozinho|nao))?$/

/** O agente segura o pedido por 15 min sem responder; cada resposta parcial renova. */
export const PRAZO_MS = 15 * 60_000
/** Sem chamada do agente por este tempo (e sem pedido com ele), ele conta como parado. */
export const ATIVO_MS = 2 * 60_000
/** Na terceira vez que o prazo vence, o pedido falha (o agente pega e some). */
export const MAX_DEVOLUCOES = 3
/** Na fila há 24 h sem ninguém pegar: expira. */
export const EXPIRA_MS = 24 * 60 * 60_000
export const MAX_PEDIDOS = 200
export const MAX_TEXTO = 20_000
export const MAX_OPCOES = 4
/** Arquivos por pedido, nos dois sentidos. */
export const MAX_ANEXOS = 50
const MAX_HISTORICO = 12
const MAX_HISTORICO_CHARS = 600
const MAX_NOVAS = 50
const MAX_RESPOSTAS = 200

const ABERTOS: ReadonlySet<PedidoEstado> = new Set(['na_fila', 'entregue', 'respondendo', 'esperando'])
const COM_AGENTE: ReadonlySet<PedidoEstado> = new Set(['entregue', 'respondendo'])

export const pedidoAberto = (p: Pick<Pedido, 'estado'> | undefined): boolean => !!p && ABERTOS.has(p.estado)

const clean = (v: string, max: number) => v.replace(/\r\n?/g, '\n').trim().slice(0, max)
/** O texto de uma mensagem que é só arquivo. */
const semTexto = (arquivos: readonly { nome: string }[]) => `[${arquivos.map((a) => basename(a.nome)).join(', ')}]`

export interface RelayPedidosOptions {
  now?: () => number
}

export class RelayPedidos {
  private pedidos: Pedido[] = []
  private seq = 0
  private readonly listeners = new Set<(p: Pedido | null) => void>()
  private readonly now: () => number
  /** A atividade do agente, só em memória: a última chamada dele, se a última busca achou a fila vazia, quantas esperas abertas. */
  private ultimaChamada = 0
  private dormindo = false
  private escutando = 0
  /** As aprovações que a pessoa tocou nos botões do VVPost (juntar:<job>), com a hora; só em memória, uma vez cada. */
  private readonly aprovacoes = new Map<string, number>()
  /** A pasta dos anexos do agente quando a fila não tem arquivo (testes). */
  private tmp: string | undefined

  /** file: <userData>/relay/pedidos.json; null só em memória (testes). */
  constructor(
    private readonly file: string | null,
    options: RelayPedidosOptions = {}
  ) {
    this.now = options.now ?? Date.now
    this.load()
  }

  private iso(ms = this.now()): string {
    return new Date(ms).toISOString()
  }

  private load(): void {
    if (!this.file) return
    try {
      const v = JSON.parse(readFileSync(this.file, 'utf8')) as { seq?: unknown; pedidos?: unknown }
      this.pedidos = Array.isArray(v.pedidos) ? (v.pedidos as Pedido[]).filter((p) => p && typeof p.id === 'number' && typeof p.estado === 'string') : []
      this.seq = typeof v.seq === 'number' && Number.isFinite(v.seq) ? v.seq : Math.max(0, ...this.pedidos.map((p) => p.id))
    } catch {
      this.pedidos = []
    }
  }

  private save(): void {
    if (!this.file) return
    mkdirSync(dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    writeFileSync(tmp, JSON.stringify({ seq: this.seq, pedidos: this.pedidos }, null, 2), { encoding: 'utf8', mode: 0o600 })
    renameSync(tmp, this.file)
  }

  /** Avisa a cada mudança de um pedido (null: várias de uma vez, como a manutenção); devolve como parar. */
  onChange(listener: (p: Pedido | null) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private changed(p: Pedido | null): void {
    this.save()
    for (const l of [...this.listeners]) l(p)
  }

  /**
   * Os prazos: o agente que pegou e não respondeu em 15 min devolve o pedido à fila (na terceira, falha); o que ficou
   * 24 h na fila sem ninguém pegar expira. Roda antes de toda leitura e escrita.
   */
  manter(): void {
    const now = this.now()
    let mudou = false
    for (const p of this.pedidos) {
      if (COM_AGENTE.has(p.estado) && p.prazo && Date.parse(p.prazo) <= now) {
        p.devolucoes++
        delete p.agente
        delete p.agenteNome
        delete p.entregueEm
        if (p.delegado) { delete p.destino; delete p.delegado }
        p.prazo = undefined
        p.atualizadoEm = this.iso(now)
        if (p.devolucoes >= MAX_DEVOLUCOES) {
          p.estado = 'falhou'
          p.motivo = 'o agente pegou o pedido e parou de responder' // i18n-ignore: vai ao agente pelo MCP
        } else p.estado = 'na_fila'
        mudou = true
      } else if (p.estado === 'na_fila' && now - Date.parse(p.atualizadoEm) >= EXPIRA_MS) {
        p.estado = 'expirado'
        p.motivo = 'ninguém pegou o pedido em 24 h' // i18n-ignore: vai ao agente pelo MCP
        p.atualizadoEm = this.iso(now)
        mudou = true
      }
    }
    if (mudou) this.changed(null)
  }

  get(id: number): Pedido | undefined {
    this.manter()
    return this.pedidos.find((p) => p.id === id)
  }

  /** Os pedidos de uma conversa da central, do mais novo ao mais velho. */
  daConversa(conversa: string): Pedido[] {
    this.manter()
    return this.pedidos.filter((p) => p.conversa === conversa).sort((a, b) => b.id - a.id)
  }

  /**
   * A pessoa mudou o modo da esteira do workspace: os pedidos abertos dele passam a levar o modo novo (o que o agente já
   * pegou leva de novo na próxima entrega). Devolve quantos mudaram.
   */
  setEsteira(workspace: string, modo: EsteiraModo): number {
    this.manter()
    let n = 0
    for (const p of this.pedidos) {
      if (p.workspace !== workspace || !pedidoAberto(p) || p.teste || p.esteira === modo) continue
      p.esteira = modo
      if (p.entregueEm) p.esteiraMudou = true
      p.atualizadoEm = this.iso()
      n++
    }
    if (n) this.changed(null)
    return n
  }

  /** O pedido aberto da conversa, se houver (a mensagem nova da pessoa vai nele). */
  abertoDa(conversa: string): Pedido | undefined {
    return this.daConversa(conversa).find((p) => pedidoAberto(p))
  }

  /** O que o agente tem para pegar agora: os na fila e os com ele que têm mensagem nova da pessoa. */
  pendentes(): Pedido[] {
    this.manter()
    return this.pedidos.filter((p) => p.estado === 'na_fila' || (COM_AGENTE.has(p.estado) && p.novas.length > 0)).sort((a, b) => a.id - b.id)
  }

  /** Um pedido novo da central. */
  criar(input: NovoPedido): Pedido {
    this.manter()
    const arquivos = (input.anexos ?? []).slice(0, MAX_ANEXOS)
    const texto = clean(input.texto, MAX_TEXTO) || (arquivos.length ? semTexto(arquivos) : '')
    if (!texto) throw new Error(t('Escreva o pedido antes de mandar.'))
    const at = this.iso()
    const p: Pedido = {
      id: ++this.seq,
      conversa: input.conversa.slice(0, 64),
      workspace: input.workspace,
      ...(input.thread && { thread: input.thread }),
      ...(input.destino && { destino: input.destino }),
      titulo: texto.replace(/\s+/g, ' ').slice(0, 80),
      texto,
      historico: (input.historico ?? []).slice(-MAX_HISTORICO).map((h) => ({ de: h.de.slice(0, 60), texto: clean(h.texto, MAX_HISTORICO_CHARS) })),
      ...(input.modelo && { modelo: input.modelo.slice(0, 80) }),
      ...(input.esforco && { esforco: input.esforco.slice(0, 20) }),
      subagente: input.subagente !== false,
      ...(input.teste && { teste: input.teste.slice(0, 20) }),
      ...(!input.teste && esteiraModo(input.esteira) && { esteira: esteiraModo(input.esteira) }),
      estado: 'na_fila',
      criadoEm: at,
      atualizadoEm: at,
      devolucoes: 0,
      novas: [],
      respostas: []
    }
    this.anexar(p, arquivos, 'pessoa')
    this.pedidos.push(p)
    // Os encerrados mais velhos saem primeiro; os abertos nunca.
    while (this.pedidos.length > MAX_PEDIDOS) {
      const i = this.pedidos.findIndex((x) => !pedidoAberto(x))
      if (i < 0) break
      // Os arquivos que o agente mandou nesse pedido saem com ele.
      const [velho] = this.pedidos.splice(i, 1)
      if (velho && this.file) rmSync(join(dirname(this.file), 'anexos', String(velho.id)), { recursive: true, force: true })
    }
    this.changed(p)
    return p
  }

  /** A mensagem da pessoa (ou a opção que ela tocou) num pedido aberto; no que esperava a pessoa, ele volta à fila. */
  mensagem(id: number, texto: string, opcao?: string, anexos: readonly AnexoArquivo[] = []): Resultado {
    this.manter()
    const p = this.pedidos.find((x) => x.id === id)
    if (!p) return { ok: false, code: 'NOT_FOUND', error: `pedido ${id} não existe` } // i18n-ignore: vai ao agente pelo MCP
    if (!pedidoAberto(p)) return { ok: false, code: 'ENCERRADO', error: `o pedido ${id} já acabou (${p.estado})` } // i18n-ignore: vai ao agente pelo MCP
    const body = clean(texto, MAX_TEXTO) || (anexos.length ? semTexto(anexos) : '')
    if (!body) return { ok: false, code: 'INVALID_ARGS', error: 'mensagem vazia' }
    // A aprovação vale só para a opção que o próprio VVPost ofereceu (nunca uma que o agente escreveu) e que a pessoa tocou.
    const ultima = p.respostas[p.respostas.length - 1]
    const juntar = opcao && p.estado === 'esperando' && ultima?.de === 'vvpost' && ultima.opcoes?.some((o) => o.id === opcao) ? JUNTAR_OPCAO.exec(opcao) : null
    if (juntar && juntar[2] !== 'nao') this.aprovacoes.set(`juntar:${juntar[1]}`, this.now())
    const ids = this.anexar(p, anexos, 'pessoa')
    p.novas.push({ texto: body, at: this.iso(), ...(opcao && { opcao: opcao.slice(0, 40) }), ...(ids.length && { anexos: ids }) })
    if (p.thread) (p.falas ??= []).push(p.novas[p.novas.length - 1]!)
    p.novas.splice(0, Math.max(0, p.novas.length - MAX_NOVAS))
    if (p.estado === 'esperando') p.estado = 'na_fila'
    p.atualizadoEm = this.iso()
    this.changed(p)
    return { ok: true, pedido: p }
  }

  private entrega(p: Pedido): PedidoEntrega {
    const novo = !p.entregueEm
    const mensagens = p.novas.map((m) => ({ texto: m.texto, ...(m.opcao && { opcao: m.opcao }), ...(m.anexos?.length && { anexos: this.entregaDe(p, m.anexos) }) }))
    // Os arquivos do texto inicial: os da pessoa que não vieram numa mensagem.
    const nasNovas = new Set(p.novas.flatMap((m) => m.anexos ?? []))
    const doTexto = novo ? (p.anexos ?? []).filter((a) => a.de === 'pessoa' && !nasNovas.has(a.id)).map((a) => a.id) : []
    const out: PedidoEntrega = {
      pedido: p.id,
      tipo: novo ? 'novo' : 'continuacao',
      conversa: p.conversa,
      ...(p.thread && { thread: p.thread }),
      titulo: p.titulo,
      texto: p.texto,
      ...(novo && p.historico.length && { historico: p.historico }),
      ...(doTexto.length && { anexos: this.entregaDe(p, doTexto) }),
      ...(mensagens.length && { mensagens }),
      ...(p.modelo && { modelo: p.modelo }),
      ...(p.esforco && { esforco: p.esforco }),
      subagente: p.subagente,
      mais_na_fila: 0,
      ...(p.teste && { teste: p.teste }),
      ...(p.esteira && (novo || p.esteiraMudou) && { esteira: p.esteira })
    }
    delete p.esteiraMudou
    const at = this.iso()
    p.entregueEm ??= at
    p.novas = []
    p.estado = p.respostas.some((r) => !r.final) && p.estado === 'respondendo' ? 'respondendo' : 'entregue'
    p.prazo = this.iso(this.now() + PRAZO_MS)
    p.atualizadoEm = at
    return out
  }

  /**
   * O agente pega um pedido: o indicado (proximo_pedido { pedido }, para as mensagens novas do que ele já tem) ou o
   * primeiro pendente. null: nada para ele agora.
   */
  proximo(id?: number, owner?: RelayOwner): PedidoEntrega | Extract<Resultado, { ok: false }> | null {
    this.manter()
    let p: Pedido | undefined
    if (id !== undefined) {
      p = this.pedidos.find((x) => x.id === id && permitido(x, owner))
      if (!p) return { ok: false, code: 'NOT_FOUND', error: `pedido ${id} não existe` } // i18n-ignore: vai ao agente pelo MCP
      if (!pedidoAberto(p)) return { ok: false, code: 'ENCERRADO', error: `o pedido ${id} já acabou (${p.estado})` } // i18n-ignore: vai ao agente pelo MCP
      if (p.estado === 'esperando' || (COM_AGENTE.has(p.estado) && !p.novas.length)) return null
    } else p = this.pendentes().find(x => permitido(x, owner))
    // Fila vazia na busca geral: a resposta diz "pode dormir", e o agente conta como parado até chamar de novo.
    if (id === undefined) this.dormindo = !p
    if (!p) return null
    if (owner) {
      p.agente = owner.identity()
      p.agenteNome = owner.agents.listar().find(a => a.id === p.agente)?.nome
    }
    const out = this.entrega(p)
    out.mais_na_fila = this.pendentes().filter(x => permitido(x, owner)).length
    this.changed(p)
    return out
  }

  /**
   * O VVPost pede a aprovação da pessoa no pedido que está com o agente (merge_result): a pergunta entra na conversa
   * como da Central, com os botões, e o pedido espera a pessoa. A resposta dela volta pela fila (e a campainha acorda o agente).
   */
  pedirAprovacao(id: number, texto: string, opcoes: PedidoOpcao[]): Resultado {
    this.manter()
    const p = this.pedidos.find((x) => x.id === id)
    if (!p) return { ok: false, code: 'NOT_FOUND', error: `pedido ${id} não existe` } // i18n-ignore: vai ao agente pelo MCP
    if (!pedidoAberto(p)) return { ok: false, code: 'ENCERRADO', error: `o pedido ${id} já acabou (${p.estado})` } // i18n-ignore: vai ao agente pelo MCP
    if (!p.entregueEm) return { ok: false, code: 'INVALID_ARGS', error: `o pedido ${id} ainda não foi pego: chame proximo_pedido` } // i18n-ignore: vai ao agente pelo MCP
    const at = this.iso()
    p.respostas.push({ texto: clean(texto, MAX_TEXTO), final: true, at, pergunta: true, opcoes: opcoes.slice(0, MAX_OPCOES), de: 'vvpost' })
    p.respostas.splice(0, Math.max(0, p.respostas.length - MAX_RESPOSTAS))
    p.atualizadoEm = at
    p.prazo = undefined
    p.estado = p.novas.length ? 'na_fila' : 'esperando'
    this.changed(p)
    return { ok: true, pedido: p }
  }

  /** A pessoa aprovou esta opção (juntar:<job>) nos últimos 30 minutos: vale uma vez e sai. */
  aprovado(opcao: string): boolean {
    const at = this.aprovacoes.get(opcao)
    this.aprovacoes.delete(opcao)
    return at !== undefined && this.now() - at < APROVACAO_MS
  }

  /** O pedido que está com o agente agora, quando é um só (o merge_result sem o número do pedido). */
  comAgente(): Pedido | undefined {
    this.manter()
    const com = this.pedidos.filter((p) => COM_AGENTE.has(p.estado))
    return com.length === 1 ? com[0] : undefined
  }

  /** Uma chamada do agente pelo gate do relay (qualquer ferramenta, já liberado): ele está acordado. */
  notarChamada(): void {
    this.ultimaChamada = this.now()
    this.dormindo = false
  }

  /**
   * O agente está ativo? O MCP não tem conexão aberta para olhar, então a resposta vem do que ele faz: uma espera do
   * proximo_pedido aberta agora; um pedido com ele dentro do prazo (pegou e ainda não respondeu o final); ou uma
   * chamada nos últimos 2 minutos, desde que a última busca não tenha achado a fila vazia (o "pode dormir"). A campainha
   * (PR 2) só toca com isto falso; com ele ativo, o pedido novo espera na fila e o rodapé avisa. O pedido com o agente
   * que ganhou mensagem nova da pessoa (uma resposta, uma opção tocada) não segura o agente como ativo: sem chamada dele
   * em 2 minutos, ele está parado esperando, e a resposta precisa acordá-lo (Victor, 18/12: qualquer resposta acorda).
   */
  agenteAtivo(): boolean {
    this.manter()
    if (this.escutando > 0) return true
    if (this.pedidos.some((p) => COM_AGENTE.has(p.estado) && !p.novas.length)) return true
    return !this.dormindo && this.now() - this.ultimaChamada < ATIVO_MS
  }

  /** A resposta do agente: parcial (final: false) renova o prazo; final encerra, ou espera a pessoa se perguntou. */
  responder(id: number, r: RespostaInput): Resultado {
    this.manter()
    const p = this.pedidos.find((x) => x.id === id)
    if (!p) return { ok: false, code: 'NOT_FOUND', error: `pedido ${id} não existe` } // i18n-ignore: vai ao agente pelo MCP
    if (!pedidoAberto(p)) return { ok: false, code: 'ENCERRADO', error: `o pedido ${id} já acabou (${p.estado}): não mande mais respostas nele` } // i18n-ignore: vai ao agente pelo MCP
    if (!p.entregueEm) return { ok: false, code: 'INVALID_ARGS', error: `o pedido ${id} ainda não foi pego: chame proximo_pedido` } // i18n-ignore: vai ao agente pelo MCP
    const texto = clean(r.texto ?? '', MAX_TEXTO)
    const erro = r.erro ? clean(r.erro, 500) : undefined
    const arquivos = r.anexos ?? []
    if (!texto && !erro && !arquivos.length) return { ok: false, code: 'INVALID_ARGS', error: 'texto vazio' }
    if ((p.anexos?.length ?? 0) + arquivos.length > MAX_ANEXOS) return { ok: false, code: 'INVALID_ARGS', error: `até ${MAX_ANEXOS} arquivos por pedido` } // i18n-ignore: vai ao agente pelo MCP
    let ids: string[]
    try {
      ids = this.anexar(p, arquivos.map((a) => ({ ...a, caminho: this.copiar(p, a) })), 'agente')
    } catch (err) {
      return { ok: false, code: 'INVALID_ARGS', error: `não consegui guardar os arquivos: ${(err as Error).message}` } // i18n-ignore: vai ao agente pelo MCP
    }
    const opcoes = (r.opcoes ?? []).slice(0, MAX_OPCOES).map((o) => ({ id: clean(String(o.id ?? ''), 40), rotulo: clean(String(o.rotulo ?? ''), 80) })).filter((o) => o.id && o.rotulo)
    const at = this.iso()
    p.respostas.push({
      texto: texto || erro || semTexto(arquivos),
      ...(ids.length && { anexos: ids }),
      final: r.final,
      at,
      ...(r.pergunta && { pergunta: true }),
      ...(opcoes.length && { opcoes }),
      ...(erro && { erro }),
      ...(r.modelo && { modelo: r.modelo.slice(0, 80) }),
      ...(r.esforco && { esforco: r.esforco.slice(0, 20) }),
      ...(r.subagente !== undefined && { subagente: r.subagente })
    })
    p.respostas.splice(0, Math.max(0, p.respostas.length - MAX_RESPOSTAS))
    p.atualizadoEm = at
    if (erro) {
      p.estado = 'falhou'
      p.motivo = erro
      p.prazo = undefined
    } else if (!r.final) {
      p.estado = 'respondendo'
      p.prazo = this.iso(this.now() + PRAZO_MS)
    } else if (p.novas.length) {
      // A pessoa escreveu enquanto o agente respondia: o pedido volta para ele ver as mensagens novas.
      p.estado = 'na_fila'
      p.prazo = undefined
    } else {
      p.estado = r.pergunta || opcoes.length ? 'esperando' : 'concluido'
      p.prazo = undefined
    }
    this.changed(p)
    return { ok: true, pedido: p }
  }

  /** Um arquivo do pedido (relay_download_attachment e o clique no anexo da conversa). */
  anexo(pedido: number, id: string): PedidoAnexo | undefined {
    return this.pedidos.find((x) => x.id === pedido)?.anexos?.find((a) => a.id === id)
  }

  /** Os anexos que o agente vê, pelos ids. */
  private entregaDe(p: Pedido, ids: readonly string[]): AnexoEntrega[] {
    return ids.map((id) => p.anexos?.find((a) => a.id === id)).filter((a): a is PedidoAnexo => !!a).map(({ id, nome, tipo, tamanho }) => ({ id, nome, tipo, tamanho }))
  }

  /** Registra os arquivos no pedido (a1, a2...) e devolve os ids. */
  private anexar(p: Pedido, arquivos: readonly AnexoArquivo[], de: PedidoAnexo['de']): string[] {
    const ids: string[] = []
    for (const a of arquivos) {
      const lista = (p.anexos ??= [])
      if (lista.length >= MAX_ANEXOS) break
      const id = `a${lista.length + 1}`
      lista.push({ id, nome: basename(a.nome).slice(0, 200), tipo: (a.tipo ?? '').slice(0, 100), tamanho: a.tamanho, de, caminho: a.caminho })
      ids.push(id)
    }
    return ids
  }

  /** O arquivo que o agente mandou vai para a pasta do pedido (<userData>/relay/anexos/<pedido>): a sessão de upload expira. */
  private copiar(p: Pedido, a: AnexoArquivo): string {
    const base = this.file ? join(dirname(this.file), 'anexos', String(p.id)) : (this.tmp ??= mkdtempSync(join(tmpdir(), 'vvpost-relay-anexos-')))
    const dir = join(base, String((p.anexos?.length ?? 0) + 1 + Math.floor(Math.random() * 1e6)))
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const destino = join(dir, basename(a.nome))
    copyFileSync(a.caminho, destino)
    return destino
  }

  /** A pessoa cancela (Parar na conversa). */
  // Só o controlador distribui pedidos automáticos ainda sem entrega. Um endereço explícito é da pessoa.
  delegar(id: number, destino: string, owner: RelayOwner): boolean {
    const agente = owner.identity()
    if (!agente || agente !== owner.agents.controlador() || !owner.agents.listar().some(a => a.id === destino)) return false
    const p = this.get(id)
    if (!p || p.estado !== 'na_fila' || p.agente || p.destino || !permitido(p, owner)) return false
    p.destino = destino
    p.delegado = true
    p.atualizadoEm = this.iso()
    this.changed(p)
    return true
  }

  cancelar(id: number): boolean {
    this.manter()
    const p = this.pedidos.find((x) => x.id === id)
    if (!p || !pedidoAberto(p)) return false
    p.estado = 'cancelado'
    p.prazo = undefined
    p.atualizadoEm = this.iso()
    this.changed(p)
    return true
  }

  /** Tentar de novo um pedido que falhou ou expirou: volta à fila, com as devoluções zeradas. */
  deNovo(id: number): boolean {
    this.manter()
    const p = this.pedidos.find((x) => x.id === id)
    if (!p || (p.estado !== 'falhou' && p.estado !== 'expirado')) return false
    p.estado = 'na_fila'
    p.devolucoes = 0
    delete p.agente
    delete p.agenteNome
    delete p.entregueEm
    p.motivo = undefined
    p.atualizadoEm = this.iso()
    this.changed(p)
    return true
  }

  /**
   * Espera até ms por algo para o agente (o proximo_pedido { esperar_s }): resolve true quando aparece, false no prazo
   * ou quando o pedido do cliente é cancelado.
   */
  esperar(ms: number, signal?: AbortSignal, owner?: RelayOwner): Promise<boolean> {
    const disponivel = () => this.pendentes().some(p => permitido(p, owner))
    if (disponivel()) return Promise.resolve(true)
    if (ms <= 0 || signal?.aborted) return Promise.resolve(false)
    this.escutando++
    return new Promise((resolve) => {
      const done = (v: boolean) => {
        this.escutando--
        clearTimeout(timer)
        off()
        signal?.removeEventListener('abort', onAbort)
        resolve(v)
      }
      const off = this.onChange(() => {
        if (disponivel()) done(true)
      })
      const onAbort = () => done(false)
      const timer = setTimeout(() => done(disponivel()), ms)
      signal?.addEventListener('abort', onAbort, { once: true })
    })
  }
}
