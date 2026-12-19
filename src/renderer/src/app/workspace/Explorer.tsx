import { projectSkillFile } from '@shared/project-skill'
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { ArrowRightLeft, BookOpen, Boxes, ChevronDown, ChevronRight, Circle, Database, FlaskConical, FolderOpen, KeyRound, Network, Palette, Plus, RefreshCw, ScrollText, Search, Shapes, TriangleAlert, Workflow } from 'lucide-react'
import type { CatalogConnector, CodeChanges, DocsFileList, FlowCatalog } from '@shared/ipc'
import { languageName, normalizeLanguage, sameLanguage } from '@vvpost/core/docs/languages'
import { groupTranslations, preferredFile, type TranslatedFile } from './explorer-translations'
import { attachPlugins, byInheritance, pluginsMatch, unusedShared } from './explorer-tree'
import { databaseConnectors, queryTree, type QueryTreeNode } from './databases'
import { createDatabase } from './new-database'
import { Button, cx, IconButton, MethodBadge, useContextMenu, usePromptDialog, useToast } from '../../design-system'
import { navigate } from '../../lib/navigate'
import { openFlowAsRequest } from '../../lib/flow-view'
import { openInQuickRequest } from '../../lib/open-request'
import { tabSource } from '../../lib/shell-tabs'
import { WORKSPACE_CHANGED, type useWorkspace } from '../../panels/useWorkspace'
import { closeDocTab, FILES_CHANGED, openDoc, type DocRef } from './docs'
import { onConvertRequest } from './convert-request'
import { showNewItem, showNewItemStep } from './NewItem'
import {
  connectorMenu,
  databaseMenu,
  endpointMenu,
  queryFolderMenu,
  environmentMenu,
  fileMenu,
  flowMenu,
  queryMenu,
  scenarioMenu,
  sectionMenu,
  type ExplorerMenuDeps,
  type ExplorerSection,
  type SectionMenuContext
} from './explorer-menus'
import { locale, t } from '../../i18n'
import { Row } from './explorer-row'
import { WorkspaceTree } from './WorkspaceTree'
import { useCodeTree } from './explorer-code'
import { changesByGroup } from './explorer-status'
import { PluginDocRows, PluginSectionBody, PluginSections, pluginDocCount, usePluginDocs, usePluginExplorer, usePluginMenus } from './explorer-plugins'

const icon = { size: 14, strokeWidth: 1.75, 'aria-hidden': true } as const

type Section = ExplorerSection
const SECTIONS_KEY = 'vvpost.explorer.collapsed'

function rememberedCollapsed(): Set<Section> {
  try {
    return new Set(JSON.parse(localStorage.getItem(SECTIONS_KEY) ?? '[]') as Section[])
  } catch {
    return new Set()
  }
}

/**
 * "Converter para fluxos" (vvpost migrate): mostra a prévia, pede confirmação e grava tudo de uma
 * vez. Devolve o aviso para o toast.
 */
async function convertToFlows(confirm: ReturnType<typeof usePromptDialog>['confirm']): Promise<{ message: string; tone: 'success' | 'warning' | 'danger' } | null> {
  const preview = await window.vvpost.migrateProject(true)
  if (!preview.ok) return { message: preview.message, tone: 'danger' }
  const plan = preview.value
  const schemas = plan?.schemas ?? []
  if (!plan || (!plan.converted.length && !schemas.length)) {
    const why = plan?.skipped.map((s) => `${s.id}: ${s.reason}`).join('; ')
    return { message: `Nada a converter${why ? ` (${why})` : ''}.`, tone: 'warning' }
  }
  const skipped = plan.skipped.length ? t(' Ficam como estão: {x1}.', { x1: plan.skipped.map((s) => `${s.id} (${s.reason})`).join(', ') }) : ''
  const parts = [
    ...(plan.converted.length
      ? [t('{length} conector(es) viram fluxos-base, um arquivo por requisição em flows/<conector>/: {x2}. As requisições, a herança e a documentação continuam iguais.', { length: plan.converted.length, x2: plan.converted.join(', ') })]
      : []),
    ...(schemas.length
      ? [t('{length} schema(s) copiado(s) em vários endpoints viram compartilhados em schemas/ ({x2}): editar um muda todos os usos.', { length: schemas.length, x2: schemas.map((s) => s.name).join(', ') })]
      : [])
  ]
  const ok = await confirm({
    title: t('Converter para fluxos'),
    message: `${parts.join(' ')}${skipped}`,
    confirmLabel: t('Converter')
  })
  if (!ok) return null
  const done = await window.vvpost.migrateProject(false)
  if (!done.ok) return { message: done.message, tone: 'danger' }
  if (done.value?.errors.length) return { message: t('Nada foi gravado: {errors}', { errors: done.value.errors.join('; ') }), tone: 'danger' }
  const summary = [
    ...(plan.converted.length ? [t('{length} conector(es) convertido(s) em fluxos', { length: plan.converted.length })] : []),
    ...(schemas.length ? [t('{n} schema(s) compartilhado(s)', { n: schemas.length })] : [])
  ]
  return { message: `${summary.join(t(' e '))}.`, tone: 'success' }
}

const CONVERT_LATER_KEY = 'vvpost.explorer.convertLater'

/** As pastas em que a pessoa deixou o "Converter para fluxos" para depois. */
function convertLater(key = CONVERT_LATER_KEY): string[] {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '[]') as string[]
  } catch {
    return []
  }
}

/**
 * "Converter para .obk" (vvpost migrate --obk): mostra quantos arquivos trocam, pede confirmação e troca cada JSON
 * conferido pelo par em Open Backend. Devolve o aviso para o toast.
 */
async function convertToObk(confirm: ReturnType<typeof usePromptDialog>['confirm']): Promise<{ message: string; tone: 'success' | 'warning' | 'danger' } | null> {
  const preview = await window.vvpost.migrateProjectObk(true)
  if (!preview.ok) return { message: preview.message, tone: 'danger' }
  const { converted, skipped } = preview.value
  if (!converted.length) return { message: t('Nenhum arquivo em JSON para converter.'), tone: 'warning' }
  const stay = skipped.length ? t(' Ficam em JSON: {x1}.', { x1: skipped.map((s) => `${s.file} (${s.reason})`).join(', ') }) : ''
  const ok = await confirm({
    title: t('Converter para .obk'),
    message:
      t('{n} arquivo(s) do projeto trocam o JSON pelo Open Backend (.obk), no mesmo lugar e com o mesmo conteúdo: o diff fica linha a linha e a IA lê com menos tokens. Cada um só troca depois de conferido; o Git mostra a troca para revisar antes do commit.', { n: converted.length }) +
      stay,
    confirmLabel: t('Converter')
  })
  if (!ok) return null
  const done = await window.vvpost.migrateProjectObk(false)
  if (!done.ok) return { message: done.message, tone: 'danger' }
  return { message: t('{n} arquivo(s) convertido(s) para .obk.', { n: done.value.converted.length }), tone: 'success' }
}

/**
 * Explorador do projeto, à esquerda das abas (como num editor de código): conectores pela herança
 * (cada base com os que herdam dela, os endpoints e os cenários), fluxos, ambientes, documentos
 * .md e diagramas .mmd. Cada item abre numa aba com o editor do tipo dele; o botão Novo abre o
 * modal de criar.
 */
export default function Explorer(props: {
  ws: ReturnType<typeof useWorkspace>
  /** Nova requisição no Quick Request (o mesmo do modal Novo). */
  onNewRequest?: () => void
  activeKey: string | null
  activeDoc: DocRef | null
  activeFlowId: string | null
  /** Grip e botão de mover do cabeçalho (o shell decide onde o explorador fica). */
  dock?: ReactNode
  /** Menu do cabeçalho (mover para outro lado). */
  headerMenu?: { onContextMenu: (e: MouseEvent<HTMLElement>) => void }
}) {
  const ws = props.ws
  const [flows, setFlows] = useState<FlowCatalog['flows']>([])
  const [files, setFiles] = useState<Partial<DocsFileList> & { markdown: string[]; diagrams: string[] }>({ markdown: [], diagrams: [] })
  const [changes, setChanges] = useState<CodeChanges>({ project: [], code: [] })
  const [collapsed, setCollapsed] = useState(rememberedCollapsed)
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  // Bases com conectores que herdam delas começam abertas; aqui ficam as que a pessoa fechou.
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set())
  const [later, setLater] = useState(() => convertLater())
  const [filter, setFilter] = useState('')
  const [converting, setConverting] = useState(false)
  const dialog = usePromptDialog()
  const notify = useToast()
  const ctx = useContextMenu()
  const pluginDocsAll = usePluginDocs(ws.selection.environmentId)
  const pluginExplorer = usePluginExplorer(ws.selection.environmentId)
  const pluginMenu = usePluginMenus(ws.selection.environmentId)
  const code = useCodeTree({ dialog, notify })

  const loadFiles = useCallback(() => {
    void window.vvpost.listFlows().then((r) => setFlows(r.ok && r.value ? r.value.flows : []))
    void window.vvpost.docsFiles().then((r) => setFiles(r.ok ? r.value : { markdown: [], diagrams: [] }))
    void window.vvpost.codeFiles({ op: 'changes' }).then((r) => setChanges(r.ok ? r.value : { project: [], code: [] }))
  }, [])
  // Lê depois do primeiro paint e de novo quando a janela volta ao foco ou um arquivo muda.
  useEffect(() => {
    const handle = requestIdleCallback(loadFiles, { timeout: 2000 })
    for (const name of ['focus', WORKSPACE_CHANGED, FILES_CHANGED]) window.addEventListener(name, loadFiles)
    return () => {
      cancelIdleCallback(handle)
      for (const name of ['focus', WORKSPACE_CHANGED, FILES_CHANGED]) window.removeEventListener(name, loadFiles)
    }
  }, [loadFiles])

  const toggleSection = (s: Section) =>
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(s)) next.delete(s)
      else next.add(s)
      try {
        localStorage.setItem(SECTIONS_KEY, JSON.stringify([...next]))
      } catch {
        // sem armazenamento local: só não lembra
      }
      return next
    })
  const flip = (set: typeof setExpanded) => (id: string) =>
    set((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const toggle = flip(setExpanded)
  const toggleBase = flip(setClosed)

  const q = filter.trim().toLowerCase()
  const hit = (...texts: (string | undefined)[]) => !q || texts.some((text) => text?.toLowerCase().includes(q))
  // O plugin de uma página com conector fica debaixo dele, numa árvore só: a seção (a esteira do VVBuilder) e as páginas só
  // leitura. Sem o conector no workspace, a seção fica solta (com o aviso) e as páginas em Documentos.
  const plugins = useMemo(
    () => attachPlugins(new Set((ws.workspace?.connectors ?? []).map((c) => c.id)), pluginExplorer.sections, pluginDocsAll),
    [ws.workspace, pluginExplorer.sections, pluginDocsAll]
  )
  const pluginDocs = plugins.docs
  // Os bancos (baseUrl postgres://, consultas do driver) ficam na seção Bancos de dados, fora dos conectores.
  const isDb = useMemo(() => new Set(databaseConnectors(ws.workspace?.connectors ?? []).map((c) => c.id)), [ws.workspace])
  const databases = useMemo(
    () =>
      (ws.workspace?.connectors ?? []).flatMap((c) => {
        if (!isDb.has(c.id)) return []
        const queries = c.endpoints.filter((e) => hit(c.name, c.id, e.name, e.id, e.sqlFile))
        return hit(c.name, c.id) || queries.length ? [{ ...c, endpoints: queries }] : []
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ws.workspace, isDb, q]
  )
  const connectors = useMemo(
    () =>
      (ws.workspace?.connectors ?? []).flatMap((c) => {
        if (isDb.has(c.id)) return []
        const endpoints = c.endpoints.filter((e) => hit(c.name, c.id, e.name, e.path, ...e.scenarios.map((s) => s.name)))
        const byPlugin = pluginsMatch(plugins.byConnector.get(c.id), q)
        return hit(c.name, c.id) || byPlugin || endpoints.length ? [{ ...c, endpoints: hit(c.name, c.id) ? c.endpoints : endpoints }] : []
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ws.workspace, isDb, q, plugins]
  )
  // Do Compartilhado (e do catálogo da organização), só o que algum conector do projeto herda; o resto fica atrás de um clique.
  const [showUnused, setShowUnused] = useState(false)
  const unused = useMemo(() => unusedShared(ws.workspace?.connectors ?? []), [ws.workspace])
  const visible = useMemo(
    () => (showUnused || q ? connectors : connectors.filter((c) => !unused.has(c.id))),
    [connectors, unused, showUnused, q]
  )
  const tree = useMemo(() => byInheritance(visible), [visible])
  const doc = props.activeDoc
  // Com filtro, tudo que bate fica aberto.
  const isOpen = (id: string) => !!q || expanded.has(id)
  const isBaseOpen = (id: string) => !!q || !closed.has(id)

  const changed_ = useMemo(() => {
    const contract = new Set<string>([...(ws.workspace?.flowFiles ?? []), ...(ws.workspace?.connectors ?? []).flatMap((c) => (c.file ? [c.file] : []))])
    return changesByGroup(changes, contract)
  }, [changes, ws.workspace])
  /** O estado do grupo no cabeçalho: arquivos com mudança não commitada e problemas (com o porquê no title). */
  const groupStatus = (s: Section, problems?: { n: number; title: string }): ReactNode => {
    const changed = changed_[s] ?? 0
    return (
      <>
        {changed > 0 && (
          <span className="flex items-center gap-0.5 font-normal normal-case tracking-normal text-accent tabular-nums" title={t('{n} arquivo(s) com mudança não commitada', { n: changed })}>
            <Circle size={6} fill="currentColor" aria-hidden />
            {changed}
            <span className="sr-only">{t('com mudança não commitada')}</span>
          </span>
        )}
        {problems && problems.n > 0 && (
          <span className="flex items-center gap-0.5 font-normal normal-case tracking-normal text-warning tabular-nums" title={problems.title}>
            <TriangleAlert size={10} aria-hidden />
            {problems.n}
            <span className="sr-only">{problems.title}</span>
          </span>
        )}
      </>
    )
  }
  const section = (s: Section, label: string, count: number, children: ReactNode, extra: Partial<SectionMenuContext> = {}, problems?: { n: number; title: string }) => (
    <div role="group" aria-label={label}>
      <button
        type="button"
        {...ctx.bind(label, () =>
          sectionMenu(s, { collapsed: collapsed.has(s), toggle: () => toggleSection(s), reload: reloadAll, ...extra }, deps)
        )}
        onClick={() => toggleSection(s)}
        aria-expanded={!collapsed.has(s)}
        className="flex h-7 w-full items-center gap-1 px-1 text-[11px] font-medium tracking-wide text-faint uppercase hover:text-fg"
      >
        {collapsed.has(s) ? <ChevronRight size={12} aria-hidden /> : <ChevronDown size={12} aria-hidden />}
        <span className="flex-1 text-left">{label}</span>
        {groupStatus(s, problems)}
        <span className="ml-1 font-normal tabular-nums">{count}</span>
      </button>
      {!collapsed.has(s) && <div className="flex flex-col pb-1">{children}</div>}
    </div>
  )

  // A paleta converte mesmo com a faixa dispensada; o convert de cada render fica no ref.
  const convertRef = useRef<() => Promise<void>>(async () => {})
  const ready = !!ws.workspace
  useEffect(() => (ready ? onConvertRequest(() => void convertRef.current()) : undefined), [ready])

  // O catálogo chega depois do primeiro paint (e demora segundos numa máquina lenta): até lá, carregando,
  // e não "Nenhum workspace aberto" com o botão de abrir outro.
  if (!ws.result) {
    return (
      <aside aria-label={t('Explorador do projeto')} aria-busy="true" className="flex h-full w-full flex-col gap-3 bg-panel p-3 text-xs">
        <p role="status" className="text-muted">
          {t('Carregando o workspace…')}
        </p>
      </aside>
    )
  }

  if (!ws.workspace) {
    return (
      <aside aria-label={t('Explorador do projeto')} className="flex h-full w-full flex-col gap-3 bg-panel p-3 text-xs">
        <p className="text-muted">{t('Nenhum workspace aberto.')}</p>
        <Button size="sm" icon={<FolderOpen size={14} aria-hidden />} onClick={ws.open}>
          {t('Abrir workspace…')}
        </Button>
      </aside>
    )
  }

  // As traduções (guia.en.md) ficam dentro da página nativa; o filtro acha pela tradução também.
  const hitGroup = (g: TranslatedFile) => hit(g.file, ...g.translations.map((tr) => tr.file))
  const skills = files.markdown.filter(file => projectSkillFile.test(file) && hit(file))
  const md = groupTranslations(files.markdown.filter(file => !projectSkillFile.test(file))).filter(hitGroup)
  const artifacts = (files.artifacts ?? []).filter(f=>hit(f))
  const mmd = groupTranslations(files.diagrams).filter(hitGroup)
  const tokens = (files.brand ?? []).filter((f) => hit(f))
  // Fluxos-base e de requisição aparecem em Conectores, pela herança.
  const compiled = new Set(ws.workspace.flowFiles ?? [])
  const flowList = flows.filter((f) => !compiled.has(f.file) && hit(f.flow.name, f.file))
  const legacy = later.includes(ws.workspace.dir) ? 0 : (ws.workspace.legacy ?? 0)
  const postpone = () => {
    const next = [...later, ws.workspace!.dir]
    setLater(next)
    try {
      localStorage.setItem(CONVERT_LATER_KEY, JSON.stringify(next))
    } catch {
      // sem armazenamento local: volta na próxima vez
    }
  }
  // Os arquivos em JSON não abrem mais (o projeto é só .obk): a conversão aparece sempre, sem "Agora não".
  const jsonFiles = ws.workspace.jsonFiles ?? 0
  const convertObk = async () => {
    setConverting(true)
    try {
      const outcome = await convertToObk(dialog.confirm)
      if (outcome) notify(outcome.message, outcome.tone)
      if (outcome?.tone === 'success') {
        ws.reload()
        loadFiles()
        window.dispatchEvent(new Event(FILES_CHANGED))
      }
    } finally {
      setConverting(false)
    }
  }
  const convert = async () => {
    setConverting(true)
    try {
      const outcome = await convertToFlows(dialog.confirm)
      if (outcome) notify(outcome.message, outcome.tone)
      if (outcome?.tone === 'success') {
        ws.reload()
        loadFiles()
        window.dispatchEvent(new Event(FILES_CHANGED))
      }
    } finally {
      setConverting(false)
    }
  }

  // Um fluxo de um nó abre na visão Simples (Quick Request), a menos que já esteja aberto no canvas.
  const openFlow = ({ file, flow, version }: FlowCatalog['flows'][number]) => {
    const inCanvas = tabSource('flows')?.tabs.some((tab) => tab.id === flow.id)
    if (inCanvas || !openFlowAsRequest(flow, { file, version }, 'explorer')) navigate({ module: 'flows', flowId: flow.id })
  }

  convertRef.current = convert

  const reloadAll = () => {
    ws.reload()
    loadFiles()
  }
  const fileRef = (file: string): DocRef => (/\.mmd$/i.test(file) ? { kind: 'diagram', file } : { kind: 'markdown', file })
  const afterFileChange = () => {
    loadFiles()
    window.dispatchEvent(new Event(FILES_CHANGED))
  }

  const newLog = async () => {
    const name = await dialog.prompt({
      title:t('Novo stream de logs'),label:t('Identificador'),initial:'api',confirmLabel:t('Avançar'),
      validate:v=>/^[a-z0-9][a-z0-9_-]{0,59}$/.test(v)&&!ws.workspace?.connectors.some(c=>c.id==='logs.'+v)?undefined:t('Identificador inválido ou já usado')
    })
    if(!name)return
    const target=/^(https?|wss?):\/\/([a-zA-Z0-9._:{}-]+)(\/[^\s#\\]*)$/
    const url=await dialog.prompt({
      title:t('Novo stream de logs'),label:t('URL do stream'),initial:'https://{{LOG_HOST}}/logs',
      message:t('HTTP ou HTTPS para SSE, WS ou WSS para WebSocket. Use variáveis de ambiente e configure a autenticação no conector.'),
      confirmLabel:t('Criar'),validate:v=>target.test(v)&&!/[?&](?:[^&=]*(?:token|password|key|secret|signature))=(?!\{\{)/i.test(v)?undefined:t('Use uma URL com caminho, sem credenciais.')
    })
    if(!url)return
    const [,scheme,host,path]=target.exec(url)!
    const endpointId=scheme!.startsWith('ws')?'logs-ws':'logs-sse'
    const connectorId='logs.'+name
    const connector={id:connectorId,name,version:'1.0.0',config:{baseUrl:scheme!.replace(/^ws/,'http')+'://'+host},endpoints:[{id:endpointId,name,method:'GET' as const,path:path!}]}
    const result=await window.vvpost.editProject([{op:'upsertConnector',connector,file:'connectors/'+connectorId+'.connector.obk'}])
    if(!result.ok)return notify(result.message,'danger')
    afterFileChange()
    window.dispatchEvent(new Event(WORKSPACE_CHANGED))
    setExpanded(previous => new Set(previous).add(connectorId))
    openDoc({kind:'logs',connectorId,endpointId})
  }
  const newSkill = async () => {
    const name = await dialog.prompt({
      title: t('Nova skill'), label: t('Identificador'), initial: 'review',
      message: t('Use letras minúsculas, números, hífen ou sublinhado.'), confirmLabel: t('Criar'),
      validate: v => /^[a-z0-9][a-z0-9_-]{0,79}(?:\.md)?$/.test(v) ? undefined : t('Identificador inválido')
    })
    if (!name) return
    const id = name.replace(/\.md$/, '')
    const file = 'docs/skills/' + id + '.md'
    const text = '# ' + id + '\n\n## ' + t('Quando usar') + '\n\n## ' + t('Instruções da skill') + '\n\n## ' + t('Resultado esperado') + '\n'
    const result = await window.vvpost.saveMarkdownFile({ file, text, create: true })
    if (!result.ok) return notify(result.message, 'danger')
    afterFileChange()
    openDoc(fileRef(file))
  }

  const newArtifact = async () => {
    const name = await dialog.prompt({
      title: t('Novo artefato'),label: t('Identificador'),message:t('Use letras minúsculas, números, hífen ou sublinhado.'),initial:'dashboard',confirmLabel:t('Criar'),
      validate:v=>/^[a-z0-9][a-z0-9_-]{0,79}$/.test(v)?undefined:t('Identificador inválido')
    })
    if(!name)return
    const file='docs/artifacts/'+name+'.html'
    const text='<!doctype html>\n<meta charset="utf-8">\n<style>body{font:16px system-ui;color:var(--vvpost-fg);padding:2rem}</style>\n<h1>'+name+'</h1>\n<script type="application/json" id="vvpost-sources">{}</script>\n<main></main>\n<script>document.querySelector("main").textContent=JSON.stringify(vvpost.data)</script>\n'
    const result=await window.vvpost.artifact({file,save:{text}})
    if(!result.ok)return notify(result.message,'danger')
    afterFileChange()
    openDoc({kind:'artifact',file})
  }

  const deps: ExplorerMenuDeps = {
    navigate,
    openQuick: openInQuickRequest,
    copy: (text, what) => void navigator.clipboard.writeText(text).then(() => notify(t('{what} na área de transferência.', { what }), 'success')),
    reveal: (path) => void window.vvpost.revealInFolder({ workspacePath: path }).then((r) => !r.ok && notify(r.message, 'danger')),
    remove: async ({ title, message, ops, done }) => {
      if (!(await dialog.confirm({ title, message, confirmLabel: t('Excluir'), danger: true }))) return
      const r = await window.vvpost.editProject(ops)
      if (!r.ok) return notify(r.message, 'danger')
      notify(done, 'success')
      ws.reload()
      loadFiles()
      window.dispatchEvent(new Event(FILES_CHANGED))
    },
    renameFile: async (file) => {
      const ext = file.slice(file.lastIndexOf('.'))
      const to = await dialog.prompt({
        title: t('Renomear'),
        message: t('O caminho é relativo ao workspace; mudar a pasta move o arquivo. Os {{> include}} que apontam para o nome antigo não mudam.'),
        label: t('Novo caminho'),
        initial: file,
        confirmLabel: t('Renomear'),
        validate: (v) => (v.toLowerCase().endsWith(ext.toLowerCase()) ? undefined : t('O nome precisa terminar em {ext}.', { ext }))
      })
      if (!to || to === file) return
      const r = await window.vvpost.renameDocsFile({ from: file, to })
      if (!r.ok) return notify(r.message, 'danger')
      closeDocTab(fileRef(file))
      notify(t('Renomeado para {file}.', { file: r.value.file }), 'success')
      afterFileChange()
    },
    translateFile: async (file) => {
      const native = files.language ?? 'pt-BR'
      const existing = [...files.markdown, ...files.diagrams]
      const name = file.slice(file.lastIndexOf('/') + 1)
      const lang = await dialog.prompt({
        title: t('Traduzir {name}', { name }),
        message: t('Cria a tradução ao lado, com o texto original para traduzir no lugar. O código do idioma vai no nome (guia.en.md); a página original continua sendo a do idioma nativo ({native}).', { native: languageName(native) }),
        label: t('Idioma (código: en, pt-BR, es...)'),
        initial: sameLanguage(locale(), native) ? (sameLanguage(native, 'en') ? 'pt-BR' : 'en') : locale(),
        confirmLabel: t('Criar tradução'),
        validate: (v) => {
          const code = normalizeLanguage(v)
          if (!code) return t('Use um código de idioma: en, pt-BR, es...')
          if (sameLanguage(code, native)) return t('{lang} é o idioma nativo do projeto.', { lang: languageName(code) })
          const dot = file.lastIndexOf('.')
          if (existing.includes(`${file.slice(0, dot)}.${code}${file.slice(dot)}`)) return t('Essa tradução já existe.')
          return undefined
        }
      })
      if (!lang) return
      const r = await window.vvpost.translateDocsFile(file, lang)
      if (!r.ok) return notify(r.message, 'danger')
      notify(t('Tradução criada em {file}. Traduza o texto e marque como em dia.', { file: r.value.file }), 'success')
      afterFileChange()
      openDoc(fileRef(r.value.file))
    },
    removeFile: async (file) => {
      const ok = await dialog.confirm({
        title: t('Excluir {x1}?', { x1: file.slice(file.lastIndexOf('/') + 1) }),
        message: t('O arquivo {file} é apagado do workspace. Dá para recuperar pelo Git.', { file }),
        confirmLabel: t('Excluir'),
        danger: true
      })
      if (!ok) return
      const r = await window.vvpost.deleteDocsFile(file)
      if (!r.ok) return notify(r.message, 'danger')
      closeDocTab(fileRef(file))
      notify(t('{file} excluído.', { file }), 'success')
      afterFileChange()
    },
    create: (kind) => {
      switch (kind) {
        case 'request':
          return props.onNewRequest ? props.onNewRequest() : showNewItem()
        case 'connector':
          return openDoc({ kind: 'connector', connectorId: null })
        case 'diagram':
          return openDoc({ kind: 'diagram', file: null })
        case 'query':
          return openDoc({ kind: 'query', connectorId: null })
        case 'log':
          return void newLog()
        case 'database':
          return void createDatabase(dialog, ws.workspace?.connectors.map((c) => c.id) ?? [], notify).then((id) => id && openDoc({ kind: 'query', connectorId: id }))
        case 'environment':
          return navigate({ module: 'secrets' })
        default:
          return showNewItemStep(kind)
      }
    }
  }

  /**
   * Páginas e diagramas com as traduções dentro (como o aninhamento de arquivos do VS Code). O
   * clique na página abre a tradução no idioma da interface, quando existe; a seta mostra todas.
   */
  const translatedRows = (groups: TranslatedFile[], kind: 'markdown' | 'diagram'): ReactNode[] => {
    const Icon = kind === 'markdown' ? BookOpen : Shapes
    const strip = kind === 'markdown' ? /^docs\// : /^docs\/diagramas\//
    const what = (f: string) => (kind === 'markdown' ? t('Documento {f}', { f }) : t('Diagrama {f}', { f }))
    const isActive = (f: string) => doc?.kind === kind && doc.file === f
    const stale = new Set(files.staleTranslations ?? [])
    const native = files.language ?? 'pt-BR'
    return groups.flatMap((g) => {
      const id = `lang:${g.file}`
      const nested = g.translations.length > 0
      const open = nested && isOpen(id)
      const target = preferredFile(g, locale(), native)
      const openTarget = () => openDoc(fileRef(target))
      // Herança (docs/documentation.md, extends): a página que estende outra leva a marca e a base no title.
      const base = files.extendsOf?.[g.file]
      const inherits = base ? (base.startsWith('/') ? t('Estende {base}, do Compartilhado', { base: base.slice(1) }) : t('Estende {base}', { base })) : ''
      const rows: ReactNode[] = [
        <Row
          key={g.file}
          depth={0}
          icon={<Icon {...icon} />}
          label={
            <>
              {g.file.replace(strip, '')}
              {base && (
                <span className="ml-1.5 text-[10px] text-faint" title={inherits}>
                  {t('estende')}
                </span>
              )}
              {g.orphanLang && <span className="ml-1.5 text-[10px] uppercase text-warning">{g.orphanLang}</span>}
              {nested && !open && <span className="ml-1.5 text-[10px] uppercase text-faint">{g.translations.map((tr) => tr.lang).join(' ')}</span>}
            </>
          }
          title={
            g.orphanLang
              ? t('{file}: tradução sem a página original', { file: g.file })
              : nested
                ? t('{file} · traduções: {langs}', { file: target, langs: g.translations.map((tr) => languageName(tr.lang)).join(', ') })
                : inherits
                  ? `${g.file} · ${inherits}`
                  : g.file
          }
          active={isActive(g.file) || (!open && g.translations.some((tr) => isActive(tr.file)))}
          {...(nested && { expanded: open, onToggle: () => toggle(id) })}
          onOpen={openTarget}
          menu={ctx.bind(what(g.file), () => [...fileMenu(g.file, () => openDoc(fileRef(g.file)), deps), ...(g.file.endsWith('.md') ? pluginMenu({ kind: 'markdown', name: g.file, file: g.file }) : [])])}
        />
      ]
      if (open) {
        for (const tr of g.translations) {
          rows.push(
            <Row
              key={tr.file}
              depth={1}
              icon={<Icon {...icon} />}
              label={
                <>
                  {tr.file.slice(tr.file.lastIndexOf('/') + 1)}
                  <span className="ml-1.5 text-faint">{languageName(tr.lang)}</span>
                  {stale.has(tr.file) && (
                    <span className="ml-1.5 text-[10px] text-warning">{t('desatualizada')}</span>
                  )}
                </>
              }
              title={stale.has(tr.file) ? t('{file}: a página original mudou depois desta tradução', { file: tr.file }) : tr.file}
              active={isActive(tr.file)}
              onOpen={() => openDoc(fileRef(tr.file))}
              menu={ctx.bind(what(tr.file), () => [...fileMenu(tr.file, () => openDoc(fileRef(tr.file)), deps), ...(tr.file.endsWith('.md') ? pluginMenu({ kind: 'markdown', name: tr.file, file: tr.file }) : [])])}
            />
          )
        }
      }
      return rows
    })
  }

  const connectorRow = (c: CatalogConnector, depth: number): ReactNode => {
    const kids = tree.children.get(c.id) ?? []
    const plugin = plugins.byConnector.get(c.id)
    // Com plugin, o conector começa aberto (a esteira à vista) e os endpoints vão para uma pasta, fechada.
    const opensAsBase = kids.length > 0 || !!plugin
    const open = opensAsBase ? isBaseOpen(c.id) : isOpen(c.id)
    const endpointsKey = `${c.id}#endpoints`
    const endpointsOpen = !plugin || isOpen(endpointsKey)
    return (
      <div key={c.id}>
        <Row
          depth={depth}
          icon={<Network {...icon} className={c.error ? 'text-danger' : undefined} />}
          label={
            <>
              {c.name}
              {c.shared && <span className="ml-1.5 text-[10px] text-faint">{t('compartilhado')}</span>}
            </>
          }
          title={`${c.id}${c.file ? ` · ${c.file}` : ''}${c.shared ? t(' · compartilhado ({shared}), só leitura', { shared: c.shared }) : ''}${c.error ? ` · ${c.error}` : ''}`}
          active={doc?.kind === 'connector' && doc.connectorId === c.id}
          expanded={open}
          onToggle={opensAsBase ? () => toggleBase(c.id) : c.endpoints.length ? () => toggle(c.id) : undefined}
          onOpen={() => openDoc({ kind: 'connector', connectorId: c.id })}
          menu={ctx.bind(t('Conector {name}', { name: c.name }), () => [...connectorMenu(c, () => openDoc({ kind: 'connector', connectorId: c.id }), deps), ...pluginMenu({ kind: 'connector', name: c.name, connectorId: c.id })])}
        />
        {open && kids.map((k) => connectorRow(k, depth + 1))}
        {open &&
          plugin?.explorer.map((s) => (
            <PluginSectionBody key={`${s.pluginId}/${s.pageId}`} section={s} depth={depth + 1} environmentId={ws.selection.environmentId} filter={filter} reload={pluginExplorer.reload} />
          ))}
        {open && plugin && plugin.docs.length > 0 && <PluginDocRows sections={plugin.docs} filter={filter} activeKey={props.activeKey} depth={depth + 1} />}
        {open && plugin && c.endpoints.length > 0 && (
          <Row
            depth={depth + 1}
            icon={<FolderOpen {...icon} />}
            label={
              <>
                {t('Endpoints')}
                <span className="ml-1.5 text-faint tabular-nums">{c.endpoints.length}</span>
              </>
            }
            title={t('Os endpoints do conector {name}', { name: c.name })}
            expanded={endpointsOpen}
            onToggle={() => toggle(endpointsKey)}
            onOpen={() => toggle(endpointsKey)}
          />
        )}
        {open &&
          endpointsOpen &&
          c.endpoints.map((e) => {
            const key = `${c.id}/${e.id}`
            const flow = e.flowFile ? flows.find((f) => f.file === e.flowFile) : undefined
            // Um endpoint que é um fluxo de requisição abre como o fluxo: a visão Simples, ou o canvas se já aberto lá.
            const stream = e.method === 'GET' && (e.id === 'logs-sse' || e.id === 'logs-ws') ? e.id : null
            const openEndpoint = () => (flow ? openFlow(flow) : openDoc({ kind: 'endpoint', connectorId: c.id, endpointId: e.id }))
            return (
              <div key={e.id}>
                <Row
                  depth={depth + (plugin ? 2 : 1)}
                  icon={stream ? <span className="rounded bg-accent/10 px-1 text-[10px] font-semibold text-accent">{stream === 'logs-ws' ? 'WS' : 'SSE'}</span> : <MethodBadge method={e.method} className="!h-4 min-w-9 !px-1 text-[10px]" />}
                  label={stream ? t('Logs') + ' · ' + e.name : e.name}
                  active={(doc?.kind === 'endpoint' || doc?.kind === 'logs') && doc.connectorId === c.id && doc.endpointId === e.id}
                  title={e.flowFile ? `${e.path} · ${e.flowFile}` : e.path}
                  expanded={isOpen(key)}
                  onToggle={e.scenarios.length ? () => toggle(key) : undefined}
                  onOpen={stream ? () => openDoc({kind:'logs', connectorId:c.id,endpointId:stream}) : openEndpoint}
                  menu={ctx.bind(`Endpoint ${e.name}`, () => [...endpointMenu(c, e, openEndpoint, deps, flow?.flow.id), ...pluginMenu({ kind: 'endpoint', name: e.name, connectorId: c.id, endpointId: e.id })])}
                />
                {isOpen(key) &&
                  e.scenarios.map((s) => (
                    <Row
                      key={s.id}
                      depth={depth + (plugin ? 3 : 2)}
                      icon={<FlaskConical {...icon} />}
                      label={s.name}
                      active={doc?.kind === 'scenario' && doc.connectorId === c.id && doc.endpointId === e.id && doc.scenarioId === s.id}
                      onOpen={() => openDoc({ kind: 'scenario', connectorId: c.id, endpointId: e.id, scenarioId: s.id })}
                      menu={ctx.bind(t('Cenário {name}', { name: s.name }), () =>
                        [...scenarioMenu(c, e, s, () => openDoc({ kind: 'scenario', connectorId: c.id, endpointId: e.id, scenarioId: s.id }), deps), ...pluginMenu({ kind: 'scenario', name: s.name, connectorId: c.id, endpointId: e.id, scenarioId: s.id })]
                      )}
                    />
                  ))}
              </div>
            )
          })}
      </div>
    )
  }
  // As consultas de um banco nas pastas dos .sql (databases/<banco>/<pasta>/<consulta>.sql), pastas primeiro.
  const queryRows = (c: CatalogConnector, node: QueryTreeNode<CatalogConnector['endpoints'][number]>, depth: number): ReactNode => (
    <>
      {node.folders.map((f) => {
        const key = `db:${c.id}/${f.path}`
        return (
          <div key={key}>
            <Row
              depth={depth}
              icon={<FolderOpen {...icon} />}
              label={f.name}
              title={['databases', c.id, f.path].join('/')}
              expanded={isBaseOpen(key)}
              onToggle={() => toggleBase(key)}
              onOpen={() => toggleBase(key)}
              menu={ctx.bind(t('Pasta {name}', { name: f.name }), () => queryFolderMenu(c, f.path, deps))}
            />
            {isBaseOpen(key) && queryRows(c, f, depth + 1)}
          </div>
        )
      })}
      {node.queries.map((e) => (
        <Row
          key={e.id}
          depth={depth}
          icon={<ScrollText {...icon} />}
          label={e.name}
          title={[e.sqlFile ?? `${c.id}.${e.id}`, typeof e.plugin?.config?.sql === 'string' ? e.plugin.config.sql : ''].filter(Boolean).join('\n')}
          active={doc?.kind === 'query' && doc.connectorId === c.id && doc.endpointId === e.id}
          onOpen={() => openDoc({ kind: 'query', connectorId: c.id, endpointId: e.id })}
          menu={ctx.bind(t('Consulta {name}', { name: e.name }), () => queryMenu(c, e, deps))}
        />
      ))}
    </>
  )
  const envs = ws.workspace.environments.filter((e) => hit(e.name, e.id))
  // Os problemas que cada grupo conta no cabeçalho (o porquê fica no title).
  const staleCount = (files.staleTranslations ?? []).length
  const brokenConnectors = visible.filter((c) => c.error).length
  const brokenDatabases = databases.filter((c) => c.error).length
  const pendingSecrets = ws.workspace.environments.reduce((n, e) => n + e.missingSecrets.length, 0)

  return (
    <aside aria-label={t('Explorador do projeto')} className="flex h-full w-full flex-col bg-panel">
      <div className={cx('flex h-9 shrink-0 items-center gap-1 border-b border-border pr-1', props.dock ? 'pl-1' : 'pl-3')} {...props.headerMenu}>
        {props.dock}
        <span className="min-w-0 flex-1 truncate text-[11px] font-medium tracking-wide text-faint uppercase" title={ws.workspace.dir}>
          {t('Explorador')}
        </span>
        <IconButton
          label={t('Recarregar')}
          onClick={() => {
            ws.reload()
            loadFiles()
          }}
        >
          <RefreshCw {...icon} />
        </IconButton>
        <Button size="sm" variant="primary" icon={<Plus size={14} aria-hidden />} onClick={showNewItem} title={t('Criar novo (Ctrl+Shift+N)')}>
          {t('Novo')}
        </Button>
      </div>
      <label className="mx-2 mt-2 flex h-7 shrink-0 items-center gap-1.5 rounded-[var(--radius-control)] border border-border bg-surface px-2 text-xs text-muted focus-within:border-accent">
        <Search size={12} aria-hidden />
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && setFilter('')}
          placeholder={t('Filtrar')}
          aria-label={t('Filtrar o explorador')}
          className="min-w-0 flex-1 bg-transparent outline-none"
        />
      </label>
      {legacy > 0 && (
        <div className="mx-2 mt-2 flex shrink-0 flex-col gap-1.5 rounded-[var(--radius-control)] border border-border bg-surface p-2 text-xs text-muted">
          <p>
            {t('{legacy} conector(es) no formato antigo. Em fluxos, a autenticação e cada requisição viram um arquivo que herda da base.', { legacy })}
          </p>
          <div className="flex gap-1.5">
            <Button size="sm" icon={<ArrowRightLeft size={14} aria-hidden />} onClick={() => void convert()} disabled={converting}>
              {t('Converter para fluxos')}
            </Button>
            <Button size="sm" variant="ghost" onClick={postpone} title={t('Depois, pela paleta (Ctrl+K): Converter conectores para fluxos')}>
              {t('Agora não')}
            </Button>
          </div>
        </div>
      )}
      {jsonFiles > 0 && (
        <div className="mx-2 mt-2 flex shrink-0 flex-col gap-1.5 rounded-[var(--radius-control)] border border-border bg-surface p-2 text-xs text-muted">
          <p>{t('{jsonFiles} arquivo(s) do projeto em JSON, que o VVPost não abre mais. Converta para Open Backend (.obk): o conteúdo fica o mesmo, no mesmo lugar.', { jsonFiles })}</p>
          <div className="flex gap-1.5">
            <Button size="sm" icon={<ArrowRightLeft size={14} aria-hidden />} onClick={() => void convertObk()} disabled={converting}>
              {t('Converter para .obk')}
            </Button>
          </div>
        </div>
      )}
      <div role="tree" aria-label={t('Arquivos do projeto')} className="min-h-0 flex-1 overflow-y-auto px-2 py-1">
        {!q && <WorkspaceTree />}
        {section(
          'docs',
          t('Proposta e requisitos'),
          md.length + pluginDocCount(pluginDocs),
          <>
            {translatedRows(md, 'markdown')}
            <PluginDocRows sections={pluginDocs} filter={filter} activeKey={props.activeKey} />
          </>,
          {},
          { n: staleCount, title: t('{n} tradução(ões) desatualizada(s)', { n: staleCount }) }
        )}
        {(!q || skills.length > 0) && section('skills', t('Skills'), skills.length, <>
          {skills.map(file => {
            const name = file.slice('docs/skills/'.length, -3)
            return <button type="button" key={file} title={file} onClick={() => openDoc(fileRef(file))}
              {...ctx.bind(name, () => fileMenu(file, () => openDoc(fileRef(file)), deps))}
              className={cx('flex h-7 min-w-0 items-center gap-2 rounded px-4 text-xs hover:bg-elevated', props.activeKey === 'doc:markdown:' + file ? 'bg-elevated text-accent' : 'text-fg')}>
              <BookOpen size={14} aria-hidden /><span className="truncate">{name}.md</span>
              <code className="ml-auto truncate text-faint">{'/skill ' + name}</code>
            </button>
          })}
          {!q && <button type="button" onClick={() => void newSkill()} className="flex h-7 items-center gap-2 rounded px-4 text-xs text-muted hover:text-accent"><Plus size={14} aria-hidden />{t('Nova skill')}</button>}
        </>)}
        {(!q||artifacts.length>0)&&section('artifacts',t('Artefatos'),artifacts.length,<>
          {artifacts.map(file=><button type="button" key={file} title={file} onClick={()=>openDoc({kind:'artifact',file})}
          className={cx('flex h-7 items-center gap-2 rounded px-4 text-xs hover:bg-elevated',props.activeKey==='doc:artifact:'+file?'bg-elevated text-accent':'text-fg')}>
          <Shapes size={14} aria-hidden/><span className="truncate">{file.split('/').pop()?.slice(0,-5)}</span></button>)}
          {!q&&<button type="button" onClick={()=>void newArtifact()} className="flex h-7 items-center gap-2 px-4 text-xs text-muted hover:text-accent"><Plus size={14} aria-hidden/>{t('Novo artefato')}</button>}
        </>)}
        {section('diagrams', t('Arquitetura'), mmd.length, translatedRows(mmd, 'diagram'))}
        {section(
          'connectors',
          t('Contrato'),
          visible.length,
          <>
            {tree.roots.map((c) => connectorRow(c, 0))}
            {!q && <button type="button" onClick={() => void newLog()} className="flex h-7 items-center gap-2 rounded px-4 text-xs text-muted hover:text-accent"><Plus size={14} aria-hidden />{t('Novo stream de logs')}</button>}
            {!q && unused.size > 0 && (
              <button
                type="button"
                onClick={() => setShowUnused((v) => !v)}
                aria-expanded={showUnused}
                title={t('Bases do Compartilhado que nenhum conector deste projeto herda')}
                className="flex h-7 items-center gap-1.5 rounded-[var(--radius-control)] px-2 text-left text-[11px] text-faint hover:bg-elevated hover:text-fg"
              >
                <Boxes {...icon} />
                {showUnused ? t('Esconder {n} do Compartilhado sem uso aqui', { n: unused.size }) : t('Mostrar {n} do Compartilhado sem uso aqui', { n: unused.size })}
              </button>
            )}
          </>,
          {
            expandAll: () => {
              setClosed(new Set())
              setExpanded(new Set(visible.flatMap((c) => [c.id, ...c.endpoints.filter((e) => e.scenarios.length).map((e) => `${c.id}/${e.id}`)])))
            },
            collapseAll: () => {
              setExpanded(new Set())
              setClosed(new Set(visible.map((c) => c.id)))
            },
            legacy: ws.workspace.legacy ?? 0,
            convert: () => void convert(),
            unused: q ? 0 : unused.size,
            showUnused,
            toggleUnused: () => setShowUnused((v) => !v)
          },
          { n: brokenConnectors, title: t('{n} conector(es) com erro', { n: brokenConnectors }) }
        )}
        <PluginSections sections={plugins.explorer} reload={pluginExplorer.reload} environmentId={ws.selection.environmentId} filter={filter} />
        {(!q || databases.length > 0) &&
          section(
            'databases',
            t('Bancos de dados'),
            databases.length,
            !isDb.size ? (
              <button
                type="button"
                onClick={() => deps.create('database')}
                className="flex h-7 items-center gap-1.5 rounded-[var(--radius-control)] px-2 text-left text-[11px] text-faint hover:bg-elevated hover:text-fg"
              >
                <Plus {...icon} />
                {t('Nova conexão de banco')}
              </button>
            ) : databases.map((c) => (
              <div key={c.id}>
                <Row
                  depth={0}
                  icon={<Database {...icon} className={c.error ? 'text-danger' : undefined} />}
                  label={c.name}
                  title={`${c.id} · ${c.baseUrl ?? ''}${c.error ? ` · ${c.error}` : ''}`}
                  active={doc?.kind === 'connector' && doc.connectorId === c.id}
                  expanded={isBaseOpen(`db:${c.id}`)}
                  onToggle={c.endpoints.length ? () => toggleBase(`db:${c.id}`) : undefined}
                  onOpen={() => openDoc({ kind: 'query', connectorId: c.id })}
                  menu={ctx.bind(t('Banco {name}', { name: c.name }), () => databaseMenu(c, deps))}
                />
                {isBaseOpen(`db:${c.id}`) && queryRows(c, queryTree(c.id, c.endpoints), 1)}
              </div>
            )),
            {
              expandAll: () => setClosed((prev) => new Set([...prev].filter((k) => !k.startsWith('db:')))),
              collapseAll: () => setClosed((prev) => new Set([...prev, ...databases.map((c) => `db:${c.id}`)]))
            },
            { n: brokenDatabases, title: t('{n} banco(s) com erro', { n: brokenDatabases }) }
          )}
        {section(
          'flows',
          t('Fluxos e testes'),
          flowList.length,
          flowList.map(({ file, flow }) => (
            <Row
              key={flow.id}
              depth={0}
              icon={<Workflow {...icon} />}
              label={flow.name}
              title={file}
              active={props.activeFlowId === flow.id}
              onOpen={() => openFlow({ file, flow })}
              menu={ctx.bind(t('Fluxo {name}', { name: flow.name }), () => [...flowMenu(flow, file, () => openFlow({ file, flow }), deps), ...pluginMenu({ kind: 'flow', name: flow.name, flowId: flow.id, file })])}
            />
          ))
        )}
        {section(
          'environments',
          t('Ambientes e segredos'),
          envs.length,
          envs.map((e) => (
            <Row
              key={e.id}
              depth={0}
              icon={<KeyRound {...icon} className={e.missingSecrets.length ? 'text-warning' : undefined} />}
              label={e.name}
              title={e.missingSecrets.length ? t('{length} segredo(s) pendente(s)', { length: e.missingSecrets.length }) : e.id}
              active={props.activeKey === 'tool:secrets'}
              onOpen={() => navigate({ module: 'secrets', environmentId: e.id })}
              menu={ctx.bind(t('Ambiente {name}', { name: e.name }), () => environmentMenu(e, () => navigate({ module: 'secrets', environmentId: e.id }), deps))}
            />
          )),
          {},
          { n: pendingSecrets, title: t('{length} segredo(s) pendente(s)', { length: pendingSecrets }) }
        )}
        {tokens.length > 0 &&
          section(
            'brand',
            t('Marca'),
            tokens.length,
            tokens.map((f) => (
              <Row
                key={f}
                depth={0}
                icon={<Palette {...icon} />}
                label={
                  <>
                    {f.replace(/^(\.\.\/)*brand\//, '')}
                    {f.startsWith('../') && <span className="ml-1.5 text-[10px] text-faint">{t('compartilhado')}</span>}
                  </>
                }
                title={f.startsWith('../') ? t('{file} · do Compartilhado', { file: f }) : f}
                active={doc?.kind === 'brand' && doc.file === f}
                onOpen={() => openDoc({ kind: 'brand', file: f })}
              />
            ))
          )}
        {section('code', t('Código'), code.count, code.rows({ q, doc: doc ?? null, ctx, menu: deps }), { newFile: () => void code.newFile() })}
        {q && !databases.length && !connectors.length && !flowList.length && !envs.length && !md.length && !mmd.length && !tokens.length && (
          <p className="px-2 py-3 text-xs text-muted">{t('Nada com “{filter}”.', { filter })}</p>
        )}
      </div>
      {dialog.element}
      {ctx.menu}
    </aside>
  )
}
