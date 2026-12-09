import { join } from 'node:path'
import { defaultUserDataDir } from '@vvpost/core/paths'
import { setGitHubAuth } from './git'
import { GitConnectorError, machineGitHubToken, type Fetch } from './git-connector'
import { t } from '../i18n'

/**
 * A conta do GitHub entrada no próprio VVPost (docs/git-workspace.md, Conta do GitHub no VVPost), como no Visual Studio:
 * pelo device flow do OAuth (o app mostra um código, a pessoa autoriza em github.com) ou por um token pessoal colado. O
 * token fica no cofre local da pasta de usuário (cifrado, a chave no cofre do sistema), vale para qualquer workspace e
 * nunca entra num projeto, num log ou no VVBuilder. Com a conta, o conector Git lista, cria e clona, e o Git do app
 * (clone, fetch, pull, push) autentica no github.com por um cabeçalho só do processo, sem gravar nada na configuração.
 * Sem conta, vale a credencial que já está na máquina (machineGitHubToken).
 */

/** O Client ID do OAuth App do VVPost (público; o device flow não usa segredo). Vazio: só o token pessoal. */
export const GITHUB_CLIENT_ID = 'Ov23ligdwyt6l29j62Gh'
/** O que o login pede: repositórios (inclusive privados) e as organizações, para o "Criar no GitHub" escolher o dono. */
export const GITHUB_SCOPES = 'repo read:org'

const SCOPE = 'github'

export interface GitHubAccount {
  login: string
  /** De onde veio a credencial: a conta entrada no VVPost, ou a da máquina (gh, GCM, GH_TOKEN). */
  source: 'vvpost' | 'machine'
}

export interface GitHubAccountStatus {
  account: GitHubAccount | null
  /** O login de um clique (device flow) está disponível: há Client ID. */
  deviceFlow: boolean
}

const accountDir = (env: NodeJS.ProcessEnv) => join(defaultUserDataDir(env), 'contas')

export function githubClientId(env: NodeJS.ProcessEnv = process.env): string {
  return (env['VVPOST_GITHUB_CLIENT_ID'] ?? GITHUB_CLIENT_ID).trim()
}

function webOf(env: NodeJS.ProcessEnv): string {
  const api = (env['VVPOST_GITHUB_API'] ?? 'https://api.github.com').replace(/\/+$/, '')
  return api === 'https://api.github.com' ? 'https://github.com' : api.replace(/\/api\/v3$/, '')
}

interface StoredAccount {
  login: string
  token: string
  /** O token expira (OAuth App com "Expire user access tokens"): quando, em ms, e o refresh_token de uso único. */
  expiresAt?: number
  refresh?: string
  refreshExpiresAt?: number
}

async function readAccount(env: NodeJS.ProcessEnv): Promise<StoredAccount | null> {
  const { readVault } = await import('@vvpost/core/vault')
  // No Windows a leitura pode cair enquanto outro processo (a CLI, o app) grava o cofre: tenta de novo antes de dizer
  // que não há conta, para a tela não piscar "sem conta" no meio de um login.
  let store: Record<string, Record<string, string>> = {}
  for (let attempt = 0; ; attempt++) {
    try {
      store = await readVault(accountDir(env), env)
      break
    } catch (e) {
      if (attempt >= 3) throw e
      await new Promise((r) => setTimeout(r, 100 * (attempt + 1)))
    }
  }
  const entry = store[SCOPE]
  if (!entry?.['token'] || !entry['login']) return null
  const num = (k: string) => (entry[k] && Number.isFinite(Number(entry[k])) ? Number(entry[k]) : undefined)
  return {
    login: entry['login'],
    token: entry['token'],
    ...(num('expiresAt') && { expiresAt: num('expiresAt') }),
    ...(entry['refresh'] && { refresh: entry['refresh'] }),
    ...(num('refreshExpiresAt') && { refreshExpiresAt: num('refreshExpiresAt') })
  }
}

async function writeAccount(env: NodeJS.ProcessEnv, account: StoredAccount): Promise<void> {
  const { updateVault } = await import('@vvpost/core/vault')
  await updateVault(accountDir(env), (store) => {
    store[SCOPE] = {
      login: account.login,
      token: account.token,
      ...(account.expiresAt && { expiresAt: String(account.expiresAt) }),
      ...(account.refresh && { refresh: account.refresh }),
      ...(account.refreshExpiresAt && { refreshExpiresAt: String(account.refreshExpiresAt) })
    }
  }, env)
}

/** O que o GitHub devolve junto do token que expira: em quanto tempo e o refresh_token. */
function expiryOf(body: Record<string, unknown>, now = Date.now()): Pick<StoredAccount, 'expiresAt' | 'refresh' | 'refreshExpiresAt'> {
  const secs = (k: string) => (typeof body[k] === 'number' || typeof body[k] === 'string' ? Number(body[k]) : NaN)
  return {
    ...(secs('expires_in') > 0 && { expiresAt: now + secs('expires_in') * 1000 }),
    ...(typeof body['refresh_token'] === 'string' && { refresh: body['refresh_token'] }),
    ...(secs('refresh_token_expires_in') > 0 && { refreshExpiresAt: now + secs('refresh_token_expires_in') * 1000 })
  }
}

/** Margem: o token que expira em menos que isto já é renovado. */
const REFRESH_MARGIN_MS = 5 * 60_000
// Um refresh por vez neste processo: o refresh_token é de uso único.
let refreshing: Promise<StoredAccount | null> | null = null

/**
 * Renova o token que expirou (ou está para expirar) pelo refresh_token, sem client_secret (o token veio do device
 * flow), e grava o par novo. Refresh recusado (bad_refresh_token): se outro processo (o app e a CLI) já renovou, vale o
 * que ele gravou; senão a conta sai e a pessoa entra de novo.
 */
async function renew(env: NodeJS.ProcessEnv, doFetch: Fetch, account: StoredAccount): Promise<StoredAccount | null> {
  if (!account.refresh || (account.refreshExpiresAt && Date.now() >= account.refreshExpiresAt)) return null
  let body: Record<string, unknown> = {}
  try {
    const res = await doFetch(`${webOf(env)}/login/oauth/access_token`, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'vvpost' },
      body: form({ client_id: githubClientId(env), grant_type: 'refresh_token', refresh_token: account.refresh })
    })
    body = (await res.json().catch(() => ({}))) as Record<string, unknown>
  } catch {
    // Sem rede: a conta fica como está, e a próxima chamada tenta de novo.
    return account
  }
  if (typeof body['access_token'] === 'string') {
    const next: StoredAccount = { login: account.login, token: body['access_token'], ...expiryOf(body) }
    await writeAccount(env, next)
    return next
  }
  const now = await readAccount(env)
  if (now && now.token !== account.token) return now
  // Sem rede ou o GitHub fora: a conta fica, e a próxima chamada tenta de novo.
  if (body['error'] !== 'bad_refresh_token' && body['error'] !== 'unauthorized_client') return account
  await forgetGitHubAccount(env)
  return null
}

/** A conta salva no VVPost (login e token), já renovada quando o token expira; null sem conta. */
export async function savedGitHubAccount(env: NodeJS.ProcessEnv = process.env, doFetch: Fetch = (url, init) => fetch(url, init)): Promise<{ login: string; token: string } | null> {
  const account = await readAccount(env).catch(() => null)
  if (!account) return null
  if (!account.expiresAt || Date.now() < account.expiresAt - REFRESH_MARGIN_MS) return { login: account.login, token: account.token }
  refreshing ??= renew(env, doFetch, account).finally(() => (refreshing = null))
  const renewed = await refreshing
  return renewed && { login: renewed.login, token: renewed.token }
}

/** O token do GitHub que o VVPost usa: o da conta entrada no app; sem ela, o da máquina. */
export async function gitHubToken(env: NodeJS.ProcessEnv = process.env): Promise<string | null> {
  return (await savedGitHubAccount(env))?.token ?? (await machineGitHubToken(env))
}

/** Liga (ou desliga) a autenticação do Git do processo pela conta salva. Chamado ao abrir o app, entrar e sair. */
export async function applyGitHubAuth(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const saved = await savedGitHubAccount(env).catch(() => null)
  const stored = saved && (await readAccount(env).catch(() => null))
  setGitHubAuth(
    saved
      ? {
          token: saved.token,
          web: webOf(env),
          // O token que expira se renova antes do próximo comando do Git (git.ts).
          ...(stored?.expiresAt && { expiresAt: stored.expiresAt, refresh: () => applyGitHubAuth(env) })
        }
      : null
  )
}

async function userOf(token: string, env: NodeJS.ProcessEnv, doFetch: Fetch): Promise<string> {
  const api = (env['VVPOST_GITHUB_API'] ?? 'https://api.github.com').replace(/\/+$/, '')
  const res = await doFetch(`${api}/user`, {
    headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${token}`, 'user-agent': 'vvpost', 'x-github-api-version': '2022-11-28' }
  })
  if (res.status === 401) throw new GitConnectorError(t('O GitHub recusou o token (401): confira se ele não expirou.'), 'NO_CREDENTIAL')
  if (!res.ok) throw new GitConnectorError(t('GitHub respondeu {status}: {message}', { status: res.status, message: (await res.text().catch(() => '')).slice(0, 200) }), 'HTTP')
  const login = (await res.json()) as { login?: unknown }
  if (typeof login.login !== 'string') throw new GitConnectorError(t('O GitHub não disse de quem é o token.'), 'HTTP')
  return login.login
}

/** Confere o token no GitHub e salva a conta no cofre (o token pessoal colado, ou o que veio do device flow). */
export async function saveGitHubToken(
  token: string,
  opts: { env?: NodeJS.ProcessEnv; fetch?: Fetch; expiry?: Pick<StoredAccount, 'expiresAt' | 'refresh' | 'refreshExpiresAt'> } = {}
): Promise<GitHubAccount> {
  const env = opts.env ?? process.env
  const clean = token.trim()
  if (!clean || /\s/.test(clean)) throw new GitConnectorError(t('Cole o token inteiro, sem espaços.'), 'INVALID')
  const login = await userOf(clean, env, opts.fetch ?? ((url, init) => fetch(url, init)))
  await writeAccount(env, { login, token: clean, ...opts.expiry })
  await applyGitHubAuth(env)
  return { login, source: 'vvpost' }
}

/** Sai da conta: apaga o token do cofre. A credencial da máquina, se houver, volta a valer. */
export async function forgetGitHubAccount(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const { updateVault } = await import('@vvpost/core/vault')
  await updateVault(accountDir(env), (store) => {
    delete store[SCOPE]
  }, env)
  setGitHubAuth(null)
}

/** A conta em uso: a do VVPost, ou a da máquina (perguntando ao GitHub de quem é), ou nenhuma. */
export async function gitHubAccountStatus(opts: { env?: NodeJS.ProcessEnv; fetch?: Fetch } = {}): Promise<GitHubAccountStatus> {
  const env = opts.env ?? process.env
  const deviceFlow = !!githubClientId(env)
  const saved = await savedGitHubAccount(env, opts.fetch).catch(() => null)
  if (saved) return { account: { login: saved.login, source: 'vvpost' }, deviceFlow }
  const machine = await machineGitHubToken(env)
  if (!machine) return { account: null, deviceFlow }
  try {
    return { account: { login: await userOf(machine, env, opts.fetch ?? ((url, init) => fetch(url, init))), source: 'machine' }, deviceFlow }
  } catch {
    return { account: null, deviceFlow }
  }
}

export interface DeviceCode {
  /** O código que a pessoa digita em verificationUri. */
  userCode: string
  verificationUri: string
  /** Segundos até o código expirar. */
  expiresIn: number
  /** Segundos entre as consultas. */
  interval: number
  deviceCode: string
}

const form = (fields: Record<string, string>) => new URLSearchParams(fields).toString()

/** Começa o device flow: o GitHub devolve o código que a pessoa confirma no navegador. */
export async function startDeviceLogin(opts: { env?: NodeJS.ProcessEnv; fetch?: Fetch } = {}): Promise<DeviceCode> {
  const env = opts.env ?? process.env
  const clientId = githubClientId(env)
  if (!clientId) throw new GitConnectorError(t('O login de um clique ainda não está disponível nesta versão: entre com um token pessoal.'), 'INVALID')
  const doFetch = opts.fetch ?? ((url, init) => fetch(url, init))
  const res = await doFetch(`${webOf(env)}/login/device/code`, {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'vvpost' },
    body: form({ client_id: clientId, scope: GITHUB_SCOPES })
  })
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok || typeof body['device_code'] !== 'string' || typeof body['user_code'] !== 'string') {
    throw new GitConnectorError(t('O GitHub não começou o login: {message}', { message: String(body['error_description'] ?? body['error'] ?? res.status) }), 'HTTP')
  }
  return {
    deviceCode: body['device_code'],
    userCode: body['user_code'],
    verificationUri: typeof body['verification_uri'] === 'string' ? body['verification_uri'] : `${webOf(env)}/login/device`,
    expiresIn: Number(body['expires_in'] ?? 900),
    interval: Math.max(Number(body['interval'] ?? 5), 1)
  }
}

/**
 * Espera a pessoa autorizar o código e salva a conta. Respeita o intervalo do GitHub (e o slow_down); para no
 * expired_token, no access_denied ou no `signal`.
 */
export async function finishDeviceLogin(
  code: DeviceCode,
  opts: { env?: NodeJS.ProcessEnv; fetch?: Fetch; signal?: AbortSignal; sleep?: (ms: number) => Promise<void> } = {}
): Promise<GitHubAccount> {
  const env = opts.env ?? process.env
  const doFetch = opts.fetch ?? ((url, init) => fetch(url, init))
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  let interval = code.interval
  const deadline = Date.now() + code.expiresIn * 1000
  while (Date.now() < deadline) {
    await sleep(interval * 1000)
    if (opts.signal?.aborted) throw new GitConnectorError(t('Login cancelado.'), 'INVALID')
    const res = await doFetch(`${webOf(env)}/login/oauth/access_token`, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'vvpost' },
      body: form({ client_id: githubClientId(env), device_code: code.deviceCode, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' })
    })
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>
    if (typeof body['access_token'] === 'string') return saveGitHubToken(body['access_token'], { env, fetch: doFetch, expiry: expiryOf(body) })
    const error = body['error']
    if (error === 'authorization_pending') continue
    if (error === 'slow_down') {
      interval = Number(body['interval'] ?? interval + 5)
      continue
    }
    if (error === 'access_denied') throw new GitConnectorError(t('O login foi recusado no GitHub.'), 'NO_CREDENTIAL')
    if (error === 'expired_token') break
    throw new GitConnectorError(t('O GitHub não concluiu o login: {message}', { message: String(body['error_description'] ?? error ?? res.status) }), 'HTTP')
  }
  throw new GitConnectorError(t('O código expirou antes da autorização: comece o login de novo.'), 'NO_CREDENTIAL')
}
