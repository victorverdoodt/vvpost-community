import { useCallback, useEffect, useState } from 'react'
import { Copy, Download, ExternalLink, Globe, LogIn } from 'lucide-react'
import type { WebhookTunnelState } from '@shared/ipc'
import { Badge, Button, buttonClass, Field, InspectorSection, type Tone } from '../../design-system'
import { t } from '../../i18n'

const STATUS: Record<WebhookTunnelState['status'], { text: string; tone: Tone }> = {
  off: { text: t('fechado'), tone: 'neutral' },
  checking: { text: t('conferindo o devtunnel'), tone: 'info' },
  missingCli: { text: t('sem o devtunnel'), tone: 'warning' },
  installing: { text: t('baixando o devtunnel'), tone: 'info' },
  needsLogin: { text: t('pede login'), tone: 'warning' },
  login: { text: t('entrando'), tone: 'info' },
  starting: { text: t('abrindo'), tone: 'info' },
  running: { text: t('aberto'), tone: 'success' },
  error: { text: t('erro'), tone: 'danger' }
}

const BUSY = new Set<WebhookTunnelState['status']>(['checking', 'installing', 'starting'])

/** O Dev Tunnel dos webhooks, acompanhado ao vivo (o login por código e a queda chegam do main). */
export function useWebhookTunnel(onServerChange?: () => void) {
  const [state, setState] = useState<WebhookTunnelState | null>(null)
  // Abrir o túnel liga o servidor (e fechar o servidor fecha o túnel): a barra de status acompanha na hora.
  const status = state?.status
  useEffect(() => {
    if (status === 'running' || status === 'off') onServerChange?.()
  }, [status, onServerChange])
  useEffect(() => {
    let alive = true
    void window.vvpost.getWebhookTunnel().then((s) => alive && setState(s))
    const off = window.vvpost.onWebhookTunnelChange(setState)
    return () => {
      alive = false
      off()
    }
  }, [])
  // A escolha de URL fixa vale para os próximos túneis (lembrada nesta máquina).
  const [persistent, setPersistentPref] = useState(() => readPref())
  const open = useCallback(
    (fixed: boolean = persistent) => void window.vvpost.setWebhookTunnel({ enabled: true, persistent: fixed }).then(setState),
    [persistent]
  )
  const setPersistent = useCallback(
    (fixed: boolean) => {
      setPersistentPref(fixed)
      writePref(fixed)
      if (state?.status === 'running') open(fixed)
    },
    [open, state?.status]
  )
  const close = useCallback(() => void window.vvpost.setWebhookTunnel({ enabled: false }).then(setState), [])
  const login = useCallback((provider: 'microsoft' | 'github') => void window.vvpost.loginWebhookTunnel(provider).then(setState), [])
  const install = useCallback(() => void window.vvpost.installDevtunnel().then(setState), [])
  return { state, persistent, setPersistent, open, close, login, install }
}

const PREF = 'vvpost.webhooks.persistentTunnel'
function readPref(): boolean {
  try {
    return localStorage.getItem(PREF) === '1'
  } catch {
    return false
  }
}
function writePref(value: boolean): void {
  try {
    localStorage.setItem(PREF, value ? '1' : '0')
  } catch {
    // Sem armazenamento: a escolha vale até fechar o painel.
  }
}

export type WebhookTunnel = ReturnType<typeof useWebhookTunnel>

/** Botão da barra do painel: abre o túnel (e o servidor) ou mostra a URL pública. */
export function TunnelButton({ tunnel, onCopy }: { tunnel: WebhookTunnel; onCopy: (text: string, what: string) => void }) {
  const s = tunnel.state
  if (s?.status === 'running' && s.url) {
    return (
      <>
        <button
          type="button"
          className="flex min-w-0 items-center gap-1.5 rounded px-1.5 py-0.5 font-mono text-xs text-success hover:bg-border/60"
          title={t('Copiar a URL pública (Dev Tunnel)')}
          onClick={() => onCopy(s.url!, t('URL pública copiada'))}
        >
          <Globe size={12} aria-hidden />
          <span className="truncate">{s.url}</span>
          <Copy size={12} aria-hidden />
        </button>
        <Button size="sm" variant="ghost" onClick={tunnel.close}>
          {t('Fechar o túnel')}
        </Button>
      </>
    )
  }
  return (
    <Button
      size="sm"
      variant="secondary"
      icon={<Globe size={14} aria-hidden />}
      disabled={!!s && (BUSY.has(s.status) || s.status === 'login')}
      title={t('Expõe o servidor de webhooks na internet por um Dev Tunnel da Microsoft')}
      onClick={() => tunnel.open()}
    >
      {s && BUSY.has(s.status) ? t('Abrindo o túnel…') : t('Expor na internet')}
    </Button>
  )
}

/** Seção do inspector: estado, URL fixa ou temporária, login por código e download do CLI. */
export function TunnelSection({ tunnel, onCopy }: { tunnel: WebhookTunnel; onCopy: (text: string, what: string) => void }) {
  const s = tunnel.state
  if (!s) return null
  const label = STATUS[s.status]
  return (
    <InspectorSection title={t('Dev Tunnel')}>
      <Field label={t('Estado')}>
        <Badge tone={label.tone}>{label.text}</Badge>
      </Field>
      {s.url && (
        <Field label={t('URL pública')}>
          <button type="button" className="truncate font-mono text-left hover:underline" title={t('Copiar')} onClick={() => onCopy(s.url!, t('URL pública copiada'))}>
            {s.url}
          </button>
        </Field>
      )}
      {s.tunnelId && <Field label={t('Túnel')}>{s.tunnelId}</Field>}
      {s.account && <Field label={t('Conta')}>{s.account}</Field>}
      <div className="flex flex-col gap-2 px-3 pb-3 text-xs">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={tunnel.persistent}
            disabled={BUSY.has(s.status) || s.status === 'login'}
            onChange={(e) => tunnel.setPersistent(e.target.checked)}
          />
          {t('URL fixa para este workspace (túnel persistente)')}
        </label>
        {s.message && <p className={s.status === 'error' ? 'text-danger' : 'text-muted'}>{s.message}</p>}
        {s.status === 'missingCli' && (
          <>
            <p className="text-muted">
              {t('O túnel usa o CLI devtunnel da Microsoft, o mesmo do Visual Studio. {x}', { x: s.canInstall ? t('O VVPost baixa o executável oficial para a pasta dele, sem instalador nem PowerShell.') : t('Instale com winget install Microsoft.devtunnel.') })}
            </p>
            {s.canInstall && (
              <Button size="sm" variant="primary" icon={<Download size={14} aria-hidden />} onClick={tunnel.install}>
                {t('Baixar o devtunnel')}
              </Button>
            )}
          </>
        )}
        {(s.status === 'needsLogin' || (s.status === 'login' && !s.login)) && (
          <>
            <p className="text-muted">{t('Entre uma vez com a conta Microsoft ou GitHub; o devtunnel guarda o login no cofre do sistema.')}</p>
            <div className="flex gap-2">
              <Button size="sm" variant="primary" icon={<LogIn size={14} aria-hidden />} disabled={s.status === 'login'} onClick={() => tunnel.login('microsoft')}>
                {t('Microsoft')}
              </Button>
              <Button size="sm" variant="secondary" icon={<LogIn size={14} aria-hidden />} disabled={s.status === 'login'} onClick={() => tunnel.login('github')}>
                GitHub
              </Button>
            </div>
          </>
        )}
        {s.status === 'login' && s.login && (
          <div className="flex flex-col gap-2 rounded-[var(--radius-control)] bg-surface p-2">
            <p>{t('Abra a página e digite o código:')}</p>
            <button type="button" className="self-start font-mono text-base font-semibold tracking-widest hover:underline" title={t('Copiar o código')} onClick={() => onCopy(s.login!.code, t('Código copiado'))}>
              {s.login.code}
            </button>
            <a href={s.login.url} target="_blank" rel="noreferrer" className={buttonClass('secondary')}>
              <ExternalLink size={14} aria-hidden /> {s.login.url}
            </a>
          </div>
        )}
        {s.inspectUrl && (
          <a href={s.inspectUrl} target="_blank" rel="noreferrer" className="text-accent hover:underline">
            {t('Ver o tráfego no Dev Tunnels')}
          </a>
        )}
        <p className="text-muted">
          {t('Acesso anônimo: qualquer um com a URL chega ao servidor. Use assinatura nos hooks e feche o túnel quando terminar. Nos fluxos, {text} vale a URL pública.', { text: '{{$webhookUrl}}' })}
        </p>
      </div>
    </InspectorSection>
  )
}
