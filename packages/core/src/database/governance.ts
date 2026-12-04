import { t } from '../i18n'

/**
 * Pontos de extensão dos bancos para o módulo Enterprise (docs/control-plane.md, "Bancos de dados"):
 * o core só oferece os pontos, e a lógica fica no módulo.
 *
 * - Política: o Control Plane desliga a escrita, o SQL livre (só consulta salva), limita as linhas,
 *   os bancos (engine) e os conectores que cada papel usa. Só restringe: o ambiente e o gate continuam
 *   valendo, e o mais restrito vence.
 * - Credencial dinâmica: o ambiente aponta, por conector, uma referência (database.credentials) que o
 *   módulo troca por um usuário e uma senha temporários (Vault database engine, usuário do VVCloud).
 * - Trilha: cada consulta (quem chama, onde, o comando sem os valores, linhas) vai para quem observa;
 *   o app, o CLI e o MCP mandam para a trilha central do Control Plane.
 */

/** O que a política central diz sobre bancos agora; `source` entra nas mensagens. */
export interface DatabasePolicy {
  /** false: nenhum comando que escreve, em nenhum ambiente. */
  allowWrite?: boolean
  /** false: só consultas salvas no projeto (sem SQL livre no editor, no CLI e no agente). */
  adHoc?: boolean
  /** Teto de linhas por consulta, abaixo do limite do ambiente. */
  maxRows?: number
  /** Bancos (engine do driver: postgres, mysql, sqlserver, oracle, mongodb) que podem ser usados. */
  allowedEngines?: readonly string[]
  /** Conectores que esta pessoa não usa (o módulo resolve pelos papéis dela). */
  deniedConnectors?: readonly string[]
  source: string
}

let policy: (() => DatabasePolicy | null) | null = null

/** O módulo Enterprise (pelo app, CLI ou MCP) diz a política dos bancos; null volta a não haver. */
export function setDatabasePolicy(read: (() => DatabasePolicy | null) | null): void {
  policy = read
}

export function databasePolicy(): DatabasePolicy | null {
  return policy?.() ?? null
}

/** Por que a política central recusa a consulta antes de ir ao banco, ou null. */
export function databasePolicyDenial(input: { engine: string; connectorId?: string; write: boolean; reason: string; savedQuery?: string }): string | null {
  const p = databasePolicy()
  if (!p) return null
  const by = p.source
  if (p.allowedEngines && !p.allowedEngines.includes(input.engine)) {
    return t('o banco {engine} não está liberado pela {source}', { engine: input.engine, source: by })
  }
  if (input.connectorId && p.deniedConnectors?.includes(input.connectorId)) {
    return t('o conector {connector} não está liberado para o seu papel pela {source}', { connector: input.connectorId, source: by })
  }
  if (input.write && p.allowWrite === false) {
    return t('{reason} escreve no banco, e a {source} não deixa escrever em banco', { reason: input.reason, source: by })
  }
  if (p.adHoc === false && !input.savedQuery) {
    return t('a {source} só deixa rodar consultas salvas no projeto: salve o SQL como consulta', { source: by })
  }
  return null
}

// ── Credencial dinâmica ─────────────────────────────────────────────────────────────────────

export interface DatabaseCredentialRequest {
  connectorId: string
  environmentId?: string
  engine: string
  /** O que o ambiente escreveu em database.credentials (ex.: vault:database/creds/leitura). */
  ref: string
}

export interface DatabaseCredential {
  username: string
  password: string
  /** ISO 8601: até quando o usuário vale; o core pede outro um pouco antes. */
  expiresAt?: string
}

export type DatabaseCredentialProvider = (request: DatabaseCredentialRequest) => Promise<DatabaseCredential>

let provider: DatabaseCredentialProvider | null = null
const cache = new Map<string, { credential: DatabaseCredential; until: number }>()
/** Margem antes do vencimento: a consulta não começa com uma senha que expira no meio dela. */
const RENEW_BEFORE_MS = 60_000

/** O módulo Enterprise troca a referência do ambiente por um usuário temporário; null desliga. */
export function setDatabaseCredentials(next: DatabaseCredentialProvider | null): void {
  provider = next
  cache.clear()
}

/** O usuário e a senha da referência, do cache enquanto valem. */
export async function databaseCredential(request: DatabaseCredentialRequest, now: () => number = Date.now): Promise<DatabaseCredential> {
  if (!provider) {
    throw new DatabaseCredentialError(
      t('o ambiente pede uma credencial dinâmica para {connector} ({ref}), que vem do módulo VVPost Enterprise: instale o módulo ou tire database.credentials do ambiente', {
        connector: request.connectorId,
        ref: request.ref
      })
    )
  }
  const key = `${request.environmentId ?? ''}\u0000${request.connectorId}\u0000${request.ref}`
  const hit = cache.get(key)
  if (hit && hit.until > now()) return hit.credential
  let credential: DatabaseCredential
  try {
    credential = await provider(request)
  } catch (err) {
    throw new DatabaseCredentialError(t('credencial dinâmica de {connector} ({ref}): {message}', { connector: request.connectorId, ref: request.ref, message: (err as Error).message }))
  }
  if (!credential?.username || typeof credential.password !== 'string') {
    throw new DatabaseCredentialError(t('credencial dinâmica de {connector} ({ref}) veio sem usuário ou senha', { connector: request.connectorId, ref: request.ref }))
  }
  const expires = credential.expiresAt ? Date.parse(credential.expiresAt) : NaN
  if (Number.isFinite(expires)) cache.set(key, { credential, until: expires - RENEW_BEFORE_MS })
  return credential
}

export class DatabaseCredentialError extends Error {}

// ── Trilha ──────────────────────────────────────────────────────────────────────────────────

/** Uma consulta para a trilha: identificadores e contagens, e o comando sem nenhum valor. */
export interface DatabaseQueryEvent {
  connectorId: string | null
  environmentId: string | null
  engine: string
  /** Id da consulta salva, quando veio de uma. */
  savedQuery: string | null
  /** O verbo (select, insert, find...) e se lê ou escreve. */
  verb: string
  access: 'read' | 'write'
  /** O comando como escrito, com textos e números trocados por ? (os valores dos :nome nunca entram). */
  statement: string
  rows: number | null
  truncated: boolean
  /** Exportação aos poucos, transação de teste. */
  export: boolean
  testTransaction: boolean
  outcome: 'ok' | 'error' | 'denied'
  errorCode: string | null
  durationMs: number
}

let observer: ((event: DatabaseQueryEvent) => void) | null = null

/** Quem recebe cada consulta (o app, o CLI e o MCP mandam para o Control Plane); null desliga. */
export function setDatabaseObserver(next: ((event: DatabaseQueryEvent) => void) | null): void {
  observer = next
}

/** Avisa quem observa. Nunca lança nem atrasa a consulta. */
export function recordDatabaseQuery(event: DatabaseQueryEvent): void {
  if (!observer) return
  try {
    observer(event)
  } catch {
    // a trilha é melhor esforço
  }
}
