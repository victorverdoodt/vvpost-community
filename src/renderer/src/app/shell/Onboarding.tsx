import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Circle, ListChecks, PartyPopper, X } from 'lucide-react'
import type { HistorySource, SecretInventory, WorkspaceInfo } from '@shared/ipc'
import { Button, cx, useToast } from '../../design-system'
import { WORKSPACE_CHANGED } from '../../panels/useWorkspace'
import { pluginPanelId } from '../../panels/plugin-panels'
import { showNewProject } from './NewProject'
import { openInQuickRequest } from '../../lib/open-request'
import { RUN_FINISHED } from '../../lib/perf'
import { t } from '../../i18n'

const HIDDEN_KEY = 'vvpost.onboarding.hidden'
/** O painel já abriu sozinho uma vez no 6/6: não abre de novo. */
const CELEBRATED_KEY = 'vvpost.onboarding.celebrated'
const SHOW = 'vvpost:onboarding-show'

/** "Mostrar os primeiros passos" da paleta: volta a mostrar e abre o painel, mesmo depois de ocultar. */
export function showOnboarding(): void {
  window.dispatchEvent(new Event(SHOW))
}

interface Progress {
  /** A pasta aberta quando o progresso foi lido: progresso de outra pasta não conta. */
  dir: string | null
  /** Ambientes com segredo sem valor; só nomes e contagens, nunca valores. */
  pending: { environment: string; count: number }[]
  hasSecrets: boolean
  /** Fontes do histórico com ao menos uma execução bem-sucedida. */
  passed: ReadonlySet<HistorySource>
  /** Próximos passos: o projeto tem uma página .md além do README. */
  docs: boolean
  /** Um agente já rodou algo pelo MCP. */
  agent: boolean
  /** Um plugin instalado pela pessoa (os oficiais vêm com o app). */
  plugin: boolean
  /** Um plugin com chat (o VVBuilder) já trouxe uma execução ao Histórico. */
  origin: boolean
  /** A página com chat de um plugin ligado, para o passo do VVBuilder abrir direto nela. */
  chatPage: string | null
}

interface Step {
  id: string
  title: string
  description: string
  done: boolean
  /** O aviso curto no momento em que o passo fecha ("Primeira requisição feita"). */
  milestone: string
  action?: { label: string; run: () => void }
  secondary?: { label: string; run: () => void }[]
}

function flag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

function setFlag(key: string, on: boolean): void {
  try {
    if (on) localStorage.setItem(key, '1')
    else localStorage.removeItem(key)
  } catch {
    // sem armazenamento local: volta a aparecer na próxima abertura
  }
}

const passedOnce = (query: Parameters<typeof window.vvpost.listHistory>[0]) =>
  window.vvpost.listHistory({ ...query, limit: 1 }).then((list) => list.length > 0)

/** Lê o que já foi feito: o progresso vem das tarefas concluídas, não das telas visitadas. */
async function readProgress(dir: string | null): Promise<Progress> {
  const hasWorkspace = dir !== null
  const [inventory, docs, plugins, agent, origin, ...runs] = await Promise.all([
    window.vvpost.getSecretInventory(),
    hasWorkspace ? window.vvpost.docsFiles() : null,
    window.vvpost.listPlugins(),
    passedOnce({ agent: true }),
    passedOnce({ origin: true }),
    ...(['request', 'scenarios', 'flow'] as const).map((source) =>
      window.vvpost.listHistory({ source, limit: 20 }).then((list) => ({ source, list }))
    )
  ])
  const inv: SecretInventory | null = inventory.ok ? inventory.value : null
  const installed = plugins.ok ? plugins.value.plugins : []
  const chat = installed.find((p) => p.enabled && p.pages?.some((page) => page.chat))
  const chatPage = chat?.pages?.find((page) => page.chat)
  return {
    dir,
    pending: (inv?.environments ?? [])
      .map((e) => ({ environment: e.name, count: e.secrets.filter((s) => s.state === 'missing').length }))
      .filter((e) => e.count > 0),
    hasSecrets: (inv?.environments ?? []).some((e) => e.secrets.length > 0),
    passed: new Set(runs.filter((r) => r.list.some((h) => h.outcome === 'passed')).map((r) => r.source)),
    docs: !!docs?.ok && docs.value.markdown.some((f) => !/(^|\/)readme(\.[a-z-]+)?\.md$/i.test(f)),
    agent,
    plugin: installed.some((p) => p.source === 'user'),
    origin,
    chatPage: chat && chatPage ? pluginPanelId(chat.id, chatPage.id) : null
  }
}

/**
 * Primeiros passos: ensina sem interromper. Fica na status bar com o progresso e só abre quando a
 * pessoa pede; cada etapa leva ao módulo certo e pode ser pulada. Cada passo que fecha ganha um
 * aviso curto na hora ("Primeira requisição feita, 3 de 6"), e no 6/6 o painel abre uma vez com
 * "Pronto" e a segunda lista, os Próximos passos (documentação, MCP, plugins e VVBuilder), com a
 * mesma mecânica. Os segredos pendentes aparecem por ambiente e contagem, sem valores. Nada é
 * ligado ou gravado por aqui: MCP, plugins e o mock de segredos continuam desligados até a pessoa ligar.
 */
export function Onboarding(props: {
  workspace: WorkspaceInfo | null
  activeId: string
  onOpen: (id: string) => void
  onOpenWorkspace: () => void
}) {
  const [hidden, setHidden] = useState(() => flag(HIDDEN_KEY))
  const [open, setOpen] = useState(false)
  const [progress, setProgress] = useState<Progress | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const notify = useToast()
  /** Passos já vistos como feitos: o aviso só sai para o que fechou depois da primeira leitura. */
  const seen = useRef<Set<string> | null>(null)

  const dir = props.workspace?.dir ?? null
  const refresh = useCallback(() => void readProgress(dir).then(setProgress), [dir])
  useEffect(() => {
    const show = () => {
      setFlag(HIDDEN_KEY, false)
      setHidden(false)
      refresh()
      setOpen(true)
    }
    window.addEventListener(SHOW, show)
    return () => window.removeEventListener(SHOW, show)
  }, [refresh])
  // Relido ao trocar de módulo ou de pasta, quando a janela volta ao foco e ao fim de cada
  // execução (o marco sai no momento do feito); sem polling.
  useEffect(() => {
    if (hidden) return
    // Histórico e inventário abrem o SQLite e leem o workspace: fora do cold start.
    const handle = requestIdleCallback(refresh, { timeout: 3000 })
    window.addEventListener('focus', refresh)
    window.addEventListener(WORKSPACE_CHANGED, refresh)
    window.addEventListener(RUN_FINISHED, refresh)
    return () => {
      cancelIdleCallback(handle)
      window.removeEventListener('focus', refresh)
      window.removeEventListener(WORKSPACE_CHANGED, refresh)
      window.removeEventListener(RUN_FINISHED, refresh)
    }
  }, [hidden, refresh, props.activeId, props.workspace?.dir])

  useEffect(() => {
    if (!open) return
    panel.current?.querySelector<HTMLElement>('button')?.focus()
    const onDown = (e: PointerEvent) => {
      if (!panel.current?.contains(e.target as Node) && !trigger.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('pointerdown', onDown)
    return () => window.removeEventListener('pointerdown', onDown)
  }, [open])

  const go = (id: string) => () => {
    setOpen(false)
    props.onOpen(id)
  }
  const ws = props.workspace
  // Logo depois de abrir ou trocar de pasta, o progresso ainda é o da anterior: não conta até reler.
  const current = progress && progress.dir === dir ? progress : null
  const pendingText = current?.pending.map((p) => t('{count} em {environment}', { count: p.count, environment: p.environment })).join(', ')
  const first: Step[] = [
    {
      id: 'project',
      title: t('Criar, abrir ou importar um projeto'),
      description: ws
        ? t('Projeto aberto: {name}.', { name: ws.name })
        : t('Um projeto novo a partir de um modelo, uma pasta VVPost, uma coleção do Postman ou um pacote do VVPost. O importador mostra o que vai mudar antes de gravar.'),
      done: !!ws,
      milestone: t('Projeto aberto'),
      ...(!ws && {
        action: { label: t('Novo projeto…'), run: () => (setOpen(false), showNewProject()) },
        secondary: [
          { label: t('Abrir pasta…'), run: () => (setOpen(false), props.onOpenWorkspace()) },
          { label: t('Importar'), run: go('import-export') }
        ]
      })
    },
    {
      id: 'secrets',
      title: t('Configurar os segredos pendentes'),
      description: !ws
        ? t('Depois de abrir o projeto.')
        : pendingText
          ? t('Faltam valores ({pendingText}). Os valores ficam só nesta máquina e nunca aparecem aqui.', { pendingText })
          : current?.hasSecrets
            ? t('Todos os ambientes têm os segredos configurados.')
            : t('O projeto não usa segredos.'),
      done: !!ws && !!current && current.pending.length === 0,
      milestone: t('Segredos configurados'),
      ...(ws && current?.pending.length ? { action: { label: t('Abrir Secrets'), run: go('secrets') } } : {})
    },
    {
      id: 'request',
      title: t('Fazer a primeira requisição'),
      description:
        t('Escolha conector, ambiente e endpoint no Quick Request e envie; a resposta mostra de onde veio a auth.'),
      done: !!current?.passed.has('request'),
      milestone: t('Primeira requisição feita'),
      // O Quick Request abre sem aba: o passo já abre a requisição nova, no contexto escolhido.
      action: {
        label: t('Abrir Quick Request'),
        run: () => {
          setOpen(false)
          openInQuickRequest({ method: 'GET', url: '', headers: [], body: '', connectorId: null, environmentId: null, keepContext: true }, 'onboarding')
        }
      }
    },
    {
      id: 'scenarios',
      title: t('Rodar os cenários de teste'),
      description: t('A matriz roda os cenários em vários ambientes e mostra a asserção que falhou.'),
      done: !!current?.passed.has('scenarios'),
      milestone: t('Cenários passando'),
      action: { label: t('Abrir Cenários'), run: go('scenarios') }
    },
    {
      id: 'flow',
      title: t('Rodar um fluxo'),
      description: t('O Flow Studio encadeia requisições e usa a saída de um nó no seguinte.'),
      done: !!current?.passed.has('flow'),
      milestone: t('Primeiro fluxo rodado'),
      action: { label: t('Abrir Flow Studio'), run: go('flows') }
    },
    {
      id: 'git',
      title: t('Versionar com o Git'),
      description: t('Os segredos ficam fora dos commits; o assistente avisa antes de qualquer valor sair da máquina.'),
      done: !!ws?.branch,
      milestone: t('Projeto no Git'),
      action: { label: t('Abrir Git'), run: go('git') }
    }
  ]
  const next: Step[] = [
    {
      id: 'docs',
      title: t('Documentar o projeto'),
      description: t('Páginas em Markdown que citam os endpoints e os fluxos em vez de copiar, e acusam o que ficou velho.'),
      done: !!current?.docs,
      milestone: t('Documentação começada'),
      action: { label: t('Abrir Documentação'), run: go('docs') }
    },
    {
      id: 'mcp',
      title: t('Ligar o MCP e conectar um agente'),
      description: t('O agente de IA lê o catálogo e roda as requisições pelo VVPost, sem ver os segredos. Conta quando o agente rodar algo.'),
      done: !!current?.agent,
      milestone: t('Primeiro agente conectado'),
      action: { label: t('Abrir MCP & IA'), run: go('mcp') }
    },
    {
      id: 'plugin',
      title: t('Instalar um plugin'),
      description: t('Protocolos, exportadores e integrações do catálogo de plugins, com a rede e as permissões à vista antes de instalar.'),
      done: !!current?.plugin,
      milestone: t('Primeiro plugin instalado'),
      action: { label: t('Abrir Extensões e Plugins'), run: go('extensions') }
    },
    {
      id: 'vvbuilder',
      title: t('Fazer o primeiro pedido ao VVBuilder'),
      description: current?.chatPage
        ? t('Peça uma mudança, acompanhe a execução pelo chat e revise o diff antes de aprovar.')
        : t('Instale o plugin do VVBuilder no catálogo de plugins para pedir mudanças e revisar o diff antes de aprovar.'),
      done: !!current?.origin,
      milestone: t('Primeiro pedido ao VVBuilder'),
      action: current?.chatPage
        ? { label: t('Abrir VVBuilder'), run: go(current.chatPage) }
        : { label: t('Abrir Extensões e Plugins'), run: go('extensions') }
    }
  ]
  const firstDone = first.filter((s) => s.done).length
  const nextDone = next.filter((s) => s.done).length
  const firstComplete = firstDone === first.length
  const steps = firstComplete ? next : first
  const done = firstComplete ? nextDone : firstDone

  // O marco no momento do feito: compara com a leitura anterior, nunca na primeira. Trocar de uma
  // pasta para outra recomeça a comparação (o que muda aí não foi feito agora); abrir a primeira, não.
  const doneIds = current ? [...first, ...next].filter((s) => s.done).map((s) => s.id) : null
  const doneKey = doneIds ? `${dir ?? ''}\n${doneIds.join()}` : null
  const seenDir = useRef<string | null>(null)
  useEffect(() => {
    if (doneKey === null || hidden) return
    const ids = doneKey.slice(doneKey.indexOf('\n') + 1)
    const now = new Set(ids ? ids.split(',') : [])
    const switched = seenDir.current !== null && seenDir.current !== dir
    seenDir.current = dir
    const before = switched ? null : seen.current
    seen.current = now
    if (!before) return
    const fresh = [...first, ...next].filter((s) => now.has(s.id) && !before.has(s.id))
    if (!fresh.length) return
    const justCompleted = first.every((s) => now.has(s.id)) && first.some((s) => !before.has(s.id))
    if (justCompleted && !flag(CELEBRATED_KEY)) {
      // 6/6: o painel abre uma vez com "Pronto" e os próximos caminhos, sem aviso por cima.
      setFlag(CELEBRATED_KEY, true)
      setOpen(true)
      return
    }
    for (const s of fresh) {
      const list = first.includes(s) ? first : next
      const count = list.filter((x) => now.has(x.id)).length
      notify(
        first.includes(s)
          ? t('{milestone}: {done} de {total} nos primeiros passos.', { milestone: s.milestone, done: count, total: list.length })
          : t('{milestone}: {done} de {total} nos próximos passos.', { milestone: s.milestone, done: count, total: list.length }),
        'success'
      )
    }
    // first e next mudam a cada render; doneKey resume o que importa deles.
  }, [doneKey, dir, hidden, notify])

  if (hidden) return null
  if (firstComplete && nextDone === next.length && !open) return null

  const hide = () => {
    setFlag(HIDDEN_KEY, true)
    setHidden(true)
    setOpen(false)
  }
  const title = firstComplete ? t('Próximos passos') : t('Primeiros passos')

  return (
    <>
      <button
        ref={trigger}
        type="button"
        onClick={() => {
          if (!open) refresh()
          setOpen((v) => !v)
        }}
        aria-expanded={open}
        aria-controls="onboarding-panel"
        title={
          firstComplete
            ? t('Próximos passos: documentação, MCP, plugins e VVBuilder')
            : t('Primeiros passos: o que falta para usar o VVPost no seu projeto')
        }
        className="flex items-center gap-1.5 rounded px-2 py-0.5 text-accent hover:bg-border/60"
      >
        <ListChecks size={12} aria-hidden />
        {title} {done}/{steps.length}
      </button>
      {open && (
        <div
          ref={panel}
          id="onboarding-panel"
          role="dialog"
          aria-label={title}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return
            e.preventDefault()
            setOpen(false)
            trigger.current?.focus()
          }}
          className="fixed bottom-7 left-14 z-30 flex max-h-[calc(100vh-5rem)] w-96 max-w-[calc(100vw-4rem)] flex-col overflow-y-auto rounded-[var(--radius-card)] border border-border bg-elevated text-xs text-fg shadow-xl"
        >
          <div className="flex items-center gap-2 border-b border-border-subtle px-3 py-2">
            <span className="text-sm font-semibold">{title}</span>
            <span className="text-muted">
              {t('{done} de {total}', { done, total: steps.length })}
            </span>
            <span className="flex-1" />
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={firstComplete ? t('Fechar próximos passos') : t('Fechar primeiros passos')}
              className="rounded p-1 text-muted hover:bg-border/60 hover:text-fg"
            >
              <X size={14} aria-hidden />
            </button>
          </div>
          {firstComplete && (
            <div role="status" className="flex gap-2.5 border-b border-border-subtle bg-success/10 px-3 py-2.5">
              <PartyPopper size={14} aria-hidden className="mt-0.5 shrink-0 text-success" />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="font-medium">{t('Pronto: os primeiros passos estão feitos.')}</span>
                <span className="text-muted">
                  {t('O projeto roda, testa e versiona. Daqui, o que diferencia o VVPost: documentação viva, agentes de IA, plugins e o VVBuilder.')}
                </span>
              </span>
            </div>
          )}
          <ol className="flex flex-col">
            {steps.map((s) => (
              <li key={s.id} className="flex gap-2.5 border-b border-border-subtle px-3 py-2.5 last:border-b-0">
                {s.done ? (
                  <Check size={14} aria-hidden className="mt-0.5 shrink-0 text-success" />
                ) : (
                  <Circle size={14} aria-hidden className="mt-0.5 shrink-0 text-faint" />
                )}
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className={cx('font-medium', s.done && 'text-muted')}>
                    {s.title}
                    <span className="sr-only">{s.done ? t(' (concluída)') : t(' (pendente)')}</span>
                  </span>
                  <span className="text-muted">{s.description}</span>
                  {!s.done && (s.action || s.secondary) && (
                    <span className="flex gap-2 pt-0.5">
                      {s.action && (
                        <Button size="sm" variant="secondary" onClick={s.action.run}>
                          {s.action.label}
                        </Button>
                      )}
                      {s.secondary?.map((b) => (
                        <Button key={b.label} size="sm" variant="ghost" onClick={b.run}>
                          {b.label}
                        </Button>
                      ))}
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ol>
          <div className="flex items-center gap-2 border-t border-border-subtle px-3 py-2 text-muted">
            <span className="flex-1">{t('MCP, plugins e o mock de segredos ficam desligados até você ligar.')}</span>
            <button
              type="button"
              onClick={hide}
              className="rounded px-1 text-muted underline-offset-2 hover:text-fg hover:underline"
            >
              {t('Não mostrar mais')}
            </button>
          </div>
        </div>
      )}
    </>
  )
}
