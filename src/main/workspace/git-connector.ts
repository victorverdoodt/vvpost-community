import { execFile } from 'node:child_process'
import { t } from '../i18n'

/**
 * O conector Git do VVPost (docs/git-workspace.md, Conector Git): lista, cria e clona repositórios do provedor, como a
 * lista de repositórios do Claude Code. Hoje o provedor é o GitHub; GitLab e Azure DevOps entram depois pela mesma
 * interface (GitProvider). A credencial é a conta entrada no próprio VVPost (github-account.ts) ou, sem ela, a que já está
 * na máquina (GH_TOKEN/GITHUB_TOKEN, o `gh auth token` ou o Git Credential Manager pelo `git credential fill`), lida a cada
 * uso: nunca vai para o workspace, nem para o VVBuilder.
 */

export interface GitRepoSummary {
  /** dono/nome */
  fullName: string
  private: boolean
  description: string | null
  defaultBranch: string | null
  /** URL https para o clone (sem credencial: o Git da máquina autentica). */
  cloneUrl: string
  htmlUrl: string
  updatedAt: string | null
}

export interface GitProvider {
  id: 'github'
  /** A conta da credencial e as organizações dela, para o "Criar no GitHub" escolher o dono. */
  whoami(): Promise<{ login: string; orgs: string[] }>
  list(opts?: { query?: string; limit?: number }): Promise<GitRepoSummary[]>
  create(input: { name: string; owner?: string; private?: boolean; description?: string }): Promise<GitRepoSummary>
  cloneUrl(fullName: string): string
}

export type Fetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown>; text(): Promise<string> }>

export class GitConnectorError extends Error {
  constructor(
    message: string,
    readonly code: 'NO_CREDENTIAL' | 'HTTP' | 'INVALID'
  ) {
    super(message)
  }
}

export const REPO_NAME = /^[A-Za-z0-9_.-]{1,100}$/
export const FULL_NAME = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/

function run(cmd: string, args: string[], input?: string, env: NodeJS.ProcessEnv = process.env): Promise<string | null> {
  return new Promise((resolve) => {
    const child = execFile(cmd, args, { timeout: 10_000, windowsHide: true, encoding: 'utf8', env: { ...env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GH_PROMPT_DISABLED: '1' } }, (err, stdout) => resolve(err ? null : stdout))
    child.stdin?.end(input ?? '')
  })
}

/**
 * O token do GitHub desta máquina, sem perguntar nada: variável de ambiente, `gh auth token`, ou a credencial que o Git
 * já guarda para github.com. null quando não há nenhuma.
 */
export async function machineGitHubToken(env: NodeJS.ProcessEnv = process.env, host = 'github.com'): Promise<string | null> {
  const fromEnv = env['GH_TOKEN'] || env['GITHUB_TOKEN']
  if (fromEnv) return fromEnv.trim()
  const gh = await run('gh', ['auth', 'token', '--hostname', host], undefined, env)
  if (gh?.trim()) return gh.trim()
  const filled = await run('git', ['credential', 'fill'], `protocol=https\nhost=${host}\n\n`, env)
  const password = filled?.match(/^password=(.+)$/m)?.[1]?.trim()
  return password || null
}

function summary(raw: Record<string, unknown>): GitRepoSummary {
  return {
    fullName: String(raw['full_name']),
    private: raw['private'] === true,
    description: typeof raw['description'] === 'string' ? raw['description'] : null,
    defaultBranch: typeof raw['default_branch'] === 'string' ? raw['default_branch'] : null,
    cloneUrl: String(raw['clone_url'] ?? `https://github.com/${String(raw['full_name'])}.git`),
    htmlUrl: String(raw['html_url'] ?? `https://github.com/${String(raw['full_name'])}`),
    updatedAt: typeof raw['updated_at'] === 'string' ? raw['updated_at'] : null
  }
}

/**
 * O GitHub pela API REST. `api` muda para o GitHub Enterprise Server (VVPOST_GITHUB_API); `token` e `fetch` entram nos
 * testes. O token só vai no cabeçalho Authorization desta API.
 */
export function githubProvider(opts: { token?: () => Promise<string | null>; fetch?: Fetch; api?: string } = {}): GitProvider {
  const api = (opts.api ?? process.env['VVPOST_GITHUB_API'] ?? 'https://api.github.com').replace(/\/+$/, '')
  const web = api === 'https://api.github.com' ? 'https://github.com' : api.replace(/\/api\/v3$/, '')
  const doFetch: Fetch = opts.fetch ?? ((url, init) => fetch(url, init))
  // A conta entrada no VVPost primeiro; sem ela, a credencial da máquina.
  const getToken = opts.token ?? (async () => (await import('./github-account')).gitHubToken())

  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const token = await getToken()
    if (!token) {
      throw new GitConnectorError(t('Sem conta do GitHub: entre pelo VVPost (Entrar com GitHub, ou vvpost git login) e tente de novo.'), 'NO_CREDENTIAL')
    }
    const res = await doFetch(`${api}${path}`, {
      method,
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        'x-github-api-version': '2022-11-28',
        'user-agent': 'vvpost',
        ...(body !== undefined && { 'content-type': 'application/json' })
      },
      ...(body !== undefined && { body: JSON.stringify(body) })
    })
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      let message = text.slice(0, 300)
      try {
        const parsed = JSON.parse(text) as { message?: string; errors?: { message?: string }[] }
        message = [parsed.message, ...(parsed.errors ?? []).map((e) => e.message)].filter(Boolean).join(': ')
      } catch {
        // corpo que não é JSON: vai como veio
      }
      if (res.status === 401) throw new GitConnectorError(t('O GitHub recusou a credencial (401): entre de novo pelo VVPost (Entrar com GitHub, ou vvpost git login).'), 'NO_CREDENTIAL')
      throw new GitConnectorError(t('GitHub respondeu {status}: {message}', { status: res.status, message }), 'HTTP')
    }
    return (await res.json()) as T
  }

  return {
    id: 'github',
    async whoami() {
      const [user, orgs] = await Promise.all([call<{ login: string }>('GET', '/user'), call<{ login: string }[]>('GET', '/user/orgs?per_page=100')])
      return { login: user.login, orgs: orgs.map((o) => o.login) }
    },
    async list({ query, limit = 100 } = {}) {
      const q = query?.trim().toLowerCase()
      const max = Math.min(Math.max(limit, 1), 300)
      const out: GitRepoSummary[] = []
      // Os mais recentes primeiro, até 3 páginas: a busca filtra no que veio (dono/nome e descrição).
      for (let page = 1; page <= 3 && out.length < max; page++) {
        const batch = await call<Record<string, unknown>[]>('GET', `/user/repos?per_page=100&page=${page}&sort=updated&affiliation=owner,collaborator,organization_member`)
        for (const raw of batch) {
          const repo = summary(raw)
          if (!q || repo.fullName.toLowerCase().includes(q) || repo.description?.toLowerCase().includes(q)) out.push(repo)
          if (out.length >= max) break
        }
        if (batch.length < 100) break
      }
      return out
    },
    async create({ name, owner, private: priv = true, description }) {
      if (!REPO_NAME.test(name)) throw new GitConnectorError(t('Nome de repositório inválido: {name} (letras, números, ponto, - e _).', { name }), 'INVALID')
      const body = { name, private: priv, ...(description && { description }), auto_init: false }
      const me = owner ? (await call<{ login: string }>('GET', '/user')).login : null
      const raw = await call<Record<string, unknown>>('POST', owner && owner !== me ? `/orgs/${encodeURIComponent(owner)}/repos` : '/user/repos', body)
      return summary(raw)
    },
    cloneUrl(fullName) {
      if (!FULL_NAME.test(fullName)) throw new GitConnectorError(t('Repositório inválido: {repo} (use dono/nome).', { repo: fullName }), 'INVALID')
      return `${web}/${fullName}.git` // i18n-ignore
    }
  }
}
