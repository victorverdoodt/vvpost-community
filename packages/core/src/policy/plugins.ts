import { t } from '../i18n'

/**
 * Pontos de extensão da política de plugins para o módulo Enterprise (docs/control-plane.md, "Plugins"): o core
 * só oferece os pontos, e a lógica (de onde vem a política, a trilha central) fica no módulo.
 *
 * - Fontes: a organização impõe fontes de índice (aparecem com cadeado, não saem nem desligam), pode desligar a
 *   Comunidade e proibir fontes acrescentadas pela pessoa e instalação de pasta, .zip ou registro.
 * - Plugins: listas de permitidos e proibidos por id, chave do autor (`key:<chave>`) ou fonte (`source:<nome ou
 *   URL>`), e um teto de permissões (rede e credenciais do conector).
 * - Trilha: cada instalação, atualização e remoção vai para quem observa (o Control Plane, no módulo).
 *
 * Só restringe: a prévia, as assinaturas e o modelo de confiança continuam valendo, e o mais restrito vence. Vale
 * para a instalação (app, CLI) e para o que já está instalado (o plugin proibido não sobe, com o motivo).
 */

/** Rede que um plugin pede, da menor para a maior. */
export const NETWORK_LEVELS = ['none', 'connector', 'hosts', 'any'] as const
export type NetworkLevel = (typeof NETWORK_LEVELS)[number]

export interface PluginPolicy {
  /** Fontes de índice da organização: entram na lista com cadeado. */
  sources?: readonly { name: string; url: string }[]
  /** false: a fonte Comunidade fica desligada (com cadeado). */
  allowCommunity?: boolean
  /** false: só as fontes da organização (e a Comunidade, se permitida); as da pessoa ficam desligadas. */
  allowOtherSources?: boolean
  /** false: nada de instalar de pasta, .zip ou registro, só pelas fontes de índice. */
  allowLocalInstall?: boolean
  /** Só estes (id, `key:<chave pública>` ou `source:<nome ou URL>`); ausente: todos. */
  allow?: readonly string[]
  /** Nunca estes (mesmo formato do allow); vence o allow. */
  deny?: readonly string[]
  /** Teto da rede que o plugin declara (permissions.network). */
  maxNetwork?: NetworkLevel
  /** false: nenhum plugin que recebe as credenciais do conector. */
  connectorCredentials?: boolean
  /** Quem impõe, para as mensagens ("política da organização (cp.contoso.com)"). */
  source: string
}

export interface PluginPolicySubject {
  id: string
  /** Chave pública que assina o pacote (ausente: sem assinatura). */
  publicKey?: string
  /** De onde vem: a fonte do catálogo ou o registro; ausente: pasta ou .zip. */
  origin?: { name?: string; url?: string }
  network: readonly string[]
  connectorCredentials: boolean
}

export interface PluginEvent {
  action: 'install' | 'update' | 'remove'
  id: string
  version: string
  /** catalog, registry, folder ou archive. */
  originKind: string
  source?: string
  repository?: string
  commit?: string
  artifactSha256?: string
  previousVersion?: string
  /** Impressão digital da chave que assina o pacote. */
  signer?: string
}

let policy: (() => PluginPolicy | null) | null = null
let observer: ((event: PluginEvent) => void) | null = null

/** O módulo Enterprise (pelo app, CLI ou MCP) diz a política de plugins; null volta a não haver. */
export function setPluginPolicy(read: (() => PluginPolicy | null) | null): void {
  policy = read
}

export function pluginPolicy(): PluginPolicy | null {
  return policy?.() ?? null
}

/** Quem recebe a trilha de instalações e remoções (o Control Plane, no módulo). */
export function setPluginObserver(fn: ((event: PluginEvent) => void) | null): void {
  observer = fn
}

export function notifyPlugin(event: PluginEvent): void {
  try {
    observer?.(event)
  } catch {
    // A trilha não interrompe a instalação: o observador registra a própria falha.
  }
}

/** O nível de rede que um plugin declara. */
export function networkLevel(network: readonly string[]): NetworkLevel {
  if (!network.length) return 'none'
  if (network.includes('*')) return 'any'
  return network.every((n) => n === 'connector' || n === 'config') ? 'connector' : 'hosts'
}

function matches(rule: string, s: PluginPolicySubject): boolean {
  if (rule.startsWith('key:')) return !!s.publicKey && rule.slice(4) === s.publicKey
  if (rule.startsWith('source:')) {
    const want = rule.slice(7).toLowerCase()
    return !!s.origin && (s.origin.name?.toLowerCase() === want || s.origin.url?.toLowerCase() === want)
  }
  return rule === s.id
}

const NETWORK_TEXT = (): Record<NetworkLevel, string> => ({
  none: t('sem rede própria'),
  connector: t('rede só para o conector'),
  hosts: t('rede para hosts declarados'),
  any: t('rede livre')
})

/** Por que a política da organização proíbe o plugin, ou null. */
export function pluginPolicyDenial(s: PluginPolicySubject): string | null {
  const p = pluginPolicy()
  if (!p) return null
  const by = p.source
  if (p.deny?.some((r) => matches(r, s))) return t('{id} é proibido pela {source}', { id: s.id, source: by })
  if (p.allow && !p.allow.some((r) => matches(r, s))) return t('{id} não está entre os plugins permitidos pela {source}', { id: s.id, source: by })
  if (!s.origin && p.allowLocalInstall === false) return t('a {source} só deixa instalar plugins pelas fontes de índice', { source: by })
  if (p.maxNetwork) {
    const level = networkLevel(s.network)
    if (NETWORK_LEVELS.indexOf(level) > NETWORK_LEVELS.indexOf(p.maxNetwork)) {
      return t('{id} pede {asked}, e a {source} permite no máximo {max}', { id: s.id, asked: NETWORK_TEXT()[level], max: NETWORK_TEXT()[p.maxNetwork], source: by })
    }
  }
  if (s.connectorCredentials && p.connectorCredentials === false) return t('{id} recebe as credenciais do conector, e a {source} não permite', { id: s.id, source: by })
  return null
}

/** Por que a política não deixa usar a fonte (acrescentar, ligar, instalar dela), ou null. */
export function sourcePolicyDenial(source: { url: string; builtin: boolean }): string | null {
  const p = pluginPolicy()
  if (!p) return null
  if (p.sources?.some((s) => s.url === source.url)) return null
  if (source.builtin) return p.allowCommunity === false ? t('a fonte Comunidade foi desligada pela {source}', { source: p.source }) : null
  return p.allowOtherSources === false ? t('a {source} só permite as fontes da organização', { source: p.source }) : null
}
