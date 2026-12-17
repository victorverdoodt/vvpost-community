import { useEffect, useState, type ReactNode } from 'react'
import { GitBranch } from 'lucide-react'
import type { McpServerState, MockServerState, SearchIndexState, SecretEngineState, WebhookServerState } from '@shared/ipc'
import { SegmentedControl } from '../../design-system'
import type { AppServices } from './useAppServices'
import { t } from '../../i18n'

/**
 * Memória acima disso aparece como estado degradado. A meta em repouso é 150 MB, mas com módulos
 * abertos o uso normal passa de 200 e chega a 700 MB (capturas da documentação): o amarelo fica
 * para o que indica problema de fato (vazamento), senão a barra ensina a ignorar o alerta.
 */
const MEMORY_WARN_MB = 1024

/**
 * Barra de status do AppShell (spec, seções 7.1 e 7.3): métricas reais do app, o workspace e os
 * toggles do mock de Secret Managers e dos servidores MCP e de webhooks. Estados degradados ganham cor e dica.
 */
export function StatusBar({ services, children, plugins }: { services: AppServices; children?: ReactNode; plugins?: ReactNode }) {
  const { usage, engine, mcp, webhooks, workspace, busy } = services
  const [copied, setCopied] = useState(false)
  // Teste com usuários: o participante sempre vê que a sessão está sendo gravada.
  const [study, setStudy] = useState(false)
  useEffect(() => void window.vvpost.getUxStudyStatus().then(setStudy), [])

  const copyMcpUrl = () => {
    if (!mcp?.url) return
    void navigator.clipboard.writeText(`${mcp.url}/mcp`).then(() => setCopied(true))
  }
  const toggleMcp = () => {
    setCopied(false)
    services.toggleMcp()
  }

  const memoryHigh = usage !== null && usage.totalMemoryMB > MEMORY_WARN_MB
  const engineReady = usage?.engine === 'ready'

  return (
    <footer className="flex h-6 shrink-0 items-center gap-4 overflow-hidden whitespace-nowrap border-t border-border bg-panel px-3 text-[11px] text-muted">
      <Metric tone={engineReady ? 'ok' : 'warn'} title={t('Motor de requisições (dispatcher HTTP e histórico)')}>
        {t('Motor:')} {engineReady ? t('Ready') : t('Starting')}
      </Metric>
      <span className="flex min-w-0 items-center gap-1.5" title={workspace?.dir ?? t('Nenhuma pasta de workspace aberta')}>
        <GitBranch size={12} aria-hidden />
        <span className="truncate">
          {t('Git:')} {workspace ? (workspace.branch ?? t('fora de um repositório')) : t('sem workspace')}
        </span>
      </span>
      {workspace && <SearchIndex state={services.search} onRebuild={services.rebuildSearch} />}
      {children}
      <div className="ml-auto flex items-center gap-1">
        {study && (
          <span
            className="flex items-center gap-1.5 px-2 text-info"
            title={t('Estudo de UX: o app grava localmente quais módulos e ações foram usados, sem URLs, headers, corpos ou segredos')}
          >
            <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-info" />
            {t('Estudo de UX gravando')}
          </span>
        )}
        {mcp?.status === 'running' && (
          <button
            type="button"
            onClick={copyMcpUrl}
            title={t('Copiar a URL do Streamable HTTP para configurar o cliente de IA')}
            className="rounded px-2 py-0.5 hover:bg-border/60"
          >
            {copied ? t('Copiado') : t('Copiar URL')}
          </button>
        )}
        {plugins}
        <Toggle
          label={t('Mock: {x1}', { x1: mockLabel(services.mock) })}
          title={mockTitle(services.mock)}
          status={services.mock?.status}
          disabled={busy !== null || services.mock?.status === 'starting'}
          onClick={services.toggleMock}
        />
        <Toggle
          label={t('Webhooks: {x1}', { x1: webhooksLabel(webhooks) })}
          title={webhooksTitle(webhooks)}
          status={webhooks?.status}
          disabled={busy !== null || webhooks?.status === 'starting'}
          onClick={services.toggleWebhooks}
        />
        <Toggle
          label={mcp?.relay ? t('MCP (Relay)') : t('MCP: {x1}', { x1: mcpLabel(mcp) })}
          title={mcp?.relay ? `${t('O túnel do MCP (modo relay) está ativo: um chat na nuvem usa este VVPost depois que você aprova o código dele. Desligue na tela MCP & IA.')} ${mcpTitle(mcp)}` : mcpTitle(mcp)}
          status={mcp?.status}
          active={!!mcp?.external || !!mcp?.relay}
          disabled={busy !== null || mcp?.status === 'starting'}
          onClick={toggleMcp}
        />
        {engine?.proxyAvailable && (
          <SegmentedControl
            label={t('Modo do Secret Engine')}
            size="bar"
            value={engine.mode ?? 'localMock'}
            onChange={services.setEngineMode}
            disabled={busy !== null || engine.status === 'starting'}
            options={[
              {
                value: 'localMock',
                label: t('Mock'),
                title: t('Local Mock: segredos do cofre local do workspace')
              },
              {
                value: 'enterpriseProxy',
                label: 'Proxy',
                title:
                  t('Cloud Proxy: segredos do cofre da organização pelo SSO corporativo, só em memória (VVPost Enterprise)')
              }
            ]}
          />
        )}
        <Toggle
          label={t('Secrets: {x1}', { x1: engineLabel(engine) })}
          title={engineTitle(engine)}
          status={engine?.status}
          disabled={busy !== null || engine?.status === 'starting'}
          onClick={services.toggleEngine}
        />
        {/* A memória fica junto dos serviços, à direita: é leitura de fundo, não o primeiro item. */}
        <Metric
          className="px-2"
          tone={usage === null ? 'idle' : memoryHigh ? 'warn' : 'ok'}
          title={
            usage
              ? t('Memória somada dos processos ({metric}): {x2}{x3}', { metric: usage.metric, x2: Object.entries(usage.byProcessType)
                  .map(([type, mb]) => `${type} ${Math.round(mb)} MB`)
                  .join(', '), x3: memoryHigh ? `. Acima de ${MEMORY_WARN_MB} MB.` : '' })
              : undefined
          }
        >
          {t('Memória:')} {usage ? `${Math.round(usage.totalMemoryMB)} MB` /* i18n-ignore */ : '…'}
        </Metric>
      </div>
    </footer>
  )
}

const dots = { ok: 'bg-success', warn: 'bg-warning', error: 'bg-danger', idle: 'bg-faint' }

function Dot({ tone }: { tone: keyof typeof dots }) {
  return <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${dots[tone]}`} />
}

function Metric(props: { tone: keyof typeof dots; title?: string; className?: string; children: React.ReactNode }) {
  return (
    <span title={props.title} className={`flex items-center gap-1.5 ${props.className ?? ''} ${props.tone === 'warn' ? 'text-warning' : ''}`}>
      <Dot tone={props.tone} />
      {props.children}
    </span>
  )
}

function Toggle(props: {
  label: string
  title: string
  status: 'off' | 'starting' | 'running' | 'error' | undefined
  /** Ativo por fora do toggle (o MCP por stdio do cliente de IA): o ponto acende, o clique ainda liga o servidor do app. */
  active?: boolean
  disabled: boolean
  onClick: () => void
}) {
  const running = props.status === 'running'
  const lit = running || (!!props.active && props.status !== 'starting')
  return (
    <button
      type="button"
      onClick={props.onClick}
      disabled={props.disabled}
      title={props.title}
      aria-pressed={running}
      className={`flex items-center gap-1.5 rounded px-2 py-0.5 hover:bg-border/60 disabled:opacity-60 ${
        props.status === 'error' && !lit ? 'text-danger' : lit ? 'text-fg' : ''
      }`}
    >
      <Dot tone={lit ? 'ok' : props.status === 'error' ? 'error' : props.status === 'starting' ? 'warn' : 'idle'} />
      {props.label}
    </button>
  )
}

function engineLabel(s: SecretEngineState | null): string {
  switch (s?.status) {
    case 'running':
      return `${s.mode === 'enterpriseProxy' ? 'Cloud Proxy' : 'Local Mock'} :${s.port}`
    case 'starting':
      return t('Iniciando…')
    case 'error':
      return t('Erro')
    default:
      return t('Off')
  }
}

function engineTitle(s: SecretEngineState | null): string {
  if (s?.status === 'running' && s.mode === 'enterpriseProxy') {
    return t('Cloud Proxy em http://localhost:{port}: as APIs de Azure Key Vault, AWS Secrets Manager e HashiCorp Vault buscam no cofre da organização ({environment}), só em memória e com auditoria. Clique para desligar.', { port: s.port, environment: s.environment ?? t('cofre') })
  }
  if (s?.status === 'running') {
    return t('Mock de Azure Key Vault, AWS Secrets Manager e HashiCorp Vault em http://localhost:{port}, servindo o ambiente {environment}. Clique para desligar.', { port: s.port, environment: s.environment ?? t('(nenhum)') })
  }
  if (s?.status === 'error') return t('{error} Clique para tentar de novo.', { error: s.message ?? t('Falha ao ligar o mock.') })
  if (s?.mode === 'enterpriseProxy')
    return t('Ligar o Cloud Proxy (porta 4460): login no SSO da organização e segredos do cofre, só em memória.')
  return t('Ligar o mock de Secret Managers (porta 4460) com os segredos locais do workspace.')
}

function mcpLabel(s: McpServerState | null): string {
  const cli = s?.external ? 'CLI' : ''
  switch (s?.status) {
    case 'running':
      return `:${new URL(s.url ?? 'http://x').port}${cli && ` · ${cli}`}`
    case 'starting':
      return t('Iniciando…')
    case 'error':
      return cli ? t('Ativo (CLI)') : t('Erro')
    default:
      return cli ? t('Ativo (CLI)') : t('Off')
  }
}

function mcpTitle(s: McpServerState | null): string {
  const cli = s?.external
    ? `${t('Um vvpost-mcp iniciado pelo cliente de IA (stdio) neste workspace: o agente já usa o MCP.', { n: s.external, plural: '{n} vvpost-mcp iniciados pelo cliente de IA (stdio) neste workspace: o agente já usa o MCP.' })} `
    : ''
  if (s?.status === 'running') {
    return (
      cli +
      (s.token
        ? t('Servidor MCP do workspace {workspace}: Streamable HTTP em {url}/mcp e SSE em {url}/sse, exigindo o token de VVPOST_MCP_TOKEN. Credenciais passam pelo Secret Sanitizer. Clique para desligar.', { workspace: s.workspace ?? '', url: s.url })
        : t('Servidor MCP do workspace {workspace}: Streamable HTTP em {url}/mcp e SSE em {url}/sse. Credenciais passam pelo Secret Sanitizer. Clique para desligar.', { workspace: s.workspace ?? '', url: s.url }))
    )
  }
  if (s?.status === 'error') return cli + t('{error} Clique para tentar de novo.', { error: s.message ?? t('Falha ao ligar o servidor MCP.') })
  if (cli) return cli + t('Clique para ligar também o servidor HTTP do app (127.0.0.1:4470), para clientes configurados por URL.')
  return t('Ligar o servidor MCP (HTTP/SSE em 127.0.0.1:4470) para Claude Code, Cursor e Copilot usarem o workspace aberto.')
}

function webhooksLabel(s: WebhookServerState | null): string {
  switch (s?.status) {
    case 'running':
      return `:${new URL(s.url ?? 'http://x').port}${s.events ? ` · ${s.events}` : ''}`
    case 'starting':
      return t('Iniciando…')
    case 'error':
      return t('Erro')
    default:
      return t('Off')
  }
}

function webhooksTitle(s: WebhookServerState | null): string {
  if (s?.status === 'running') {
    const hooks = s.hooks.length ? t('{n} hook de .vvpost/webhooks.json', { n: s.hooks.length, plural: '{n} hooks de .vvpost/webhooks.json' }) : t('qualquer caminho (sem .vvpost/webhooks.json)')
    return t('Servidor de webhooks em {url}: {hooks}, {n} evento na memória. Os eventos aparecem no módulo Webhooks (Ctrl+0). Clique para desligar.', { url: s.url, hooks, n: s.events, plural: 'Servidor de webhooks em {url}: {hooks}, {n} eventos na memória. Os eventos aparecem no módulo Webhooks (Ctrl+0). Clique para desligar.' })
  }
  if (s?.status === 'error') return t('{error} Clique para tentar de novo.', { error: s.message ?? t('Falha ao ligar o servidor de webhooks.') })
  return t('Ligar o servidor local de webhooks (127.0.0.1:4480) para receber e inspecionar eventos e disparar fluxos e cenários.')
}

function mockLabel(s: MockServerState | null): string {
  switch (s?.status) {
    case 'running':
      return `:${new URL(s.url ?? 'http://x').port}${s.hits ? ` · ${s.hits}` : ''}`
    case 'starting':
      return t('Iniciando…')
    case 'error':
      return t('Erro')
    default:
      return t('Off')
  }
}

function mockTitle(s: MockServerState | null): string {
  if (s?.status === 'running') {
    return t('Mock server em {url}: {endpoints} endpoints no caminho basePath + path, {withExamples} com exemplos de resposta; {hits} requisições atendidas. Escolha o exemplo com ?__example=<id> ou ?__status=<código>. Clique para desligar.', { url: s.url, endpoints: s.endpoints, withExamples: s.withExamples, hits: s.hits })
  }
  if (s?.status === 'error') return t('{error} Clique para tentar de novo.', { error: s.message ?? t('Falha ao ligar o mock server.') })
  return t('Ligar o mock server local (127.0.0.1:4490): cada endpoint responde com os exemplos de resposta salvos nele.')
}

/** O índice da busca (search_docs e vvpost search), montado em segundo plano ao abrir o workspace. */
function SearchIndex({ state, onRebuild }: { state: SearchIndexState | null; onRebuild: () => void }) {
  if (!state) return null
  const working = state.status === 'reading' || state.status === 'model' || state.status === 'indexing'
  const pct = state.status === 'indexing' && state.total ? Math.round(((state.done ?? 0) * 100) / state.total) : null
  return (
    <button
      type="button"
      onClick={onRebuild}
      disabled={working}
      title={searchTitle(state)}
      className={`flex items-center gap-1.5 rounded px-2 py-0.5 hover:bg-border/60 disabled:cursor-default disabled:hover:bg-transparent ${state.status === 'error' ? 'text-danger' : ''}`}
    >
      <Dot tone={state.status === 'ready' ? 'ok' : state.status === 'error' ? 'error' : working ? 'warn' : 'idle'} />
      {t('Busca:')} {searchLabel(state)}
      {pct !== null && (
        <span
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={t('Indexação da busca por sentido')}
          className="h-1 w-16 overflow-hidden rounded-full bg-border"
        >
          <span className="block h-full bg-accent" style={{ width: `${pct}%` }} />
        </span>
      )}
    </button>
  )
}

function searchLabel(s: SearchIndexState): string {
  switch (s.status) {
    case 'reading':
      return t('lendo…')
    case 'model':
      return t('carregando o modelo…')
    case 'indexing':
      return `${s.done ?? 0}/${s.total ?? 0}`
    case 'ready':
      return s.semantic ? t('palavra e sentido') : t('por palavra')
    case 'error':
      return t('Erro')
    default:
      return t('Off')
  }
}

function searchTitle(s: SearchIndexState): string {
  const semantic = s.semantic
    ? t('Busca por sentido ligada (EmbeddingGemma local): os vetores ficam em cache e o MCP do cliente de IA aproveita.')
    : t('Só por palavra (BM25). A busca por sentido é opcional: vvpost search --install-semantic baixa o modelo local (~700 MB).')
  switch (s.status) {
    case 'reading':
      return `${t('Lendo páginas, catálogo e código do workspace.')} ${semantic}`
    case 'model':
      return `${t('Carregando o modelo local da busca por sentido.')} ${semantic}`
    case 'indexing':
      return `${t('Calculando os vetores que faltam: {done} de {total} unidades. Enquanto isso, a busca responde por palavra.', { done: s.done ?? 0, total: s.total ?? 0 })} ${semantic}`
    case 'ready':
      return `${t('Índice pronto: {units} unidades em {s} s. Clique para montar de novo.', { units: s.units ?? 0, s: ((s.ms ?? 0) / 1000).toFixed(1) })} ${semantic}`
    case 'error':
      return t('{error} Clique para tentar de novo.', { error: s.message ?? t('Falha ao montar o índice da busca.') })
    default:
      return semantic
  }
}
