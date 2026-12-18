import { useEffect, useState } from 'react'
import type { FileDiff, GitChange, GitRepoChoice, GitSyncAction, PluginNativeOutcome, PluginReview, WorkspaceResult, WorkspaceState } from '@shared/ipc'
import { ConflictView } from './ConflictView'
import { DiffView } from './DiffView'
import { ReviewView } from './ReviewView'
import { SecretsWizard } from './SecretsWizard'
import { Check, Copy, FileDiff as FileDiffIcon, FolderOpen, GitBranch, GitBranchPlus, RotateCcw, Square, SquareCheck } from 'lucide-react'
import {
  Button,
  buttonClass as buttonClassFor,
  ErrorNotice,
  separator,
  Shortcut,
  useContextMenu,
  useMenuCommands,
  usePromptDialog,
  WorkspaceTabs,
  DockablePane,
  type ContextMenuEntries
} from '../../design-system'
import { navigate, useNavigation } from '../../lib/navigate'
import { t, tr } from '../../i18n'

const buttonClass = buttonClassFor('secondary', 'md')
const primaryClass = buttonClassFor('primary', 'md')
const inputClass = 'h-8 border px-2.5 text-xs'
const icon = { size: 14, 'aria-hidden': true } as const

/** Conector e fluxo nos dois formatos do projeto: JSON e Open Backend (.obk). */
const isConnectorFile = (path: string) => path.endsWith('.connector.vvpost.json') || path.endsWith('.connector.obk')
const isFlowFile = (path: string) => path.endsWith('.flow.vvpost.json') || path.endsWith('.flow.obk')

/** O módulo que edita o arquivo: conector no Catálogo, fluxo no Flow Studio. */
async function openInModule(path: string): Promise<string | null> {
  if (isConnectorFile(path)) {
    const r = await window.vvpost.getConnectorRegistry()
    const c = r.ok ? r.value?.connectors.find((x) => x.file === path) : undefined
    if (!c) return t('O conector deste arquivo não está no catálogo (inválido ou apagado).')
    navigate({ module: 'catalog', connectorId: c.id })
    return null
  }
  if (isFlowFile(path)) {
    const r = await window.vvpost.listFlows()
    const f = r.ok ? r.value?.flows.find((x) => x.file === path) : undefined
    if (!f) return t('O fluxo deste arquivo não abre (inválido ou apagado).')
    navigate({ module: 'flows', flowId: f.flow.id })
    return null
  }
  return t('Este arquivo não abre em nenhum módulo.')
}
const moduleFor = (path: string) =>
  isConnectorFile(path) ? t('Catálogo') : isFlowFile(path) ? 'Flow Studio' : null

const KIND_LABEL: Record<GitChange['kind'], { letter: string; title: string; color: string }> = {
  modified: { letter: 'M', title: t('Modificado'), color: 'text-warning' },
  added: { letter: 'A', title: t('Adicionado'), color: 'text-success' },
  untracked: { letter: 'U', title: t('Novo, fora do Git'), color: 'text-success' },
  deleted: { letter: 'D', title: t('Apagado'), color: 'text-danger' },
  renamed: { letter: 'R', title: t('Renomeado'), color: 'text-info' },
  conflicted: { letter: '!', title: t('Em conflito'), color: 'text-danger' }
}

type Message = { tone: 'ok' | 'error'; text: string }

/**
 * O repositório do painel: a pasta, ou a lista quando o workspace tem Gits dentro dele (o de um projeto, a pasta de onde
 * um job saiu). Trocar aqui não troca o workspace: só o Git que o painel mostra.
 */
function RepoPicker(props: { dir: string; busy: boolean; run: (task: () => Promise<WorkspaceResult<WorkspaceState | null>>, onOk?: undefined, success?: string) => unknown }) {
  const [repos, setRepos] = useState<GitRepoChoice[]>([])
  useEffect(() => {
    void window.vvpost.gitPanelRepos().then((r) => r.ok && setRepos(r.value.repos))
  }, [props.dir])
  if (repos.length < 2)
    return (
      <span className="truncate font-mono text-xs text-muted" title={props.dir}>
        {props.dir}
      </span>
    )
  return (
    <select
      aria-label={t('Repositório')}
      title={props.dir}
      className={`${inputClass} max-w-[22rem] py-1 font-mono`}
      disabled={props.busy}
      value={props.dir}
      onChange={(e) => {
        const dir = e.target.value
        const choice = repos.find((r) => r.dir === dir)
        void props.run(() => window.vvpost.selectGitPanelRepo(dir), undefined, t('O painel mostra o Git de {name}.', { name: choice?.label ?? dir }))
      }}
    >
      {!repos.some((r) => r.dir === props.dir) && <option value={props.dir}>{props.dir}</option>}
      {repos.map((r) => (
        <option key={r.dir} value={r.dir}>
          {r.branch ? `${r.label} · ${r.branch}` : r.label}
        </option>
      ))}
    </select>
  )
}

/** Git Workspace: a pasta do projeto é o repositório Git. */
export default function GitModule() {
  const [state, setState] = useState<WorkspaceState | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<Message | null>(null)
  const [wizard, setWizard] = useState(false)
  // As revisões que plugins abriram (review na resposta) e a que está na tela.
  const [reviews, setReviews] = useState<PluginReview[]>([])
  const [reviewId, setReviewId] = useState<string | null>(null)
  const loadReviews = () =>
    window.vvpost.pluginReviews().then((r) => {
      if (r.ok) setReviews(r.value)
      return r.ok ? r.value : []
    })
  useNavigation('git', (target) => {
    if (target.reviewId) void loadReviews().then(() => setReviewId(target.reviewId!))
    if (target.repoDir) void run(() => window.vvpost.selectGitPanelRepo(target.repoDir!))
  })
  const review = reviewId ? reviews.find((r) => r.id === reviewId) : undefined
  const reviewDone = (out: PluginNativeOutcome | null) => {
    setReviewId(out?.review?.id ?? null)
    void loadReviews()
    if (!out) return
    const branch = (out.received as { branch?: string } | undefined)?.branch
    const text = out.message ?? (branch ? t('A branch {branch} está no repositório.', { branch }) : null)
    if (text) setMessage({ tone: 'ok', text })
    if (branch) void refresh()
  }

  /** Roda a operação, aplica o novo estado e mostra o erro, se houver. */
  const run = async <T,>(
    task: () => Promise<WorkspaceResult<T>>,
    onOk?: (value: T) => WorkspaceState | null | undefined | void,
    success?: string | ((value: T) => string)
  ) => {
    setBusy(true)
    setMessage(null)
    try {
      const result = await task()
      if (!result.ok) return setMessage({ tone: 'error', text: result.message })
      const next = onOk ? onOk(result.value) : (result.value as unknown as WorkspaceState | null)
      if (next !== undefined) setState(next)
      if (success) setMessage({ tone: 'ok', text: typeof success === 'string' ? success : success(result.value) })
      return result.value
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    void loadReviews()
    void window.vvpost.gitPanelState().then((r) => {
      if (r.ok) setState(r.value)
      else setMessage({ tone: 'error', text: r.message })
      setLoaded(true)
    })
  }, [])

  const refresh = () => run(() => window.vvpost.gitPanelState())
  const open = () =>
    run(
      () => window.vvpost.openWorkspace(),
      (s) => s ?? undefined
    )
  const clone = (url: string) =>
    run(
      () => window.vvpost.cloneWorkspace(url),
      (s) => {
        if (!s) return undefined
        // Logo depois do clone, o wizard pede os segredos que o repositório espera.
        if (s.missingSecrets.length) setWizard(true)
        return s
      },
      (s) => (s ? t('Clonado em {dir}', { dir: s.dir }) : '')
    )

  if (!loaded) return null

  return (
    <div className="relative flex h-full flex-col">
      {state && !review && reviews.length > 0 && (
        <div role="status" className="flex flex-wrap items-center gap-2 border-b border-info/40 bg-info/10 px-4 py-2 text-xs text-info">
          {t('{length} revisão(ões) esperando você:', { length: reviews.length })}
          {reviews.map((r) => (
            <button key={r.id} type="button" className="underline" onClick={() => setReviewId(r.id)}>
              {r.title}
            </button>
          ))}
        </div>
      )}
      {!state ? (
        <Start busy={busy} onOpen={() => void open()} onClone={(url) => void clone(url)} />
      ) : review ? (
        <ReviewView review={review} onBack={() => setReviewId(null)} onDone={reviewDone} />
      ) : (
        <Workspace
          state={state}
          busy={busy}
          run={run}
          onOpen={() => void open()}
          onRefresh={() => void refresh()}
          onWizard={() => setWizard(true)}
          onMessage={setMessage}
        />
      )}
      {message?.tone === 'error' && (
        <div className="border-t border-border px-4 py-2">
          <ErrorNotice
            compact
            title={t('Falha no Git')}
            code="GIT_ERROR"
            message={message.text}
            location={state?.branch ?? state?.dir}
            actions={
              <Button size="sm" variant="ghost" onClick={() => setMessage(null)}>
                {t('Dispensar')}
              </Button>
            }
          />
        </div>
      )}
      {message?.tone === 'ok' && (
        <div role="status" className="border-t border-border px-6 py-2 text-xs whitespace-pre-wrap text-success">
          {message.text}
        </div>
      )}
      {wizard && state && state.missingSecrets.length > 0 && (
        <SecretsWizard
          missing={state.missingSecrets}
          onDone={(next, error) => {
            setWizard(false)
            if (next) {
              setState(next)
              setMessage({ tone: 'ok', text: t('Segredos salvos no cofre local (cifrado, fora da pasta do projeto).') })
            }
            if (error) setMessage({ tone: 'error', text: error })
          }}
        />
      )}
    </div>
  )
}

function Start(props: { busy: boolean; onOpen: () => void; onClone: (url: string) => void }) {
  const [url, setUrl] = useState('')
  return (
    <div className="flex flex-1 items-center justify-center p-6">
      <div className="flex w-full max-w-lg flex-col gap-6">
        <div>
          <h1 className="text-base font-semibold">{t('Git Workspace')}</h1>
          <p className="mt-1 text-sm text-muted">
            {tr('O workspace é uma pasta com conectores e ambientes em JSON, versionada com o Git. Segredos são commitados como {span} e os valores ficam só na sua máquina.', { span: <span className="font-mono">__REQUIRED_SECRET__</span> })}
          </p>
        </div>
        <button type="button" className={`${buttonClass} self-start`} disabled={props.busy} onClick={props.onOpen}>
          {t('Abrir pasta…')}
        </button>
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            props.onClone(url)
          }}
        >
          <label htmlFor="clone-url" className="text-xs font-semibold tracking-wide text-muted uppercase">
            {t('Clonar repositório')}
          </label>
          <div className="flex gap-2">
            <input
              id="clone-url"
              className={`${inputClass} flex-1 font-mono`}
              placeholder="https://github.com/empresa/apis.git"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
            <button type="submit" className={buttonClass} disabled={props.busy || !url.trim()}>
              {t('Clonar…')}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

type Run = <T>(
  task: () => Promise<WorkspaceResult<T>>,
  onOk?: (value: T) => WorkspaceState | null | undefined | void,
  success?: string | ((value: T) => string)
) => Promise<T | undefined | void>

function Workspace(props: {
  state: WorkspaceState
  busy: boolean
  run: Run
  onOpen: () => void
  onRefresh: () => void
  onWizard: () => void
  onMessage: (message: Message) => void
}) {
  const { state, busy, run } = props
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  // Abas dos arquivos abertos (diffs e conflitos); focused é a aba ativa.
  const [tabs, setTabs] = useState<string[]>([])
  const [focused, setFocused] = useState<string | null>(null)
  const [diff, setDiff] = useState<FileDiff | null>(null)
  const [commitMessage, setCommitMessage] = useState('')
  const [newBranch, setNewBranch] = useState<string | null>(null)

  // Mudanças novas entram marcadas para o commit; as que sumiram saem da seleção e das abas.
  const paths = state.changes.map((c) => c.path).join('\0')
  useEffect(() => {
    setSelected(new Set(state.changes.filter((c) => c.kind !== 'conflicted').map((c) => c.path)))
    const left = tabs.filter((tab) => state.changes.some((c) => c.path === tab))
    if (left.length !== tabs.length) setTabs(left)
    if (focused && !left.includes(focused)) {
      setFocused(left.at(-1) ?? null)
      setDiff(null)
    }
  }, [paths])

  const isConflicted = (path: string | null) => state.changes.some((c) => c.path === path && c.kind === 'conflicted')

  const showDiff = async (path: string) => {
    setTabs((prev) => (prev.includes(path) ? prev : [...prev, path]))
    setFocused(path)
    if (isConflicted(path)) return setDiff(null)
    const r = await window.vvpost.diffFile(path)
    setDiff(r.ok ? r.value : null)
  }
  const closeTab = (path: string) => {
    const i = tabs.indexOf(path)
    const left = tabs.filter((tab) => tab !== path)
    setTabs(left)
    if (focused !== path) return
    const next = left[Math.min(i, left.length - 1)]
    if (next) void showDiff(next)
    else {
      setFocused(null)
      setDiff(null)
    }
  }
  const tabEntries = (path: string): ContextMenuEntries => [
    { id: 'close', label: t('Fechar a aba'), run: () => closeTab(path) },
    {
      id: 'close-others',
      label: t('Fechar as outras abas'),
      disabled: tabs.length < 2,
      run: () => {
        setTabs([path])
        if (focused !== path) void showDiff(path)
      }
    },
    {
      id: 'close-all',
      label: t('Fechar todas as abas'),
      run: () => {
        setTabs([])
        setFocused(null)
        setDiff(null)
      }
    },
    separator,
    { id: 'copy-path', label: t('Copiar o caminho'), icon: <Copy {...icon} />, run: () => copy(path, t('Caminho copiado')) }
  ]
  // O diff aberto acompanha o estado: depois de atualizar, mostra o conteúdo novo.
  useEffect(() => {
    if (focused && state.changes.some((c) => c.path === focused)) void showDiff(focused)
  }, [state])

  const unredacted = new Map(state.unredacted.map((u) => [u.file, u.variables]))
  const local = state.branches.filter((b) => !b.remote)
  const remote = state.branches.filter((b) => b.remote)

  const toggle = (path: string) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (!next.delete(path)) next.add(path)
      return next
    })

  const commit = () =>
    run(
      () => window.vvpost.commit(commitMessage, [...selected]),
      (out) => {
        setCommitMessage('')
        return out.state
      },
      (out) =>
        (out.commit ? t('Commit {commit} com {length} arquivo(s).', { commit: out.commit, length: out.committed.length }) : t('Sem commit: depois de redigir os segredos, os arquivos ficaram iguais ao último commit.')) +
        (out.redacted.length
          ? ` Segredos redigidos: ${out.redacted.map((r) => `${r.file} (${r.variables.join(', ')})`).join('; ')}.`
          : '')
    )

  const sync = (action: GitSyncAction, label: string) =>
    run(
      () => window.vvpost.sync(action),
      undefined,
      (s) =>
        action === 'pull' && s.operation === 'merge'
          ? t('O pull trouxe conflitos em {length} arquivo(s). Resolva cada um e conclua o merge.', { length: s.changes.filter((c) => c.kind === 'conflicted').length })
          : label
    )

  const conflicts = state.changes.filter((c) => c.kind === 'conflicted').length
  const resolve = (path: string, resolution: Parameters<typeof window.vvpost.resolveConflict>[1], label: string) =>
    run(
      () => window.vvpost.resolveConflict(path, resolution),
      (s) => {
        // Abre o próximo arquivo em conflito, se houver.
        const next = s.changes.find((c) => c.kind === 'conflicted')
        if (next) void showDiff(next.path)
        else setFocused(path)
        return s
      },
      label
    )

  // Menus de contexto: arquivos alterados, branches e (na paleta) as ações do cabeçalho.
  const ctx = useContextMenu()
  const dialog = usePromptDialog()
  const say = (text: string, tone: Message['tone'] = 'ok') => props.onMessage({ tone, text })
  const copy = (text: string, what: string) =>
    void navigator.clipboard.writeText(text).then(() => say(t('{what} na área de transferência.', { what })), () => say(t('Não deu para copiar.'), 'error'))
  const checkout = (name: string) => run(() => window.vvpost.checkoutBranch(name), undefined, t('Na branch {name}.', { name }))
  const branchFrom = async (from: string) => {
    const name = await dialog.prompt({
      title: t('Nova branch a partir de {from}', { from }),
      label: t('Nome da branch'),
      initial: 'feature/',
      confirmLabel: t('Criar'),
      validate: (v) => (state.branches.some((b) => b.name === v) ? t('Já existe uma branch com esse nome.') : /\s|\.\.|^[-/]|\/$/.test(v) ? t('Nome de branch inválido.') : undefined)
    })
    if (!name) return
    if (from !== state.branch && !(await checkout(from))) return
    await run(() => window.vvpost.createBranch(name), undefined, t('Branch {name} criada a partir de {from}.', { name, from }))
  }
  const discard = async (files: GitChange[]) => {
    const names = files.map((c) => c.path)
    const ok = await dialog.confirm({
      title: files.length === 1 ? t('Descartar as mudanças em {x1}?', { x1: names[0] }) : t('Descartar as mudanças em {length} arquivos?', { length: files.length }),
      message: t('{x1}Isso não dá para desfazer.', { x1: files.some((c) => c.kind === 'untracked' || c.kind === 'added') ? t('Arquivos novos são apagados. ') : '' }),
      confirmLabel: t('Descartar'),
      danger: true
    })
    if (ok) await run(() => window.vvpost.discardChanges(names), undefined, files.length === 1 ? t('Mudanças em {x1} descartadas.', { x1: names[0] }) : t('{length} arquivos voltaram ao último commit.', { length: files.length }))
  }

  const changeEntries = (c: GitChange): ContextMenuEntries => {
    const target = moduleFor(c.path)
    return [
      { id: 'diff', label: c.kind === 'conflicted' ? t('Resolver o conflito') : t('Ver o diff'), icon: <FileDiffIcon {...icon} />, run: () => void showDiff(c.path) },
      c.kind !== 'conflicted' && {
        id: 'toggle',
        label: selected.has(c.path) ? t('Tirar do commit') : t('Incluir no commit'),
        icon: selected.has(c.path) ? <Square {...icon} /> : <SquareCheck {...icon} />,
        run: () => toggle(c.path)
      },
      target && c.kind !== 'deleted' && { id: 'module', label: t('Abrir no {target}', { target }), run: () => void openInModule(c.path).then((err) => {
            if (err) say(err, 'error')
          }) },
      separator,
      { id: 'copy-path', label: t('Copiar o caminho'), icon: <Copy {...icon} />, shortcut: Shortcut.copy, run: () => copy(c.path, t('Caminho copiado')) },
      c.kind !== 'deleted' && {
        id: 'reveal',
        label: t('Revelar no explorador'),
        icon: <FolderOpen {...icon} />,
        shortcut: Shortcut.reveal,
        run: () => void window.vvpost.revealInFolder({ repoPath: c.path }).then((r) => {
            if (!r.ok) say(r.message, 'error')
          })
      },
      separator,
      c.kind !== 'conflicted' && { id: 'discard', label: t('Descartar as mudanças…'), icon: <RotateCcw {...icon} />, shortcut: Shortcut.remove, danger: true, disabled: busy, run: () => void discard([c]) }
    ]
  }
  const discardable = state.changes.filter((c) => c.kind !== 'conflicted')
  const listEntries = (): ContextMenuEntries => [
    { id: 'all', label: t('Incluir todos no commit'), icon: <SquareCheck {...icon} />, run: () => setSelected(new Set(discardable.map((c) => c.path))) },
    { id: 'none', label: t('Tirar todos do commit'), icon: <Square {...icon} />, run: () => setSelected(new Set()) },
    separator,
    { id: 'refresh', label: t('Atualizar'), run: props.onRefresh },
    discardable.length > 0 && { id: 'discard-all', label: t('Descartar todas as mudanças…'), icon: <RotateCcw {...icon} />, danger: true, disabled: busy, run: () => void discard(discardable) }
  ]
  const branchEntries = (b: { name: string; remote: boolean }): ContextMenuEntries => [
    { id: 'checkout', label: b.name === state.branch ? t('Branch atual') : t('Fazer checkout'), icon: b.name === state.branch ? <Check {...icon} /> : <GitBranch {...icon} />, disabled: busy || b.name === state.branch || state.operation !== null, run: () => void checkout(b.name) },
    { id: 'branch-from', label: t('Nova branch a partir desta…'), icon: <GitBranchPlus {...icon} />, disabled: busy || state.operation !== null, run: () => void branchFrom(b.name) },
    separator,
    { id: 'copy-name', label: t('Copiar o nome'), icon: <Copy {...icon} />, shortcut: Shortcut.copy, run: () => copy(b.name, t('Nome da branch copiado')) }
  ]
  useMenuCommands('Git', [
    { id: 'refresh', label: t('Atualizar o estado do Git'), run: props.onRefresh },
    { id: 'fetch', label: t('Fetch'), disabled: busy || state.remotes.length === 0, run: () => void sync('fetch', 'Remotos atualizados.') },
    { id: 'pull', label: 'Pull', disabled: busy || !state.upstream, run: () => void sync('pull', t('Pull concluído.')) },
    { id: 'push', label: 'Push', disabled: busy || state.remotes.length === 0 || state.head === null, run: () => void sync('push', t('Push concluído.')) },
    {
      id: 'install-hook',
      label: t('Conferir segredos também nos commits fora do app'),
      disabled: busy,
      run: () =>
        void run(
          () => window.vvpost.installCommitHook(),
          () => undefined,
          (r) =>
            r.status === 'unchanged'
              ? t('O hook de pre-commit do VVPost já está instalado.')
              : t('Hook de pre-commit {x1}: commits do terminal e da IDE passam pela mesma conferência de segredos.', { x1: r.status === 'installed' ? t('instalado') : t('atualizado') })
        )
    },
    { id: 'new-branch', label: t('Nova branch…'), icon: <GitBranchPlus {...icon} />, disabled: busy, run: () => void branchFrom(state.branch ?? state.head ?? 'HEAD') },
    { id: 'commit', label: t('Commit ({size})', { size: selected.size }), shortcut: Shortcut.run, disabled: busy || selected.size === 0 || !commitMessage.trim() || state.operation !== null, run: () => void commit() },
    focused && state.changes.some((c) => c.path === focused) && { id: 'discard', label: t('Descartar as mudanças em {focused}…', { focused }), danger: true, run: () => void discard(state.changes.filter((c) => c.path === focused && c.kind !== 'conflicted')) }
  ])

  if (!state.isRepo) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-sm">
        <RepoPicker dir={state.dir} busy={busy} run={run} />
        <div>{t('Esta pasta ainda não é um repositório Git.')}</div>
        <div className="flex gap-2">
          <button
            type="button"
            className={buttonClass}
            disabled={busy}
            onClick={() => void run(() => window.vvpost.initWorkspace(), undefined, t('Repositório criado.'))}
          >
            {t('Iniciar repositório')}
          </button>
          <button type="button" className={buttonClass} disabled={busy} onClick={props.onOpen}>
            {t('Abrir outra pasta…')}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2">
        <RepoPicker dir={state.dir} busy={busy} run={run} />
        <span className="mx-1 text-border" aria-hidden>|</span>
        {newBranch === null ? (
          <select
            aria-label="Branch"
            className={`${inputClass} py-1 font-mono`}
            disabled={busy}
            value={state.branch ?? ''}
            onChange={(e) => {
              if (e.target.value === '\0new') return setNewBranch('')
              const name = e.target.value
              void run(() => window.vvpost.checkoutBranch(name), undefined, t('Na branch {name}.', { name }))
            }}
          >
            {state.branch === null && <option value="">{t('HEAD destacado ({x})', { x: state.head ?? t('sem commits') })}</option>}
            {local.map((b) => (
              <option key={b.name} value={b.name}>
                {b.name}
              </option>
            ))}
            {remote.length > 0 && (
              <optgroup label={t('Remotas')}>
                {remote.map((b) => (
                  <option key={b.name} value={b.name}>
                    {b.name}
                  </option>
                ))}
              </optgroup>
            )}
            <option value={'\0new'}>{t('+ Nova branch…')}</option>
          </select>
        ) : (
          <form
            className="flex gap-1"
            onSubmit={(e) => {
              e.preventDefault()
              const name = newBranch
              void run(
                () => window.vvpost.createBranch(name),
                (s) => {
                  setNewBranch(null)
                  return s
                },
                `Branch ${name} criada.`
              )
            }}
          >
            <input
              autoFocus
              aria-label={t('Nome da nova branch')}
              className={`${inputClass} py-1 font-mono`}
              placeholder="feature/minha-branch"
              value={newBranch}
              onChange={(e) => setNewBranch(e.target.value)}
            />
            <button type="submit" className={buttonClass} disabled={busy || !newBranch.trim()}>
              {t('Criar')}
            </button>
            <button type="button" className={buttonClass} onClick={() => setNewBranch(null)}>
              {t('Cancelar')}
            </button>
          </form>
        )}
        {state.upstream && (
          <span className="font-mono text-xs text-muted" title={t('Rastreando {upstream}', { upstream: state.upstream })}>
            ↑{state.ahead} ↓{state.behind}
          </span>
        )}
        <div className="ml-auto flex gap-1.5">
          <button type="button" className={buttonClass} disabled={busy} onClick={props.onRefresh}>
            {t('Atualizar')}
          </button>
          <button
            type="button"
            className={buttonClass}
            disabled={busy || state.remotes.length === 0}
            onClick={() => void sync('fetch', 'Remotos atualizados.')}
          >
            {t('Fetch')}
          </button>
          <button
            type="button"
            className={buttonClass}
            disabled={busy || !state.upstream}
            onClick={() => void sync('pull', t('Pull concluído.'))}
          >
            Pull
          </button>
          <button
            type="button"
            className={buttonClass}
            disabled={busy || state.remotes.length === 0 || state.head === null}
            onClick={() => void sync('push', t('Push concluído.'))}
          >
            Push
          </button>
          <button type="button" className={buttonClass} disabled={busy} onClick={props.onOpen}>
            {t('Trocar pasta…')}
          </button>
        </div>
      </header>

      {state.secretsFileTracked && (
        <div role="alert" className="border-b border-danger/40 bg-danger/10 px-4 py-2 text-xs text-danger">
          {tr('{span} está versionado neste repositório: os valores já estão no histórico do Git. Tire o arquivo do Git e troque os segredos expostos.', { span: <span className="font-mono">.vvpost/secrets.local.json</span> })}
        </div>
      )}
      {state.operation === 'merge' && (
        <div
          role="region"
          aria-label={t('Merge em andamento')}
          className="flex flex-wrap items-center gap-3 border-b border-info/40 bg-info/10 px-4 py-2 text-xs text-info"
        >
          {conflicts > 0
            ? t('Merge em andamento: {conflicts} arquivo(s) em conflito. Abra cada um marcado com ! para resolver.', { conflicts })
            : t('Merge em andamento: todos os conflitos foram resolvidos.')}
          <span className="ml-auto" />
          <button
            type="button"
            className={buttonClass}
            disabled={busy || conflicts > 0}
            onClick={() =>
              void run(
                () => window.vvpost.finishMerge(),
                (out) => out.state,
                (out) => t('Merge concluído no commit {commit}.', { commit: out.commit })
              )
            }
          >
            {t('Concluir merge')}
          </button>
          <button
            type="button"
            className={buttonClass}
            disabled={busy}
            onClick={() =>
              void run(
                () => window.vvpost.abortMerge(),
                undefined,
                t('Merge abortado: a branch voltou a como estava antes do pull.')
              )
            }
          >
            {t('Abortar merge')}
          </button>
        </div>
      )}
      {state.operation && state.operation !== 'merge' && (
        <div className="border-b border-info/40 bg-info/10 px-4 py-2 text-xs text-info">
          {tr('Há um {operation} em andamento, começado fora do app. Resolva os conflitos aqui e termine no terminal ({span} ou {span2}).', { operation: state.operation, span: <span className="font-mono">git {state.operation} --continue</span>, span2: <span className="font-mono">--abort</span> })}
        </div>
      )}
      {state.missingSecrets.length > 0 && (
        <div className="flex items-center gap-3 border-b border-warning/40 bg-warning/10 px-4 py-2 text-xs text-warning">
          {t('{length} segredo(s) sem valor nesta máquina.', { length: state.missingSecrets.length })}
          <button type="button" className="inline-flex min-h-6 items-center underline" onClick={props.onWizard}>
            {t('Preencher agora')}
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <DockablePane
          as="section"
          id="git.changes"
          title={t('Mudanças ({length})', { length: state.changes.length })}
          dockLabel={t('a lista de mudanças')}
          label={t('Largura da lista de mudanças')}
          defaultSize={320}
          min={220}
          max={640}
          className="flex flex-col border-r border-border"
          aria-label={t('Mudanças do Git')}
        >
          <ul className="min-h-0 flex-1 overflow-auto px-2" aria-label={t('Mudanças')} {...ctx.bind(t('Mudanças'), listEntries)}>
            {state.changes.length === 0 && <li className="px-2 py-1 text-xs text-muted">{t('Nada para commitar.')}</li>}
            {state.changes.map((c) => {
              const k = KIND_LABEL[c.kind]
              const secrets = unredacted.get(c.path)
              return (
                <li
                  key={c.path}
                  {...ctx.bind(t('Arquivo {path}', { path: c.path }), () => changeEntries(c))}
                  className={`flex items-center gap-2 rounded px-2 py-1 text-xs ${
                    focused === c.path ? 'bg-border' : 'hover:bg-border/50'
                  }`}
                >
                  <input
                    type="checkbox"
                    aria-label={t('Incluir {path} no commit', { path: c.path })}
                    checked={selected.has(c.path)}
                    disabled={c.kind === 'conflicted'}
                    onChange={() => toggle(c.path)}
                  />
                  <button
                    type="button"
                    className="flex min-h-6 min-w-0 flex-1 items-center gap-2 text-left"
                    onClick={() => void showDiff(c.path)}
                    title={c.origPath ? `${c.origPath} → ${c.path}` : c.path}
                  >
                    <span className="truncate font-mono">{c.path}</span>
                    {secrets && (
                      <span
                        className="shrink-0 rounded border border-warning/40 px-1 text-warning"
                        title={t('Vão para o arquivo local no commit: {x1}', { x1: secrets.join(', ') })}
                      >
                        {t('redige {n}', { n: secrets.length })}
                      </span>
                    )}
                  </button>
                  <span className={`w-3 shrink-0 font-mono font-semibold ${k.color}`} title={k.title}>
                    {k.letter}
                  </span>
                </li>
              )
            })}
          </ul>
          <details className="border-t border-border">
            <summary className="cursor-pointer px-4 py-2 text-xs font-semibold tracking-wide text-muted uppercase">
              {t('Branches ({length})', { length: state.branches.length })}
            </summary>
            <ul className="max-h-40 overflow-auto px-2 pb-2" aria-label={t('Ramificações do repositório')}>
              {[...local, ...remote].map((b) => (
                <li key={b.name}>
                  <button
                    type="button"
                    className={`flex w-full items-center gap-2 rounded px-2 py-1 text-left font-mono text-xs ${
                      b.name === state.branch ? 'text-fg' : 'text-muted hover:bg-border/50 hover:text-fg'
                    }`}
                    aria-current={b.name === state.branch ? 'true' : undefined}
                    title={b.name === state.branch ? t('Branch atual') : t('Duplo clique faz checkout; botão direito para mais')}
                    onDoubleClick={() => b.name !== state.branch && !busy && void checkout(b.name)}
                    {...ctx.bind(`Branch ${b.name}`, () => branchEntries(b))}
                  >
                    <GitBranch size={12} aria-hidden className="shrink-0" />
                    <span className="truncate">{b.name}</span>
                    {b.remote && <span className="ml-auto font-sans text-faint">{t('remota')}</span>}
                    {b.name === state.branch && <Check size={12} aria-hidden className="ml-auto shrink-0 text-success" />}
                  </button>
                </li>
              ))}
            </ul>
          </details>
          <form
            className="flex flex-col gap-2 border-t border-border p-3"
            onSubmit={(e) => {
              e.preventDefault()
              void commit()
            }}
          >
            {state.operation && (
              <p className="text-xs text-muted">{t('Com um {operation} em andamento, o commit fica para depois.', { operation: state.operation })}</p>
            )}
            <textarea
              aria-label={t('Mensagem do commit')}
              className={`${inputClass} h-20 resize-none`}
              placeholder={t('Mensagem do commit')}
              value={commitMessage}
              onChange={(e) => setCommitMessage(e.target.value)}
            />
            <button
              type="submit"
              className={primaryClass}
              disabled={busy || selected.size === 0 || !commitMessage.trim() || state.operation !== null}
            >
              {t('Commit ({size})', { size: selected.size })}
            </button>
          </form>
        </DockablePane>
        <section className="flex min-w-0 flex-1 flex-col">
          {tabs.length > 0 && (
            <WorkspaceTabs
              label={t('Arquivos abertos')}
              idPrefix="git"
              tabs={tabs.map((tab) => {
                const k = KIND_LABEL[state.changes.find((c) => c.path === tab)?.kind ?? 'modified']
                return {
                  id: tab,
                  title: tab,
                  icon: (
                    <span aria-hidden className={`font-mono text-[11px] font-semibold ${k.color}`}>
                      {k.letter}
                    </span>
                  )
                }
              })}
              activeId={focused}
              onSelect={(tab) => void showDiff(tab)}
              onClose={closeTab}
              contextMenu={(tab) => tabEntries(tab.id)}
            />
          )}
          <div
            role={tabs.length > 0 && focused ? 'tabpanel' : undefined}
            id={focused ? `git-panel-${focused}` : undefined}
            aria-labelledby={tabs.length > 0 && focused ? `git-tab-${focused}` : undefined}
            className="flex min-h-0 flex-1 flex-col"
          >
            {focused && isConflicted(focused) ? (
              <>
                <div className="border-b border-border px-4 py-2 font-mono text-xs">{t('{focused} (em conflito)', { focused })}</div>
                <ConflictView
                  path={focused}
                  busy={busy}
                  onResolve={(r, label) => resolve(focused, r, label).then(() => undefined)}
                />
              </>
            ) : diff ? (
              <>
                <div className="border-b border-border px-4 py-2 font-mono text-xs">{diff.path}</div>
                <DiffView diff={diff} />
              </>
            ) : (
              <div className="flex flex-1 items-center justify-center text-sm text-muted">
                {t('Escolha um arquivo para ver o diff.')}
              </div>
            )}
          </div>
        </section>
      </div>
      {ctx.menu}
      {dialog.element}
    </div>
  )
}
