import { useProjectPreferences } from '../../app/shell/useProjectPreferences'
import { builderFlow } from '../../app/shell/builder-flow'
import { useEffect, useState, type ReactNode } from 'react'
import { Settings } from 'lucide-react'
import { useServices } from '../../app/shell/useAppServices'
import { useIdentity } from '../../app/shell/useIdentity'
import { rememberedExpanded, setSidebarExpanded } from '../../app/shell/Sidebar'
import { showOnboarding } from '../../app/shell/Onboarding'
import { Badge, Button, controlClass, formatShortcut, table, type Tone } from '../../design-system'
import { navigate } from '../../lib/navigate'
import { panels } from '../../panels/registry'
import { NetworkSettings } from './NetworkSettings'
import { t } from '../../i18n'
import type { LocalePreference } from '@shared/locale'

function Section(props: { title: string; children: ReactNode; description?: string }) {
  return (
    <section aria-label={props.title} className="flex flex-col gap-2 border-b border-border-subtle pb-5">
      <h3 className="text-[13px] font-semibold">{props.title}</h3>
      {props.description && <p className="text-muted">{props.description}</p>}
      {props.children}
    </section>
  )
}

function Row(props: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[12rem_1fr] items-center gap-3 py-1">
      <span className="text-muted">{props.label}</span>
      <div className="flex min-w-0 flex-wrap items-center gap-2">{props.children}</div>
    </div>
  )
}

function ProjectSettings() {
  const { project, dir, saving, error, refresh } = useProjectPreferences()
  const [builder, setBuilder] = useState(false)
  useEffect(() => {
    void window.vvpost.listPluginPages().then(r => setBuilder(r.ok && r.value.some(p => p.pluginId === 'vvpost-vvbuilder' && p.id === 'console')))
  }, [])
  if (!dir && !error) return null
  return (
    <Section title={t('Esteira do projeto')}>
      <p className="break-all text-muted">{dir}</p>
      {error && <p role="alert" className="text-danger">{error}</p>}
      {dir && project?.options.map(o => (
        <Row key={o.id} label={o.label}>
          <select className={controlClass} aria-label={o.label} disabled={saving} value={o.value}
            onChange={e => void refresh(dir, { [o.id]: e.target.value })}>
            {o.choices.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </Row>
      ))}
      {project?.options.some(o => o.id === 'esteira' && o.value === 'com') && (
        <div className="flex flex-wrap gap-2">
          {builder && <Button size="sm" variant="secondary" onClick={() => navigate({ module: 'plugin:vvpost-vvbuilder:console', route: 'esteira' })}>{t('Editar esteira')}</Button>}
          <Button size="sm" variant="secondary" onClick={() => {
            const flow = builderFlow('executar')
            navigate({ module: 'flows', flowId: flow.id, flow })
          }}>{t('Abrir modelo no Flow Studio')}</Button>
        </div>
      )}
    </Section>
  )
}

/** Idioma da interface: trocar grava a escolha e reabre a janela (o main passa o idioma ao abrir). */
function LanguageRow() {
  const [pref, setPref] = useState<LocalePreference | null>(null)
  useEffect(() => {
    void window.vvpost.getLocalePreference().then(setPref)
  }, [])
  return (
    <Row label={t('Idioma')}>
      <select
        aria-label={t('Idioma')}
        className={controlClass}
        value={pref ?? 'system'}
        disabled={pref === null}
        onChange={(e) => {
          const next = e.target.value as LocalePreference
          setPref(next)
          void window.vvpost.setLocalePreference(next)
        }}
      >
        <option value="system">{t('Igual ao sistema')}</option>
        {/* Cada idioma no próprio idioma, para quem não lê o atual achar o seu. */}
        <option value="pt-BR">Português (Brasil)</option>
        <option value="en">English</option>
      </select>
      <span className="text-muted">{t('A janela recarrega no idioma novo.')}</span>
    </Row>
  )
}

const STATUS: Record<string, { label: string; tone: Tone }> = {
  running: { label: t('Ligado'), tone: 'success' },
  starting: { label: t('Ligando…'), tone: 'info' },
  error: { label: t('Erro'), tone: 'danger' },
  off: { label: t('Desligado'), tone: 'neutral' }
}
const status = (s: string | undefined) => STATUS[s ?? 'off'] ?? STATUS['off']!

/**
 * Configurações: o que hoje fica espalhado pelo menu da conta, pela
 * barra de status e pelo botão da sidebar, num lugar só. Conta e perfil, serviços locais (Secret
 * Engine, MCP, webhooks), interface, atalhos e o estado do teste com usuários.
 */
export default function SettingsModule() {
  const services = useServices()
  const { identity, rename, signIn, signOut } = useIdentity()
  const [name, setName] = useState('')
  const [nameError, setNameError] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(rememberedExpanded)
  const [study, setStudy] = useState<boolean | null>(null)

  useEffect(() => {
    if (identity) setName(identity.profile.displayName)
  }, [identity])
  useEffect(() => {
    void window.vvpost.getUxStudyStatus().then(setStudy)
  }, [])

  const enterprise = identity?.enterprise
  const engine = services.engine
  // Recursos que a organização (ou VVPOST_DISABLE_FEATURES) desligou: o botão de ligar some, com o motivo.
  const off = (id: string) => identity?.features?.find((f) => f.id === id)
  const engineOff = engine?.mode !== 'enterpriseProxy' ? off('secretEmulator') : undefined
  const mcp = services.mcp
  const webhooks = services.webhooks
  const busy = services.busy !== null

  return (
    <div className="h-full overflow-auto">
      <div className="mx-auto flex max-w-3xl flex-col gap-5 px-6 py-5 text-xs">
        <div className="flex items-center gap-2">
          <Settings size={18} className="text-accent" aria-hidden />
          <h2 className="text-sm font-semibold">{t('Configurações')}</h2>
        </div>

        <ProjectSettings />
        <Section title={t('Conta e perfil')} description={t('O VVPost não pede conta: o perfil local fica nesta estação.')}>
          <Row label={t('Nome de exibição')}>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                void rename(name.trim()).then(setNameError)
              }}
            >
              <input
                aria-label={t('Nome de exibição')}
                className={`w-56 ${controlClass}`}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <Button size="sm" type="submit" disabled={!name.trim() || name.trim() === identity?.profile.displayName}>
                {t('Salvar')}
              </Button>
            </form>
            {nameError && <span className="text-danger">{nameError}</span>}
          </Row>
          {enterprise?.available ? (
            <>
              <Row label={t('Conta corporativa')}>
                {enterprise.session.status === 'signedIn' ? (
                  <>
                    <span>{enterprise.session.user?.name}</span>
                    {enterprise.organization && <Badge tone="accent">{enterprise.organization.name}</Badge>}
                    <Button size="sm" variant="ghost" onClick={signOut}>
                      {t('Sair')}
                    </Button>
                  </>
                ) : (
                  <Button size="sm" onClick={signIn}>
                    {t('Entrar com a conta corporativa')}
                  </Button>
                )}
              </Row>
              {enterprise.policy && (
                <Row label={t('Política da organização')}>
                  <span className="text-muted">
                    {enterprise.policy.allowWrites ? t('Escrita de segredos permitida') : t('Escrita de segredos bloqueada')} ·{' '}
                    {enterprise.policy.secretsProxyEnabled ? t('proxy de segredos ligado') : t('proxy de segredos desligado')}
                  </span>
                </Row>
              )}
            </>
          ) : (
            <Row label={t('Conta corporativa')}>
              <span className="text-muted">{t('Sem o módulo Enterprise: usuário local, sem sessão autenticada.')}</span>
            </Row>
          )}
        </Section>

        <Section
          title={t('Serviços locais')}
          description={t('Os mesmos botões da barra de status. Todos ouvem só em 127.0.0.1 e começam desligados.')}
        >
          {!!identity?.features?.length && (
            <Row label={t('Desligados pela organização')}>
              <ul className="flex flex-col gap-0.5">
                {identity.features.map((f) => (
                  <li key={f.id}>
                    <span className="text-fg">{f.label}</span> <span className="text-muted">({f.source})</span>
                  </li>
                ))}
              </ul>
            </Row>
          )}
          <Row label={t('Secret Engine (mock de Secret Managers)')}>
            <Badge tone={status(engine?.status).tone}>{status(engine?.status).label}</Badge>
            {engine?.status === 'running' && <span className="font-mono text-muted">:{engine.port}</span>}
            <Button
              size="sm"
              variant="ghost"
              disabled={busy || engine?.status === 'starting' || (!!engineOff && engine?.status !== 'running')}
              title={engineOff ? t('{label}: desligado pela {source}', { label: engineOff.label, source: engineOff.source }) : undefined}
              onClick={services.toggleEngine}
            >
              {engine?.status === 'running' ? t('Desligar') : t('Ligar')}
            </Button>
            {engine?.proxyAvailable && (
              <select
                aria-label={t('Modo do Secret Engine')}
                className={controlClass}
                value={engine.mode}
                disabled={busy}
                onChange={(e) => services.setEngineMode(e.target.value as 'localMock' | 'enterpriseProxy')}
              >
                <option value="localMock">Local Mock</option>
                <option value="enterpriseProxy">Cloud Proxy</option>
              </select>
            )}
          </Row>
          <Row label={t('Servidor MCP')}>
            <Badge tone={status(mcp?.status).tone}>{status(mcp?.status).label}</Badge>
            {mcp?.url && <span className="font-mono text-muted">{mcp.url}</span>}
            <Button
              size="sm"
              variant="ghost"
              disabled={busy || mcp?.status === 'starting' || (!!off('mcp') && mcp?.status !== 'running')}
              title={off('mcp') && t('{label}: desligado pela {source}', { label: off('mcp')!.label, source: off('mcp')!.source })}
              onClick={services.toggleMcp}
            >
              {mcp?.status === 'running' ? t('Desligar') : t('Ligar')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => navigate({ module: 'mcp' })}>
              {t('Abrir MCP & IA')}
            </Button>
          </Row>
          <Row label={t('Servidor de webhooks')}>
            <Badge tone={status(webhooks?.status).tone}>{status(webhooks?.status).label}</Badge>
            {webhooks?.url && <span className="font-mono text-muted">{webhooks.url}</span>}
            <Button
              size="sm"
              variant="ghost"
              disabled={busy || webhooks?.status === 'starting' || (!!off('webhooks') && webhooks?.status !== 'running')}
              title={off('webhooks') && t('{label}: desligado pela {source}', { label: off('webhooks')!.label, source: off('webhooks')!.source })}
              onClick={services.toggleWebhooks}
            >
              {webhooks?.status === 'running' ? t('Desligar') : t('Ligar')}
            </Button>
          </Row>
        </Section>

        <Section
          title={t('Rede e cookies')}
          description={t('Proxy, certificados e cookies de todas as requisições do app (Quick Request, cenários, fluxos e MCP). Ficam nesta estação, fora do projeto.')}
        >
          <NetworkSettings />
        </Section>

        <Section title={t('Interface')}>
          <LanguageRow />
          <Row label={t('Sidebar')}>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={expanded}
                onChange={(e) => {
                  setExpanded(e.target.checked)
                  setSidebarExpanded(e.target.checked)
                }}
              />
              {t('Expandida, com os rótulos dos módulos')}
            </label>
          </Row>
          <Row label={t('Primeiros passos')}>
            <Button size="sm" variant="ghost" onClick={showOnboarding}>
              {t('Mostrar o checklist')}
            </Button>
          </Row>
        </Section>

        <Section title={t('Atalhos dos módulos')} description={t('Os outros atalhos ficam na paleta de comandos (Ctrl+K).')}>
          <table className={table.root} aria-label={t('Atalhos dos módulos')}>
            <tbody>
              {panels.map((p) => (
                <tr key={p.id} className={table.row}>
                  <td className={table.td}>{p.label}</td>
                  <td className={`${table.td} font-mono text-muted`}>
                    {p.key === undefined ? t('sidebar e paleta') : formatShortcut(`Mod+${p.key}`)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>

        <Section title={t('Teste com usuários')}>
          <Row label={t('Modo de estudo')}>
            <Badge tone={study ? 'warning' : 'neutral'}>{study ? t('Gravando eventos') : t('Desligado')}</Badge>
            <span className="text-muted">
              {study
                ? t('Só ids, códigos e tempos, numa pasta local.')
                : t('Liga com --ux-study=<pasta> ou VVPOST_UX_STUDY; nada sai da estação.')}
            </span>
          </Row>
        </Section>
      </div>
    </div>
  )
}
