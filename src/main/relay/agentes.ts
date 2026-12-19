import { t } from '../i18n'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

/**
 * As chaves de agente do relay (docs/mcp.md, "Chave do agente"): o agente que a pessoa aprovou uma vez (o dots, por
 * exemplo) volta sem pedir o código de novo. Ao aprovar o código, o unlock entrega uma chave aleatória, uma vez só; o
 * VVPost guarda só o hash dela em <userData>/relay/agentes.json, com o nome do cliente MCP e o último uso. Depois,
 * unlock { key } libera como a aprovação. A chave sai com Revogar, com Trocar endereço e com 30 dias sem uso.
 *
 * Contra adivinhar: 5 chaves erradas em 10 minutos bloqueiam o unlock com chave por 15 minutos (o unlock sem chave,
 * que pede à pessoa, continua).
 */

/** Sem uso por este tempo, a chave expira. */
export const CHAVE_EXPIRA_MS = 30 * 24 * 60 * 60_000
/** Quantas chaves ficam guardadas; passando, sai a usada há mais tempo. */
export const MAX_AGENTES = 20
export const TENTATIVAS = 5
export const JANELA_MS = 10 * 60_000
export const BLOQUEIO_MS = 15 * 60_000
/** O formato da chave: vvk_ e 43 caracteres base64url (32 bytes). */
export const CHAVE = /^vvk_[A-Za-z0-9_-]{43}$/

export interface AgenteInfo {
  controle?: boolean
  projetos?: string[]
  id: string
  /** O nome do cliente MCP que pediu o acesso (o que o initialize disse), ou "agente". */
  nome: string
  criadoEm: string
  ultimoUso: string
}

interface Agente extends AgenteInfo {
  hash: string
}

export type Verificacao = { ok: true; agente: AgenteInfo } | { ok: false; bloqueadoS?: number }

const hashOf = (chave: string) => createHash('sha256').update(chave, 'utf8').digest()

export class RelayAgentes {
  private agentes: Agente[] = []
  private readonly presenca = new Map<string, number>()
  private readonly etapas = new Map<string, { id: string; repo: string; tarefa: string }>()

  registrarEtapa(token: string, id: string, repo: string, tarefa: string): void {
    for (const [hash, etapa] of this.etapas) if (etapa.tarefa === tarefa) this.etapas.delete(hash)
    if (this.etapas.size >= 1024) this.etapas.delete(this.etapas.keys().next().value!)
    this.etapas.set(hashOf(token).toString('hex'), { id, repo, tarefa })
  }

  permiteEtapa(token: string, id: string, tarefa?: unknown): boolean {
    const etapa = this.etapas.get(hashOf(token).toString('hex'))
    return !!etapa && etapa.id === id && this.responsavel(etapa.repo) === id && (!tarefa || etapa.tarefa === tarefa)
  }
  configurar(id: string, nome: string, projetos: string[], controle: boolean): void {
    const agente = this.agentes.find(a => a.id === id)
    if (!agente || !nome.trim() || nome.length > 80 || projetos.length > 100) throw new Error(t('Agente ou configuração inválida.'))
    const repos = [...new Set(projetos.map(p => p.trim()).filter(Boolean))]
    if (repos.some(r => r.length > 200 || this.agentes.some(a => a !== agente && a.projetos?.includes(r)))) {
      throw new Error(t('Confira os projetos. Cada repositório só pode ser atribuído a um agente.'))
    }
    if (controle) for (const a of this.agentes) a.controle = a === agente
    agente.nome = nome.trim()
    agente.projetos = repos
    this.salvar()
  }

  controlador(): string | undefined {
    return (this.agentes.find(a => a.controle) ?? this.agentes[0])?.id
  }
  presente(id: string): void { this.presenca.set(id, this.now()) }
  ultima(id: string): number | undefined { return this.presenca.get(id) }
  ativo(id: string): boolean { return this.now() - (this.presenca.get(id) ?? -Infinity) < 15 * 60_000 }
  responsavel(repo: string): string | undefined {
    return this.agentes.find(a => a.projetos?.includes(repo))?.id ?? this.controlador()
  }

  private erros: number[] = []
  private bloqueadoAte = 0
  private readonly listeners = new Set<() => void>()
  private readonly now: () => number

  constructor(
    private readonly file: string | null,
    options: { now?: () => number } = {}
  ) {
    this.now = options.now ?? Date.now
    if (file) {
      try {
        const saved = JSON.parse(readFileSync(file, 'utf8')) as { agentes?: unknown }
        if (Array.isArray(saved.agentes)) {
          this.agentes = saved.agentes.filter(
            (a): a is Agente =>
              !!a && typeof a === 'object' && typeof (a as Agente).id === 'string' && typeof (a as Agente).hash === 'string' && /^[0-9a-f]{64}$/.test((a as Agente).hash)
          )
        }
      } catch {
        this.agentes = []
      }
    }
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private salvar(): void {
    if (this.file) {
      mkdirSync(dirname(this.file), { recursive: true })
      const tmp = `${this.file}.${process.pid}.tmp`
      writeFileSync(tmp, JSON.stringify({ agentes: this.agentes }, null, 2), { encoding: 'utf8', mode: 0o600 })
      renameSync(tmp, this.file)
      try {
        chmodSync(this.file, 0o600)
      } catch {
        // sistema sem permissões POSIX
      }
    }
    for (const listener of this.listeners) listener()
  }

  /** Tira as chaves sem uso há 30 dias; true quando alguma saiu. */
  private vencer(): boolean {
    const limite = this.now() - CHAVE_EXPIRA_MS
    const antes = this.agentes.length
    this.agentes = this.agentes.filter((a) => Date.parse(a.ultimoUso) >= limite)
    return this.agentes.length !== antes
  }

  /** As chaves que valem, a usada mais recentemente primeiro (sem o hash). */
  listar(): AgenteInfo[] {
    if (this.vencer()) this.salvar()
    return [...this.agentes]
      .sort((a, b) => Date.parse(b.ultimoUso) - Date.parse(a.ultimoUso))
      .map(({ id, nome, criadoEm, ultimoUso, projetos, controle }) => ({
        id, nome, criadoEm, ultimoUso, ...(projetos && { projetos: [...projetos] }), ...(controle && { controle })
      }))
  }

  /** Uma chave nova para o agente que a pessoa acabou de aprovar: a chave volta só aqui. */
  criar(nome: string): { agente: AgenteInfo; chave: string } {
    this.vencer()
    const chave = `vvk_${randomBytes(32).toString('base64url')}`
    const at = new Date(this.now()).toISOString()
    const agente: Agente = {
      id: randomBytes(6).toString('hex'),
      nome: nome.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 80) || 'agente',
      criadoEm: at,
      ultimoUso: at,
      hash: hashOf(chave).toString('hex')
    }
    this.agentes.push(agente)
    if (this.agentes.length > MAX_AGENTES) {
      this.agentes.sort((a, b) => Date.parse(b.ultimoUso) - Date.parse(a.ultimoUso))
      this.agentes.length = MAX_AGENTES
    }
    this.salvar()
    const { hash: _hash, ...info } = agente
    return { agente: info, chave }
  }

  /** Quanto falta do bloqueio por chaves erradas (0: livre). */
  bloqueadoS(): number {
    return Math.max(0, Math.ceil((this.bloqueadoAte - this.now()) / 1000))
  }

  /** Confere a chave (em tempo constante contra cada hash guardado) e marca o uso. */
  verificar(chave: string): Verificacao {
    const espera = this.bloqueadoS()
    if (espera > 0) return { ok: false, bloqueadoS: espera }
    if (this.vencer()) this.salvar()
    const dada = hashOf(typeof chave === 'string' ? chave.trim() : '')
    let achado: Agente | undefined
    for (const a of this.agentes) {
      if (timingSafeEqual(dada, Buffer.from(a.hash, 'hex')) && !achado) achado = a
    }
    if (achado && CHAVE.test(chave.trim())) {
      achado.ultimoUso = new Date(this.now()).toISOString()
      this.erros = []
      this.salvar()
      const { hash: _hash, ...info } = achado
      return { ok: true, agente: info }
    }
    const agora = this.now()
    this.erros = [...this.erros.filter((at) => agora - at < JANELA_MS), agora]
    if (this.erros.length >= TENTATIVAS) {
      this.bloqueadoAte = agora + BLOQUEIO_MS
      this.erros = []
      for (const listener of this.listeners) listener()
      return { ok: false, bloqueadoS: this.bloqueadoS() }
    }
    return { ok: false }
  }

  /** Revoga uma chave; false quando não há chave com esse id. */
  revogar(id: string): boolean {
    const antes = this.agentes.length
    this.agentes = this.agentes.filter((a) => a.id !== id)
    if (this.agentes.length === antes) return false
    this.salvar()
    return true
  }

  /** Revoga todas (Trocar endereço); devolve quantas saíram. */
  revogarTodas(): number {
    const n = this.agentes.length
    this.agentes = []
    this.salvar()
    return n
  }
}
