import { useEffect, useState, type ReactNode } from 'react'
import { BellRing, Bot, Copy, FolderGit2, Globe, KeyRound, Power, ShieldCheck, Terminal, Wrench } from 'lucide-react'
import type { AgentGrantsState, ConnectRepoResult, McpClientId, McpRelayState, McpRelayTunnel } from '@shared/ipc'
import { useServices } from '../../app/shell/useAppServices'
import { Badge, Button, cx, ErrorNotice, Field, SegmentedControl, table, usePromptDialog, useToast } from '../../design-system'
import { copyText } from '../../lib/clipboard'
import { navigate } from '../../lib/navigate'
import { MCP_TOOL_SUMMARIES } from '@shared/mcp-tools'
import { AiReviewBanner } from '../connectors/AiReview'
import { AgentCallLines } from '../../app/shell/AgentActivity'
import { clearAgentCalls, subscribeAgentCalls, type AgentCall } from '../../lib/mcp-activity'
import { t } from '../../i18n'

type Client = 'claude' | 'cursor' | 'copilot'

const CLIENTS: { id: Client; label: string }[] = [
  { id: 'claude', label: t('Claude Code') },
  { id: 'cursor', label: t('Cursor') },
  { id: 'copilot', label: t('GitHub Copilot (VS Code)') }
]

/** A configuração de cada cliente para o servidor HTTP ligado no app (docs/mcp.md). */
function clientConfig(client: Client, url: string, token: boolean): string {
  const auth = token ? { Authorization: t('Bearer <token de VVPOST_MCP_TOKEN>') } : undefined
  if (client === 'claude')
    return `claude mcp add --transport http vvpost ${url}/mcp${token ? ' --header "Authorization: Bearer <token>"' : ''}`
  if (client === 'cursor')
    return JSON.stringify({ mcpServers: { vvpost: { url: `${url}/mcp`, ...(auth && { headers: auth }) } } }, null, 2)
  return JSON.stringify({ servers: { vvpost: { type: 'http', url: `${url}/mcp`, ...(auth && { headers: auth }) } } }, null, 2)
}

const CLIENT_FILE: Record<Client, string> = {
  claude: t('No terminal, na pasta do projeto'),
  cursor: t('Em .cursor/mcp.json no projeto (ou ~/.cursor/mcp.json)'),
  copilot: t('Em .vscode/mcp.json no workspace (modo Agent)')
}

const REPO_CLIENTS: { id: McpClientId; label: string }[] = [
  { id: 'claude', label: t('Claude Code') },
  { id: 'cursor', label: t('Cursor') },
  { id: 'vscode', label: t('Copilot (VS Code)') },
  { id: 'codex', label: t('Codex') },
  { id: 'opencode', label: t('OpenCode') }
]

const STEP_TEXT: Record<'created' | 'updated' | 'unchanged' | 'manual', string> = {
  created: t('criado'),
  updated: t('atualizado'),
  unchanged: t('já estava'),
  manual: t('rode à mão')
}

/**
 * Um cartão da tela: o título com o estado em uma linha e o botão principal; o que explica fica em "Saiba mais",
 * recolhido (Victor, 18/12: a tela era um monte de texto, tudo desorganizado).
 */
function Card({ icon, title, badge, actions, children, more, label }: { icon: ReactNode; title: string; badge?: ReactNode; actions?: ReactNode; children?: ReactNode; more?: ReactNode; label?: string }) {
  return (
    <section aria-label={label ?? title} className="flex flex-col gap-2 rounded-[var(--radius-card)] border border-border bg-surface/40 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-accent" aria-hidden>
          {icon}
        </span>
        <h3 className="text-[13px] font-semibold">{title}</h3>
        {badge}
        <span className="flex-1" />
        {actions}
      </div>
      {children}
      {more && (
        <details className="group">
          <summary className="cursor-pointer text-muted select-none hover:text-fg">{t('Saiba mais')}</summary>
          <div className="mt-2 flex flex-col gap-2 text-muted">{more}</div>
        </details>
      )}
    </section>
  )
}

/** Um grupo de cartões com o título do assunto. */
function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h2 className="text-[11px] font-semibold tracking-wide text-muted uppercase">{title}</h2>
      {children}
    </div>
  )
}

/**
 * Liga um repositório de código num clique (o vvpost connect): o servidor do app em cada cliente e a
 * regra do VVPost no CLAUDE.md / AGENTS.md, para o agente atualizar a documentação junto com o código.
 */
function ConnectRepo({ copy }: { copy: (text: string, what: string) => void }) {
  const [clients, setClients] = useState<McpClientId[]>(['claude'])
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<ConnectRepoResult | null>(null)
  const toggle = (id: McpClientId, on: boolean) => setClients((list) => (on ? [...list, id] : list.filter((c) => c !== id)))
  const connect = () => {
    setBusy(true)
    void window.vvpost
      .connectCodeRepo(clients)
      .then((r) => r && setResult(r))
      .finally(() => setBusy(false))
  }
  return (
    <Card
      icon={<FolderGit2 size={15} />}
      title={t('Ligar um repositório de código')}
      actions={
        <Button size="sm" icon={<FolderGit2 size={14} aria-hidden />} disabled={busy || !clients.length} onClick={connect}>
          {t('Escolher repositório e ligar')}
        </Button>
      }
      more={
        <p>
          {t('Registra este servidor nos clientes escolhidos e grava a regra do VVPost no CLAUDE.md (Claude Code) ou AGENTS.md (os outros) do repositório: ao mudar o código, o agente atualiza junto o catálogo, as páginas e o PDF. Rodar de novo não duplica nada. Pelo terminal: vvpost connect <repositório>.')}
        </p>
      }
    >
      <div className="flex flex-wrap items-center gap-3">
        {REPO_CLIENTS.map((c) => (
          <label key={c.id} className="flex items-center gap-1.5">
            <input type="checkbox" checked={clients.includes(c.id)} disabled={busy} onChange={(e) => toggle(c.id, e.target.checked)} />
            {c.label}
          </label>
        ))}
      </div>
      {result && !result.ok && <ErrorNotice compact title={t('Não deu para ligar o repositório')} code="CONNECT_ERROR" message={result.message} />}
      {result?.ok && (
        <ul aria-label={t('Repositório ligado')} className="flex flex-col gap-1">
          <li className="text-success">{t('{repo} ligado ao VVPost. Reinicie a sessão do agente para ele ver o servidor e a regra.', { repo: result.repo })}</li>
          {result.steps.map((step) => (
            <li key={`${step.client}:${step.target}`} className="flex items-center gap-2">
              <Badge tone={step.action === 'manual' ? 'warning' : step.action === 'unchanged' ? 'neutral' : 'success'}>{STEP_TEXT[step.action]}</Badge>
              <span>{step.client === 'rule' ? t('Regra') : REPO_CLIENTS.find((c) => c.id === step.client)?.label}</span>
              <span className="truncate font-mono text-muted">{step.command ?? step.target}</span>
              {step.command && (
                <Button size="sm" variant="ghost" icon={<Copy size={13} aria-hidden />} onClick={() => copy(step.command!, t('Comando copiado'))}>
                  {t('Copiar')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

const TUNNEL_TEXT: Record<'devtunnel' | 'cloudflare', string> = {
  devtunnel: t('Dev Tunnels'),
  cloudflare: t('Cloudflare quick tunnel')
}

/** A escolha do túnel: o que cada um pede para funcionar, numa linha. */
const TUNNEL_CHOICES: { value: McpRelayTunnel; label: string; needs: string }[] = [
  { value: 'auto', label: t('Automático'), needs: t('O Dev Tunnels quando o devtunnel está instalado e com login; senão o Cloudflare.') },
  { value: 'devtunnel', label: t('Dev Tunnels'), needs: t('Precisa do devtunnel instalado e com login (devtunnel user login). O endereço fica o mesmo a cada abertura.') },
  { value: 'cloudflare', label: t('Cloudflare'), needs: t('Precisa do Docker ou do Rancher Desktop, sem conta. O endereço muda quando o túnel é recriado.') }
]

/** O último endereço do conector que a pessoa já viu, guardado só como um resumo (o endereço leva o token). */
const URL_SEEN_KEY = 'vvpost.mcp.relayUrlSeen'
function urlMark(url: string): string {
  let h = 2166136261
  for (let i = 0; i < url.length; i++) h = Math.imul(h ^ url.charCodeAt(i), 16777619)
  return (h >>> 0).toString(36)
}

/**
 * O modo relay: o servidor MCP do VVPost publicado por um túnel, para um chat na nuvem (ChatGPT, Claude ou outro
 * cliente MCP). O endereço leva o token; o chat só usa as ferramentas depois que a pessoa aprova o código dele aqui.
 */
interface RelayKeyActions {
  onRevoke: (id: string) => Promise<string | null>
  onRotate: () => Promise<string | null>
  onAutoStart: (on: boolean) => Promise<string | null>
  onTunnel: (kind: McpRelayTunnel) => Promise<string | null>
  onBell: (webhook: string | null) => Promise<string | null>
  onBellTest: () => Promise<string | null>
  onBellGitHub: (repo: string) => Promise<string | null>
}

/** O manifesto do app do Slack da campainha: só o webhook de entrada (incoming-webhook), nada de ler o canal. */
const SLACK_MANIFEST = JSON.stringify(
  { display_information: { name: 'VVPost' }, oauth_config: { scopes: { bot: ['incoming-webhook'] } }, settings: { org_deploy_enabled: false, socket_mode_enabled: false } },
  null,
  2
)
const SLACK_WEBHOOK = /^https:\/\/hooks\.slack\.com\/services\/\S+$/
const GITHUB_REPO = /^(https:\/\/github\.com\/)?[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9._-]+\/?$/

const INPUT = 'min-w-[220px] flex-1 rounded border border-border bg-surface px-2 py-1 font-mono text-[12px] text-fg outline-none focus:border-accent'

/**
 * A campainha: o webhook do Slack (ou um PR do GitHub) que acorda o agente parado quando chega um pedido. A tela mostra
 * só o fim do webhook; Testar manda um pedido de teste e marca Eventos ok quando o agente responde o código.
 */
function BellCard({ relay, working, run, copy, keys }: { relay: McpRelayState | null; working: boolean; run: (call: () => Promise<string | null>) => void; copy: (text: string, what: string) => void; keys: RelayKeyActions }) {
  const [webhook, setWebhook] = useState('')
  const [repo, setRepo] = useState('')
  const bell = relay?.bell
  const github = bell?.channel === 'github' ? bell.github : undefined
  const valid = SLACK_WEBHOOK.test(webhook.trim())
  const save = () => {
    const url = webhook.trim()
    setWebhook('')
    run(() => keys.onBell(url))
  }
  const test = bell?.test
  const setupForm = (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={webhook}
          onChange={(e) => setWebhook(e.target.value)}
          placeholder="https://hooks.slack.com/services/…"
          aria-label={t('Webhook do Slack')}
          className={INPUT}
        />
        <Button size="sm" variant="primary" disabled={working || !valid} onClick={save}>
          {bell?.on ? t('Trocar webhook') : t('Colar webhook do Slack')}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          autoComplete="off"
          spellCheck={false}
          value={repo}
          onChange={(e) => setRepo(e.target.value)}
          placeholder={t('dono/repositório-privado')}
          aria-label={t('Repositório do GitHub')}
          className={INPUT}
        />
        <Button
          size="sm"
          variant="secondary"
          disabled={working || !GITHUB_REPO.test(repo.trim())}
          onClick={() => {
            const r = repo.trim()
            setRepo('')
            run(() => keys.onBellGitHub(r))
          }}
        >
          {github ? t('Trocar o repositório') : t('Usar o GitHub')}
        </Button>
      </div>
    </div>
  )
  return (
    <Card
      icon={<BellRing size={15} />}
      title={t('Campainha')}
      badge={
        <Badge tone={bell?.on ? (bell.error ? 'danger' : bell.eventsOk ? 'success' : 'warning') : 'neutral'}>
          {bell?.on ? (bell.error ? t('Erro') : bell.eventsOk ? t('Eventos ok') : t('Ligada, sem teste respondido')) : t('Nenhuma')}
        </Badge>
      }
      actions={
        bell?.on && (
          <>
            <Button size="sm" variant="secondary" disabled={working} onClick={() => run(keys.onBellTest)}>
              {t('Testar')}
            </Button>
            <Button size="sm" variant="ghost" disabled={working} onClick={() => run(() => keys.onBell(null))}>
              {t('Tirar a campainha')}
            </Button>
          </>
        )
      }
      more={
        <>
          <p>
            {t('Com o agente parado, o VVPost posta "VVPost: pedido 42" num canal do Slack, e o gatilho do agente nesse canal o acorda para buscar o pedido pelo MCP. A mensagem leva só o número. Sem campainha, o pedido espera na fila até o agente chamar o VVPost.')}
          </p>
          <p>
            {t('Para criar o webhook: no Slack, crie um app "VVPost" a partir do manifesto abaixo, instale num canal privado só seu e do agente (como #vvpost-relay) e cole o endereço do webhook de entrada aqui. No agente, crie um gatilho para mensagem nova nesse canal com autor o app VVPost.')}{' '}
            <a href="https://api.slack.com/apps?new_app=1" target="_blank" rel="noreferrer" className="text-accent hover:underline">
              {t('Criar o app no Slack')}
            </a>{' '}
            <Button size="sm" variant="ghost" icon={<Copy size={13} aria-hidden />} onClick={() => copy(SLACK_MANIFEST, t('Manifesto copiado'))}>
              {t('Copiar o manifesto')}
            </Button>
          </p>
          <p>
            {t('Sem Slack: com a conta do GitHub entrada no VVPost, a campainha abre um PR rascunho "VVPost relay (não juntar)" num repositório privado seu e cada toque é um comentário nele. No agente, crie um gatilho para comentário novo nesse PR.')}
          </p>
        </>
      }
    >
      {bell?.on ? (
        <>
          <div className="flex flex-col">
            {github ? (
              <Field label={t('PR do GitHub')}>
                <a href={`https://github.com/${github.repo}/pull/${github.pr}`} target="_blank" rel="noreferrer" className="font-mono text-accent hover:underline">
                  {github.repo}#{github.pr}
                </a>{' '}
                {t('(comenta com a sua conta do GitHub no VVPost)')}
              </Field>
            ) : (
              <Field label={t('Webhook')}>
                <span className="font-mono">{bell.masked}</span> {bell.saved ? t('(guardado pelo cofre do sistema)') : t('(sem cofre do sistema: vale até fechar o VVPost)')}
              </Field>
            )}
            {bell.lastRingAt && <Field label={t('Último toque')}>{new Date(bell.lastRingAt).toLocaleString()}</Field>}
            <Field label={t('Eventos')}>
              {test?.state === 'esperando'
                ? t('teste {code} enviado: esperando o agente responder', { code: test.code })
                : test?.state === 'sem_resposta'
                  ? github
                    ? t('o agente não respondeu ao teste {code} em 10 min: confira o gatilho dele no PR', { code: test.code })
                    : t('o agente não respondeu ao teste {code} em 10 min: confira o gatilho dele no Slack', { code: test.code })
                  : bell.eventsOk
                    ? t('ok: o agente respondeu ao teste em {n} s ({when})', { n: bell.eventsOk.roundTripS, when: new Date(bell.eventsOk.at).toLocaleString() })
                    : t('sem teste respondido: toque em Testar')}
            </Field>
          </div>
          {bell.error && <p className="text-danger">{bell.error}</p>}
          <details>
            <summary className="cursor-pointer text-muted select-none hover:text-fg">{t('Trocar o canal')}</summary>
            <div className="mt-2">{setupForm}</div>
          </details>
        </>
      ) : (
        <>
          <p className="text-muted">{t('Acorda o agente parado quando chega um pedido: pelo Slack ou por um PR do GitHub.')}</p>
          {setupForm}
        </>
      )}
    </Card>
  )
}

/** O túnel, os agentes com chave e a campainha: o que um chat na nuvem precisa para usar este VVPost. */
function RelaySection({ relay, busy, onToggle, onDecide, copy, keys }: { relay: McpRelayState | null; busy: boolean; onToggle: () => void; onDecide: (code: string, approve: boolean) => Promise<string | null>; copy: (text: string, what: string) => void; keys: RelayKeyActions }) {
  const [deciding, setDeciding] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [working, setWorking] = useState(false)
  const dialog = usePromptDialog()
  const run = (call: () => Promise<string | null>) => {
    setWorking(true)
    setProblem(null)
    void call()
      .then(setProblem)
      .finally(() => setWorking(false))
  }
  const rotate = async () => {
    const ok = await dialog.confirm({
      title: t('Trocar o endereço do conector?'),
      message: t('O endereço atual deixa de valer e as chaves de agente são revogadas: cada chat precisa do endereço novo e de uma aprovação nova.'),
      confirmLabel: t('Trocar endereço'),
      danger: true
    })
    if (ok) run(keys.onRotate)
  }
  const on = relay?.status === 'running' || relay?.status === 'ready'
  const decide = (code: string, approve: boolean) => {
    setDeciding(true)
    setProblem(null)
    void onDecide(code, approve)
      .then(setProblem)
      .finally(() => setDeciding(false))
  }
  const unlockedMin = relay ? Math.ceil(relay.unlockedForS / 60) : 0
  const choice = relay?.tunnelChoice ?? 'auto'
  // O endereço mudou desde o último que a pessoa viu (outro túnel, o Cloudflare recriado, Trocar endereço): avisa até
  // ela confirmar que atualizou o conector no agente.
  const [seen, setSeen] = useState(() => localStorage.getItem(URL_SEEN_KEY))
  const mark = relay?.url ? urlMark(relay.url) : null
  useEffect(() => {
    if (mark && !seen) {
      localStorage.setItem(URL_SEEN_KEY, mark)
      setSeen(mark)
    }
  }, [mark, seen])
  const changed = !!mark && !!seen && mark !== seen
  const ack = () => {
    if (!mark) return
    localStorage.setItem(URL_SEEN_KEY, mark)
    setSeen(mark)
  }
  const agents = relay?.agents ?? []
  return (
    <>
      <Card
        icon={<Globe size={15} />}
        title={t('Túnel do MCP (modo relay)')}
        badge={
          <Badge tone={relay?.status === 'ready' ? 'success' : relay?.status === 'error' ? 'danger' : relay?.status === 'running' ? 'warning' : 'neutral'}>
            {relay?.status === 'ready' ? t('Ativo') : relay?.status === 'running' ? t('Ativando…') : relay?.status === 'error' ? t('Erro') : t('Desligado')}
          </Badge>
        }
        actions={
          <Button size="sm" variant={on ? 'secondary' : 'primary'} icon={<Globe size={14} aria-hidden />} disabled={busy} onClick={onToggle}>
            {on ? t('Desligar túnel') : t('Ativar túnel')}
          </Button>
        }
        more={
          <>
            <p>
              {t('Publica este servidor MCP por um túnel para um chat na nuvem, como o ChatGPT ou o Claude, usar o VVPost e a esteira do VVBuilder. O endereço leva um token; o chat só usa as ferramentas depois que você aprova aqui o código que ele mostra, e o acesso acaba depois de 30 minutos sem uso.')}
            </p>
            <div className="flex flex-wrap items-center gap-3 text-fg">
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={relay?.autoStart === true} disabled={working} onChange={(e) => run(() => keys.onAutoStart(e.target.checked))} />
                {t('Ligar o túnel ao abrir o VVPost')}
              </label>
              <span className="flex-1" />
              <Button size="sm" variant="secondary" disabled={working} onClick={() => void rotate()}>
                {t('Trocar endereço')}
              </Button>
            </div>
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted">{t('Túnel')}</span>
          <SegmentedControl
            label={t('Túnel do relay')}
            value={choice}
            disabled={working || relay?.status === 'running'}
            onChange={(kind) => run(() => keys.onTunnel(kind))}
            options={TUNNEL_CHOICES.map((c) => ({ value: c.value, label: c.label, title: c.needs }))}
          />
          <span className="min-w-0 flex-1 text-muted">{TUNNEL_CHOICES.find((c) => c.value === choice)!.needs}</span>
        </div>
        {relay?.status === 'running' && relay.step && <p className="text-muted">{t('Passo: {step}', { step: relay.step })}</p>}
        {relay?.status === 'error' && relay.error && <ErrorNotice compact title={t('O túnel do MCP não abriu')} code="RELAY_ERROR" message={relay.error} />}
        {relay?.url && (
          <div className="flex flex-col">
            <Field label={t('Endereço do conector')}>
              <span className="flex items-center gap-2 font-mono break-all">
                {relay.url}
                <Button size="sm" variant="ghost" icon={<Copy size={13} aria-hidden />} onClick={() => copy(relay.url!, t('Endereço copiado'))}>
                  {t('Copiar')}
                </Button>
              </span>
            </Field>
            {relay.tunnel && (
              <Field label={t('Túnel')}>
                {TUNNEL_TEXT[relay.tunnel]} {relay.persistent ? t('(o mesmo endereço nas próximas aberturas)') : t('(o endereço muda quando o túnel é recriado)')}
              </Field>
            )}
            <Field label={t('Acesso do chat')}>{unlockedMin > 0 ? t('liberado por mais {n} min sem uso', { n: unlockedMin }) : t('travado (o chat chama unlock e você aprova o código)')}</Field>
          </div>
        )}
        {changed && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-[var(--radius-control)] border border-warning/50 bg-warning/10 p-3">
            <span>{t('O endereço do conector mudou: cole o novo no conector do chat do seu agente, ou ele não chega mais a este VVPost.')}</span>
            <span className="flex-1" />
            <Button size="sm" variant="secondary" icon={<Copy size={13} aria-hidden />} onClick={() => copy(relay!.url!, t('Endereço copiado'))}>
              {t('Copiar')}
            </Button>
            <Button size="sm" variant="primary" onClick={ack}>
              {t('Já atualizei')}
            </Button>
          </div>
        )}
        {relay?.pairing && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-[var(--radius-control)] border border-warning/50 bg-warning/10 p-3">
            <span>
              {t('Um chat pediu acesso com o código {code}. Aprove só se a conversa do chat mostrar o mesmo código (expira em {minutes} min).', { code: relay.pairing.code, minutes: Math.max(1, Math.ceil(relay.pairing.expiresInS / 60)) })}
            </span>
            <span className="flex-1" />
            <Button size="sm" variant="primary" disabled={deciding} onClick={() => decide(relay.pairing!.code, true)}>
              {t('Aprovar {code}', { code: relay.pairing.code })}
            </Button>
            <Button size="sm" variant="secondary" disabled={deciding} onClick={() => decide(relay.pairing!.code, false)}>
              {t('Recusar')}
            </Button>
          </div>
        )}
        {problem && <ErrorNotice compact title={t('Não deu para responder ao pedido')} code="RELAY_PAIRING" message={problem} />}
      </Card>
      <Card
        icon={<KeyRound size={15} />}
        title={t('Agentes pareados')}
        badge={<Badge tone={agents.length ? 'success' : 'neutral'}>{agents.length ? t('{n} com chave', { n: agents.length }) : t('Nenhum')}</Badge>}
        more={
          <p>
            {t('Cada aprovação entrega ao agente uma chave: com ela, ele volta sem pedir o código de novo (como o dots acordado pela campainha). A chave expira com 30 dias sem uso; Revogar tira o acesso na hora.')}
          </p>
        }
      >
        {relay?.keyBlockedS ? <p className="text-warning">{t('Chaves erradas demais: o acesso por chave está bloqueado por mais {n} min.', { n: Math.ceil(relay.keyBlockedS / 60) })}</p> : null}
        {agents.length ? (
          <ul className="flex flex-col gap-1">
            {agents.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3">
                <span className="font-mono">{a.name}</span>
                <span className="text-muted">{t('último uso {when}', { when: new Date(a.lastUsedAt).toLocaleString() })}</span>
                <span className="flex-1" />
                <Button size="sm" variant="ghost" disabled={working} onClick={() => run(() => keys.onRevoke(a.id))}>
                  {t('Revogar')}
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted">{t('Nenhum agente com chave: o primeiro chat que você aprovar aparece aqui.')}</p>
        )}
      </Card>
      <BellCard relay={relay} working={working} run={run} copy={copy} keys={keys} />
      {dialog.element}
    </>
  )
}

/**
 * O que o agente fez pelo MCP nesta sessão do app, a mais recente em cima: pelo servidor do app ou
 * pelo vvpost-mcp que o cliente iniciou por stdio no mesmo workspace.
 */
function AgentCalls() {
  const [calls, setCalls] = useState<readonly AgentCall[]>([])
  useEffect(() => subscribeAgentCalls(setCalls), [])
  return (
    <Card
      icon={<Bot size={15} />}
      title={t('Atividade do agente')}
      badge={<Badge tone={calls.length ? 'success' : 'neutral'}>{calls.length ? t('{n} chamada(s)', { n: calls.length }) : t('Nenhuma')}</Badge>}
      actions={
        calls.length > 0 && (
          <Button size="sm" variant="ghost" onClick={clearAgentCalls}>
            {t('Limpar')}
          </Button>
        )
      }
    >
      {calls.length ? (
        <ul className="flex max-h-72 flex-col gap-1 overflow-auto rounded-[var(--radius-control)] border border-border bg-surface p-3 font-mono text-[11px]">
          {[...calls].reverse().map((c) => (
            <AgentCallLines key={c.call} call={c} />
          ))}
        </ul>
      ) : (
        <p className="text-muted">
          {t('Nenhuma chamada nesta sessão. Quando um agente usa o MCP neste workspace (pelo servidor do app ou pelo vvpost-mcp que o cliente inicia), cada ferramenta chamada e a resposta aparecem aqui e numa caixa no canto da janela.')}
        </p>
      )}
    </Card>
  )
}

/**
 * O que a pessoa liberou ao agente no diálogo de install_plugins (só desta vez, nesta conversa ou sempre), com o
 * "voltar a perguntar". Só a pessoa liberta, pelo diálogo; nenhuma ferramenta muda isto.
 */
function AgentGrants() {
  const [state, setState] = useState<AgentGrantsState | null>(null)
  useEffect(() => {
    void window.vvpost.getAgentGrants().then(setState, () => setState(null))
  }, [])
  const freed = !!state && (state.installPlugins === 'always' || state.conversations > 0)
  return (
    <Card
      icon={<ShieldCheck size={15} />}
      title={t('Liberações do agente')}
      badge={
        <Badge tone={state?.installPlugins === 'always' ? 'warning' : 'neutral'}>
          {state?.installPlugins === 'always'
            ? t('Liberado sempre')
            : state?.conversations
              ? t('Liberado em {n} conversa(s)', { n: state.conversations })
              : t('Pergunta a cada pedido')}
        </Badge>
      }
      actions={
        freed && (
          <Button size="sm" variant="secondary" onClick={() => void window.vvpost.resetAgentGrants().then(setState)}>
            {t('Voltar a perguntar')}
          </Button>
        )
      }
      more={
        <p>
          {t('Quando o agente pede para instalar plugins, o VVPost mostra cada um com a assinatura e a rede que pede: instale só desta vez, libere nesta conversa (até fechar o VVPost) ou sempre, como no Claude Code.')}
        </p>
      }
    >
      <p className="text-muted">{t('Instalar plugins (install_plugins)')}</p>
    </Card>
  )
}

/**
 * MCP & IA, em cartões por assunto: nesta máquina (o servidor MCP, o agente da CLI e o repositório de código), pela
 * internet (o túnel do relay, os agentes com chave e a campainha) e o controle (o que o agente fez, o que ele pode e
 * as alterações que esperam revisão). Cada cartão tem o estado em uma linha e o botão principal; o resto, em Saiba mais.
 */
export default function McpModule() {
  const services = useServices()
  const notify = useToast()
  const [client, setClient] = useState<Client>('claude')
  const mcp = services.mcp
  const running = mcp?.status === 'running' && !!mcp.url
  const url = mcp?.url ?? 'http://127.0.0.1:4470'
  const config = clientConfig(client, url, !!mcp?.token)
  const copy = (text: string, what: string) =>
    void copyText(text, what).then((m) => notify(m, 'success'), () => notify(t('Não deu para copiar.'), 'danger'))

  return (
    <div className="h-full overflow-auto">
      <div className="mx-auto flex max-w-4xl flex-col gap-5 px-6 py-5 text-xs">
        <Group title={t('Nesta máquina')}>
          <Card
            icon={<Power size={15} />}
            title={t('Servidor MCP')}
            label={t('Servidor MCP')}
            badge={
              <>
                <Badge tone={running ? 'success' : mcp?.status === 'error' ? 'danger' : 'neutral'}>
                  {running ? t('Ligado') : mcp?.status === 'starting' ? t('Ligando…') : mcp?.status === 'error' ? t('Erro') : t('Desligado')}
                </Badge>
                {!!mcp?.external && (
                  <Badge tone="success" title={t('vvpost-mcp iniciado pelo cliente de IA por stdio neste workspace')}>
                    {t('Ativo via CLI{x}', { x: mcp.external > 1 ? ` (${mcp.external})` : '' })}
                  </Badge>
                )}
              </>
            }
            actions={
              <Button
                size="sm"
                variant={running ? 'secondary' : 'primary'}
                icon={<Power size={14} aria-hidden />}
                disabled={services.busy !== null || mcp?.status === 'starting'}
                onClick={services.toggleMcp}
              >
                {running ? t('Desligar') : t('Ligar o servidor')}
              </Button>
            }
            more={
              <>
                <p>
                  {t('Claude Code, Cursor e Copilot usam o workspace aberto pelo servidor HTTP em loopback (Streamable HTTP em /mcp e SSE em /sse). Credenciais passam pelo Secret Sanitizer: a IA vê os nomes dos segredos, nunca os valores.')}
                </p>
                <div className="flex flex-col text-fg">
                  <Field label="Workspace">{mcp?.workspace ?? services.workspace?.dir ?? t('nenhum aberto')}</Field>
                  <Field label="Token">{mcp?.token ? t('exigido (VVPOST_MCP_TOKEN)') : t('não exigido (só loopback)')}</Field>
                </div>
              </>
            }
          >
            <Field label={t('Endereço')}>
              <span className="flex items-center gap-2 font-mono">
                {url}/mcp
                <Button size="sm" variant="ghost" icon={<Copy size={13} aria-hidden />} onClick={() => copy(`${url}/mcp`, t('URL copiada'))}>
                  {t('Copiar URL')}
                </Button>
              </span>
            </Field>
            {!!mcp?.external && (
              <p className="text-muted">
                {t('O cliente de IA iniciou o vvpost-mcp por stdio neste workspace: o agente já usa o MCP sem o servidor do app. Ligue o servidor só para clientes configurados pela URL abaixo.')}
              </p>
            )}
            {mcp?.status === 'error' && mcp.message && (
              <ErrorNotice compact title={t('O servidor MCP não ligou')} code="MCP_ERROR" message={mcp.message} location={url} />
            )}
          </Card>

          <Card
            icon={<Terminal size={15} />}
            title={t('Conectar um cliente')}
            more={
              <p>
                {t('Sem o app aberto, o cliente pode iniciar o servidor por stdio (vvpost-mcp --workspace …, do pacote npm vvpost), com os modos --read-only, --allow-env, --allow-methods e --rate (docs/mcp.md).')}
              </p>
            }
          >
            <div className="flex flex-wrap items-center gap-2">
              <div role="tablist" aria-label={t('Cliente MCP')} className="flex gap-1">
                {CLIENTS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    role="tab"
                    aria-selected={client === c.id}
                    onClick={() => setClient(c.id)}
                    className={cx(
                      'rounded-[var(--radius-control)] px-2.5 py-1',
                      client === c.id ? 'bg-accent/15 text-accent' : 'text-muted hover:bg-border/50 hover:text-fg'
                    )}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
              <span className="text-muted">{CLIENT_FILE[client]}:</span>
            </div>
            <div className="relative">
              <pre aria-label={t('Configuração do {label}', { label: CLIENTS.find((c) => c.id === client)!.label })} className="overflow-auto rounded-[var(--radius-control)] border border-border bg-surface p-3 font-mono text-[11px]">
                {config}
              </pre>
              <Button size="sm" className="absolute top-2 right-2" icon={<Copy size={13} aria-hidden />} onClick={() => copy(config, t('Configuração copiada'))}>
                {t('Copiar')}
              </Button>
            </div>
            {!running && !mcp?.external && <p className="text-warning">{t('Ligue o servidor para o cliente conseguir se conectar.')}</p>}
          </Card>

          <ConnectRepo copy={copy} />
        </Group>

        <Group title={t('Pela internet (relay)')}>
          <RelaySection
            relay={services.relay}
            busy={services.busy !== null}
            onToggle={services.toggleRelay}
            onDecide={services.decideRelay}
            copy={copy}
            keys={{ onRevoke: services.revokeRelayAgent, onRotate: services.rotateRelay, onAutoStart: services.setRelayAutoStart, onTunnel: services.setRelayTunnel, onBell: services.setRelayBell, onBellTest: services.testRelayBell, onBellGitHub: services.setRelayBellGitHub }}
          />
        </Group>

        <Group title={t('Controle')}>
          <AgentCalls />
          <AgentGrants />
          <section aria-label={t('Alterações da IA para revisar')} className="flex flex-col gap-1 rounded-[var(--radius-card)] border border-border bg-surface/40 py-3">
            <h3 className="px-3 text-[13px] font-semibold">{t('Alterações da IA para revisar')}</h3>
            <AiReviewBanner
              emptyText={t('Nenhuma alteração da IA esperando revisão. Quando a IA muda a auth, o destino ou as credenciais de um conector, ou o código de um fluxo, ela só monta as requisições até você aprovar aqui ou no Catálogo.')}
              onOpenConnector={(id) => navigate({ module: 'catalog', connectorId: id })}
              onApproved={() => undefined}
            />
          </section>
          <Card
            icon={<Wrench size={15} />}
            title={t('Ferramentas')}
            label={t('Ferramentas e limites')}
            badge={<Badge tone="neutral">{t('{n} ferramentas', { n: MCP_TOOL_SUMMARIES.length })}</Badge>}
            more={
              <table className={table.root} aria-label={t('Ferramentas do servidor MCP')}>
                <tbody>
                  {MCP_TOOL_SUMMARIES.map(([name, what]) => (
                    <tr key={name} className={table.row}>
                      <td className={`${table.td} w-48 font-mono text-fg`}>{name}</td>
                      <td className={`${table.td} text-muted`}>{what}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            }
          >
            <p className="text-muted">
              {t('Limites que valem sempre: 60 requisições por minuto e 4 ao mesmo tempo (quem passa espera a vez), timeout de até 60 s e 200 requisições por chamada, tentativas de polling incluídas (passar delas devolve POLICY_DENIED).')}
            </p>
          </Card>
        </Group>
      </div>
    </div>
  )
}
