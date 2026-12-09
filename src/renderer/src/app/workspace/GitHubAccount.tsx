import { useCallback, useEffect, useState } from 'react'
import { CircleUserRound, Copy, ExternalLink, KeyRound, LogIn, LogOut } from 'lucide-react'
import type { GitHubAccountView } from '@shared/ipc'
import { Button, cx, useToast } from '../../design-system'
import { t } from '../../i18n'

const icon = { size: 14, strokeWidth: 1.75, 'aria-hidden': true } as const

/** Avisa as outras partes da tela que a conta mudou (o Explorador, o seletor de repositórios). */
export const GITHUB_ACCOUNT_CHANGED = 'vvpost:github-account'

/**
 * A conta do GitHub no VVPost (docs/git-workspace.md, Conta do GitHub no VVPost), como no Visual Studio: "Entrar com
 * GitHub" mostra um código, abre o github.com/login/device e espera a autorização; "Usar um token" aceita um token
 * pessoal. Com a conta, o conector Git lista, cria e clona, e o Git do app faz o push com ela. `compact`: uma linha só
 * (o topo do Explorador); sem ele, o painel inteiro (o seletor de repositórios sem conta).
 */
export function GitHubAccount(props: { compact?: boolean; onChange?: () => void }) {
  const [view, setView] = useState<GitHubAccountView | null>(null)
  const [busy, setBusy] = useState(false)
  const [tokenMode, setTokenMode] = useState(false)
  const [token, setToken] = useState('')
  const [error, setError] = useState<string | null>(null)
  const notify = useToast()
  const { onChange } = props

  const load = useCallback(() => {
    void window.vvpost.githubAccount({ op: 'status' }).then((r) => r.ok && setView(r.value))
  }, [])
  useEffect(() => {
    load()
    window.addEventListener(GITHUB_ACCOUNT_CHANGED, load)
    return () => window.removeEventListener(GITHUB_ACCOUNT_CHANGED, load)
  }, [load])

  const changed = (next: GitHubAccountView, message?: string) => {
    setView(next)
    setError(null)
    setToken('')
    setTokenMode(false)
    if (message) notify(message, 'success')
    window.dispatchEvent(new Event(GITHUB_ACCOUNT_CHANGED))
    onChange?.()
  }

  const signIn = async () => {
    setBusy(true)
    setError(null)
    try {
      const started = await window.vvpost.githubAccount({ op: 'device-start' })
      if (!started.ok) return setError(started.message)
      setView(started.value)
      const done = await window.vvpost.githubAccount({ op: 'device-wait' })
      if (!done.ok) return setError(done.message)
      changed(done.value, t('Entrou no GitHub como {login}.', { login: done.value.account?.login ?? '' }))
    } finally {
      setBusy(false)
      load()
    }
  }
  const cancel = () => void window.vvpost.githubAccount({ op: 'device-cancel' }).then((r) => r.ok && setView(r.value))
  const withToken = async () => {
    setBusy(true)
    try {
      const r = await window.vvpost.githubAccount({ op: 'token', token })
      if (!r.ok) return setError(r.message)
      changed(r.value, t('Entrou no GitHub como {login}.', { login: r.value.account?.login ?? '' }))
    } finally {
      setBusy(false)
    }
  }
  const signOut = async () => {
    const r = await window.vvpost.githubAccount({ op: 'logout' })
    if (r.ok) changed(r.value, t('Saiu da conta do GitHub no VVPost.'))
  }

  if (!view) return null
  const account = view.account
  const pending = view.pending

  if (account && !tokenMode) {
    return (
      <div className={cx('flex min-w-0 items-center gap-1.5 text-[11px] text-muted', props.compact ? 'h-7 pl-2 pr-1' : 'py-1')} aria-label={t('Conta do GitHub')}>
        <CircleUserRound {...icon} />
        <span className="min-w-0 flex-1 truncate" title={account.source === 'vvpost' ? t('Conta entrada no VVPost; o token fica no cofre do sistema') : t('Credencial que já estava na máquina (gh, Git Credential Manager ou GH_TOKEN)')}>
          {account.source === 'vvpost' ? t('GitHub: {login}', { login: account.login }) : t('GitHub: {login} (da máquina)', { login: account.login })}
        </span>
        {account.source === 'vvpost' ? (
          <button type="button" onClick={() => void signOut()} title={t('Sair da conta do GitHub')} aria-label={t('Sair da conta do GitHub')} className="flex h-5 w-5 items-center justify-center rounded-[var(--radius-control)] text-faint hover:text-fg">
            <LogOut size={12} aria-hidden />
          </button>
        ) : (
          <button type="button" onClick={() => (view.deviceFlow ? void signIn() : setTokenMode(true))} className="shrink-0 text-faint underline-offset-2 hover:text-fg hover:underline">
            {t('Entrar no VVPost')}
          </button>
        )}
      </div>
    )
  }

  return (
    <div className={cx('flex flex-col gap-1.5 text-[11px]', props.compact ? 'px-2 py-1' : 'rounded-[var(--radius-control)] border border-border p-2')} aria-label={t('Conta do GitHub')}>
      {pending ? (
        <>
          <p className="text-muted">{t('Digite este código no GitHub para autorizar o VVPost:')}</p>
          <div className="flex items-center gap-1.5">
            <code className="rounded-[var(--radius-control)] bg-surface px-2 py-1 font-mono text-[13px] tracking-widest text-fg" aria-label={t('Código de autorização')}>
              {pending.userCode}
            </code>
            <Button size="sm" icon={<Copy {...icon} />} onClick={() => void navigator.clipboard.writeText(pending.userCode).then(() => notify(t('Código copiado.'), 'success'))}>
              {t('Copiar')}
            </Button>
            <Button size="sm" variant="ghost" icon={<ExternalLink {...icon} />} onClick={() => void window.open(pending.verificationUri, '_blank')}>
              {t('Abrir o GitHub')}
            </Button>
          </div>
          <div className="flex items-center gap-1.5 text-faint">
            <span className="flex-1">{t('Esperando a autorização…')}</span>
            <Button size="sm" variant="ghost" onClick={cancel}>
              {t('Cancelar')}
            </Button>
          </div>
        </>
      ) : tokenMode || !view.deviceFlow ? (
        <form
          className="flex flex-col gap-1.5"
          onSubmit={(e) => {
            e.preventDefault()
            void withToken()
          }}
        >
          <label className="flex flex-col gap-1 text-muted">
            {t('Token pessoal do GitHub (acesso a repositórios e leitura das organizações)')}
            <input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} aria-label={t('Token do GitHub')} className="h-7 rounded-[var(--radius-control)] border border-border bg-transparent px-2 font-mono text-fg" />
          </label>
          <div className="flex items-center gap-1.5">
            <Button type="submit" size="sm" variant="primary" icon={<KeyRound {...icon} />} disabled={busy || !token.trim()}>
              {t('Entrar')}
            </Button>
            <Button type="button" size="sm" variant="ghost" icon={<ExternalLink {...icon} />} onClick={() => void window.open('https://github.com/settings/personal-access-tokens/new', '_blank')}>
              {t('Criar um token')}
            </Button>
            {view.deviceFlow && (
              <Button type="button" size="sm" variant="ghost" onClick={() => setTokenMode(false)}>
                {t('Voltar')}
              </Button>
            )}
          </div>
        </form>
      ) : (
        <div className="flex items-center gap-1.5">
          <Button size="sm" variant="primary" icon={<LogIn {...icon} />} disabled={busy} onClick={() => void signIn()}>
            {t('Entrar com GitHub')}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setTokenMode(true)}>
            {t('Usar um token')}
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
    </div>
  )
}
