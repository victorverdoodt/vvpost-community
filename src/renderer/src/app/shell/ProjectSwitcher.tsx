import { useEffect, useRef } from 'react'
import { Boxes, ChevronDown, FolderPlus, Layers } from 'lucide-react'
import type { WorkspaceInfo } from '@shared/ipc'
import { menuHeader, separator, useContextMenu, usePromptDialog, useToast } from '../../design-system'
import { WORKSPACE_CHANGED } from '../../panels/useWorkspace'
import { subscribeAgentOpens } from '../../lib/mcp-activity'
import { t } from '../../i18n'
import { openDoc, type DocRef } from '../workspace/docs'

const SHOW_MENU = 'vvpost:project-menu'
const SHOW_NEW = 'vvpost:project-new'

/** A paleta abre o menu de projetos e o "Novo projeto no workspace". */
export const showProjectMenu = (): void => void window.dispatchEvent(new Event(SHOW_MENU))
export const showNewWorkspaceProject = (): void => void window.dispatchEvent(new Event(SHOW_NEW))

const OPEN_IN = 'vvpost:project-open-doc'
/** Troca de projeto (null: o Compartilhado) e abre o documento lá: a base herdada do Compartilhado, por exemplo. */
export const openDocInProject = (id: string | null, ref: DocRef): void =>
  void window.dispatchEvent(new CustomEvent<{ id: string | null; ref: DocRef }>(OPEN_IN, { detail: { id, ref } }))

const icon = { size: 14, strokeWidth: 1.75, 'aria-hidden': true } as const

/**
 * Seletor de projeto da barra superior (docs/git-workspace.md, Projetos): num workspace com
 * projetos, mostra o aberto e troca entre eles, o Compartilhado (a raiz, com o que todos herdam) e
 * "Novo projeto…". Sem projetos, só o "Novo projeto…" da paleta aparece.
 */
export function ProjectSwitcher(props: { workspace: WorkspaceInfo | null; onChanged: () => void }) {
  const ctx = useContextMenu()
  const dialog = usePromptDialog()
  const notify = useToast()
  const button = useRef<HTMLButtonElement>(null)
  const projects = props.workspace?.projects

  const done = (result: Awaited<ReturnType<typeof window.vvpost.switchProject>>, message: string) => {
    if (!result.ok) return notify(result.message, 'danger')
    props.onChanged()
    window.dispatchEvent(new Event(WORKSPACE_CHANGED))
    notify(message, 'success')
  }
  const create = async () => {
    if (!props.workspace) return notify(t('Abra um workspace antes de criar um projeto.'), 'warning')
    const name = await dialog.prompt({
      title: t('Novo projeto no workspace'),
      message: t('Uma subpasta com conectores, fluxos e docs próprios. Ambientes, segredos e o Compartilhado da raiz valem lá dentro.'),
      label: t('Nome do projeto'),
      confirmLabel: t('Criar')
    })
    if (name) done(await window.vvpost.createWorkspaceProject({ name }), t('Projeto "{name}" criado e aberto.', { name }))
  }
  const switchTo = async (id: string | null, name: string) => done(await window.vvpost.switchProject(id), t('Aberto: {name}.', { name }))

  const openMenu = () => {
    if (!projects) return void create()
    ctx.open(button.current ?? { x: 200, y: 44 }, t('Projetos do workspace'), [
      menuHeader(t('Projetos')),
      ...projects.list.map((p) => ({
        id: `project:${p.id}`,
        label: p.name,
        hint: p.id,
        icon: <Layers {...icon} />,
        checked: projects.current === p.id,
        run: () => void switchTo(p.id, p.name)
      })),
      separator,
      {
        id: 'project:shared',
        label: t('Compartilhado (raiz)'),
        hint: t('o que os projetos herdam'),
        icon: <Boxes {...icon} />,
        checked: projects.current === null,
        run: () => void switchTo(null, t('Compartilhado'))
      },
      separator,
      { id: 'project:new', label: t('Novo projeto…'), icon: <FolderPlus {...icon} />, run: () => void create() }
    ])
  }

  // O agente abriu um projeto pelo MCP (list_projects { open }): a janela troca junto, como se a pessoa escolhesse.
  const agentOpen = (id: string | null) => {
    // Sem projetos ainda (o agente acabou de criar o primeiro), a raiz já é o Compartilhado.
    if (!props.workspace || (projects ? projects.current === id : id === null)) return
    const name = id === null ? t('Compartilhado') : (projects?.list.find((p) => p.id === id)?.name ?? id)
    void window.vvpost.switchProject(id).then((result) => done(result, t('O agente abriu: {name}.', { name })))
  }
  const agentOpenRef = useRef(agentOpen)
  agentOpenRef.current = agentOpen
  useEffect(() => subscribeAgentOpens((id) => agentOpenRef.current(id)), [])

  const openRef = useRef(openMenu)
  openRef.current = openMenu
  const createRef = useRef(create)
  createRef.current = create
  // O documento a abrir depois da troca: o app remonta as abas com o projeto novo, então ele abre quando o seletor já
  // mostra o projeto pedido.
  const pending = useRef<{ id: string | null; ref: DocRef } | null>(null)
  const openIn = async ({ id, ref }: { id: string | null; ref: DocRef }) => {
    if (!projects || projects.current === id) return openDoc(ref)
    const name = id === null ? t('Compartilhado') : (projects.list.find((p) => p.id === id)?.name ?? id)
    pending.current = { id, ref }
    const result = await window.vvpost.switchProject(id)
    if (!result.ok) pending.current = null
    done(result, t('Aberto: {name}.', { name }))
  }
  const openInRef = useRef(openIn)
  openInRef.current = openIn
  useEffect(() => {
    const next = pending.current
    if (!next || projects?.current !== next.id) return
    pending.current = null
    const timer = setTimeout(() => openDoc(next.ref), 0)
    return () => clearTimeout(timer)
  }, [projects?.current])
  useEffect(() => {
    const menu = () => openRef.current()
    const make = () => void createRef.current()
    const openIn = (e: Event) => void openInRef.current((e as CustomEvent<{ id: string | null; ref: DocRef }>).detail)
    window.addEventListener(SHOW_MENU, menu)
    window.addEventListener(SHOW_NEW, make)
    window.addEventListener(OPEN_IN, openIn)
    return () => {
      window.removeEventListener(SHOW_MENU, menu)
      window.removeEventListener(SHOW_NEW, make)
      window.removeEventListener(OPEN_IN, openIn)
    }
  }, [])

  const current = projects && (projects.list.find((p) => p.id === projects.current)?.name ?? t('Compartilhado'))
  return (
    <>
      {current && (
        <button
          ref={button}
          type="button"
          onClick={openMenu}
          aria-label={t('Trocar de projeto')}
          aria-haspopup="menu"
          title={`${current}\n${t('{n} projeto no workspace · clique para trocar ou criar', { n: projects.list.length, plural: '{n} projetos no workspace · clique para trocar ou criar' })}`}
          className="flex h-7 max-w-72 min-w-0 shrink-0 items-center gap-1.5 rounded-[var(--radius-control)] border border-transparent px-2 text-xs hover:border-border hover:bg-elevated"
        >
          <Layers size={14} className="shrink-0 text-muted" aria-hidden />
          <span className="truncate">{current}</span>
          <ChevronDown size={13} className="shrink-0 text-faint" aria-hidden />
        </button>
      )}
      {ctx.menu}
      {dialog.element}
    </>
  )
}
