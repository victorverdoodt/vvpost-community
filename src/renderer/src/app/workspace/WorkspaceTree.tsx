import { useCallback, useEffect, useState } from 'react'
import { Boxes, ChevronDown, ChevronRight, CloudDownload, FolderGit2, FolderPlus, GitBranch, Layers, Link2, Plus } from 'lucide-react'
import type { ProjectGitRequest, ProjectGitView, WorkspaceGitView } from '@shared/ipc'
import { cx, usePromptDialog, useToast } from '../../design-system'
import { WORKSPACE_CHANGED } from '../../panels/useWorkspace'
import { t } from '../../i18n'
import { RepoPicker } from './RepoPicker'
import { GitHubAccount } from './GitHubAccount'

const icon = { size: 14, strokeWidth: 1.75, 'aria-hidden': true } as const
const COLLAPSED_KEY = 'vvpost.explorer.workspace-collapsed'

/** O que o Explorador mostra ao lado do nome: de onde vem o Git do projeto. */
export function gitLabel(v: ProjectGitView): string {
  if (v.id === '/') return v.state.repo ? t('Git: {name}', { name: v.state.name ?? '' }) : t('Git: nenhum')
  if (v.mode === 'conector') return t('Git: {repo} (conector)', { repo: v.git?.repo ?? '' })
  if (v.mode === 'proprio') return v.state.repo ? t('Git: {name} (próprio)', { name: v.state.name ?? '' }) : t('Git: próprio, ainda não iniciado')
  return v.state.repo ? t('Git: o da raiz') : t('Git: o da raiz (sem Git)')
}

/**
 * A árvore workspace → Compartilhado e projetos no topo do Explorador (docs/git-workspace.md, Fluxo no Explorador): o Git
 * de cada um e, no nó que não está pronto, o próximo passo como botão. Os botões chamam as mesmas operações do vvpost git
 * e do project_git do MCP. Clicar num projeto abre ele.
 */
export function WorkspaceTree() {
  const [view, setView] = useState<WorkspaceGitView | null>(null)
  const [current, setCurrent] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSED_KEY) === '1')
  const [picker, setPicker] = useState<{ project: string; mode: 'clone' | 'create' } | null>(null)
  const dialog = usePromptDialog()
  const notify = useToast()

  const load = useCallback(() => {
    // Uma leitura que falha (o Git ocupado, no Windows) mantém a árvore que já está na tela em vez de sumir com ela.
    void window.vvpost.projectGit({ op: 'status' }).then((r) => r.ok && setView(r.value as WorkspaceGitView))
    void window.vvpost.getWorkspaceInfo().then((info) => setCurrent(info?.projects?.current ?? null))
  }, [])
  // Clicar num projeto abre ele, como o seletor da barra superior.
  const open = async (id: string | null) => {
    if (id === current) return
    const r = await window.vvpost.switchProject(id)
    if (!r.ok) return notify(r.message, 'danger')
    setCurrent(id)
    window.dispatchEvent(new Event(WORKSPACE_CHANGED))
  }
  useEffect(() => {
    const handle = requestIdleCallback(load, { timeout: 3000 })
    for (const name of ['focus', WORKSPACE_CHANGED]) window.addEventListener(name, load)
    return () => {
      cancelIdleCallback(handle)
      for (const name of ['focus', WORKSPACE_CHANGED]) window.removeEventListener(name, load)
    }
  }, [load])

  const run = async (key: string, req: ProjectGitRequest, done: string) => {
    setBusy(key)
    try {
      const r = await window.vvpost.projectGit(req)
      if (!r.ok) return notify(r.message, 'danger')
      notify(done, 'success')
      window.dispatchEvent(new Event(WORKSPACE_CHANGED))
      load()
    } finally {
      setBusy(null)
    }
  }

  const init = async (v: ProjectGitView) => {
    if (v.id === '/') return run(`${v.id}:init`, { op: 'init', project: '/' }, t('Git iniciado na raiz do workspace.'))
    const pasta = await dialog.prompt({
      title: t('Iniciar Git em {name}', { name: v.name }),
      message: t('Um Git próprio para o código deste projeto, com o commit inicial do que já está lá. "." é a pasta do projeto; o Git da raiz passa a ignorar essa pasta.'),
      label: t('Pasta do Git, dentro do projeto'),
      initial: v.git?.pasta ?? '.',
      confirmLabel: t('Iniciar Git')
    })
    if (pasta !== null) await run(`${v.id}:init`, { op: 'init', project: v.id, pasta }, t('Git iniciado em {name}.', { name: v.name }))
  }

  const newProject = async () => {
    const name = await dialog.prompt({
      title: t('Criar projeto novo'),
      message: t('Uma subpasta com conectores, fluxos e docs próprios, que herda o Compartilhado. O Git dele é o da raiz; o nó do projeto oferece um Git próprio ou um do conector depois.'),
      label: t('Nome do projeto'),
      confirmLabel: t('Criar')
    })
    if (name) await run('new', { op: 'new', name }, t('Projeto "{name}" criado e aberto.', { name }))
  }

  const toggle = () => {
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSED_KEY, c ? '0' : '1')
      } catch {
        // sem armazenamento local: só não lembra
      }
      return !c
    })
  }

  if (!view) return null
  const nodes = [view.shared, ...view.projects]
  const steps = (v: ProjectGitView) => (
    <span className="flex shrink-0 items-center gap-0.5 opacity-80 group-hover:opacity-100">
      {v.next.includes('init') && <Step label={t('Iniciar Git')} icon={<GitBranch {...icon} />} busy={busy === `${v.id}:init`} onClick={() => void init(v)} />}
      {v.next.includes('connector') && <Step label={t('Escolher do conector')} icon={<CloudDownload {...icon} />} onClick={() => setPicker({ project: v.id, mode: 'clone' })} />}
      {v.next.includes('create') && <Step label={t('Criar no GitHub')} icon={<Plus {...icon} />} onClick={() => setPicker({ project: v.id, mode: 'create' })} />}
      {v.next.includes('link') && v.mode === 'raiz' && v.id !== '/' && <Step label={t('Git próprio')} icon={<FolderGit2 {...icon} />} busy={busy === `${v.id}:init`} onClick={() => void init(v)} />}
      {v.next.includes('link') && v.mode !== 'raiz' && <Step label={t('Ligar ao GitHub')} icon={<Link2 {...icon} />} onClick={() => setPicker({ project: v.id, mode: 'create' })} />}
    </span>
  )

  return (
    <div role="group" aria-label={t('Workspace')}>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={!collapsed}
        className="flex h-7 w-full items-center gap-1 px-1 text-[11px] font-medium tracking-wide text-faint uppercase hover:text-fg"
      >
        {collapsed ? <ChevronRight size={12} aria-hidden /> : <ChevronDown size={12} aria-hidden />}
        <span className="flex-1 text-left">{t('Workspace')}</span>
        <span className="font-normal tabular-nums">{view.projects.length}</span>
      </button>
      {!collapsed && (
        <div role="group" aria-label={t('Projetos do workspace')} className="flex flex-col pb-1">
          <GitHubAccount compact onChange={load} />
          {nodes.map((v) => (
            <div
              key={v.id}
              role="treeitem"
              aria-level={v.id === '/' ? 1 : 2}
              aria-selected={(v.id === '/' ? null : v.id) === current}
              className={cx(
                'group flex flex-col rounded-[var(--radius-control)] py-0.5 pr-1 text-xs',
                (v.id === '/' ? null : v.id) === current ? 'bg-accent/15 text-fg' : 'text-muted hover:bg-border/50 hover:text-fg'
              )}
              style={{ paddingLeft: v.id === '/' ? 8 : 20 }}
            >
              <button
                type="button"
                onClick={() => void open(v.id === '/' ? null : v.id)}
                title={`${gitLabel(v)}${v.state.branch ? ` · ${v.state.branch}` : ''}${v.state.remote ? ` · ${v.state.remote}` : ''}${v.state.changes ? ` · ${t('{n} alterado(s)', { n: v.state.changes })}` : ''}`}
                className="flex h-6 min-w-0 items-center gap-1.5 text-left focus-visible:outline-2 focus-visible:outline-accent"
              >
                <span className="shrink-0">{v.id === '/' ? <Boxes {...icon} /> : <Layers {...icon} />}</span>
                <span className="min-w-0 truncate">{v.id === '/' ? t('Compartilhado') : v.name}</span>
              </button>
              {/* Segunda linha: de onde vem o Git e o próximo passo, para o nome não disputar espaço com os botões. */}
              <div className="flex min-w-0 items-center gap-1 pl-5">
                <span className="min-w-0 flex-1 truncate text-[10px] text-faint">{gitLabel(v)}</span>
                {steps(v)}
              </div>
            </div>
          ))}
          <button
            type="button"
            onClick={() => void newProject()}
            className="flex h-7 items-center gap-1.5 rounded-[var(--radius-control)] pl-5 text-left text-[11px] text-faint hover:bg-elevated hover:text-fg"
          >
            <FolderPlus {...icon} />
            {t('Criar projeto novo…')}
          </button>
        </div>
      )}
      {picker && (
        <RepoPicker
          mode={picker.mode}
          project={picker.project}
          projectName={nodes.find((n) => n.id === picker.project)?.name ?? picker.project}
          onClose={() => setPicker(null)}
          onRun={async (req, done) => {
            setPicker(null)
            await run(`${picker.project}:${req.op}`, req, done)
          }}
        />
      )}
      {dialog.element}
    </div>
  )
}

function Step(props: { label: string; icon: React.ReactNode; onClick: () => void; busy?: boolean }) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      disabled={props.busy}
      title={props.label}
      aria-label={props.label}
      className="flex h-5 w-5 items-center justify-center rounded-[var(--radius-control)] border border-border text-muted hover:border-accent hover:text-fg disabled:opacity-50"
    >
      {props.icon}
    </button>
  )
}
