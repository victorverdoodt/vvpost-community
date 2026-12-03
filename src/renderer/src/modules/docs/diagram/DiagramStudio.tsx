import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { ArrowLeft, ClipboardCopy, Code2, FilePlus2, FolderOpen, Minus, PanelLeft, Plus, Save, Scan, Search } from 'lucide-react'
import type { DiagramBlock, DiagramIconPack } from '@shared/ipc'
import { diagramSlug, DIAGRAMS_DIR } from '@vvpost/core/docs/diagram-origin'
import {
  Badge,
  Button,
  CodeEditor,
  controlClass,
  cx,
  formatShortcut,
  IconButton,
  SegmentedControl,
  usePromptDialog,
  useToast
} from '../../../design-system'
import { cleanSvgBody, diagramIconPacks, reloadDiagramIcons, renderMermaid } from '../../../design-system/content/Markdown'
import { BUILTIN_BLOCKS, categoryForKind, DIAGRAM_TEMPLATES, diagramKind } from './blocks'
import type { MermaidEditorHandle } from './monaco-mermaid'
import { VisualPane, visualKind } from './visual/VisualPane'
import { ExportDiagram } from './ExportDiagram'
import { initialPen, PenToolbar, usePenControls, usePenDrawing, type PenState } from './Pen'
import { panelAction, PanelShortcut } from './pen-history'
import { splitInk } from '../../../design-system/content/ink'
import { BlockPalette, clearBlockThumbnails, rememberBlockDisplay, savedBlockDisplay, type BlockDisplay } from './BlockPalette'
import { t } from '../../../i18n'

let loading: Promise<(typeof import('./monaco-mermaid'))['monacoMermaid']> | null = null
const loadMonaco = () => (loading ??= import('./monaco-mermaid').then((m) => m.monacoMermaid))

/** Espera depois da última tecla antes de desenhar de novo. */
const RENDER_MS = 250
const BLOCK_MIME = 'application/x-vvpost-diagram-block'
/** Última vista escolhida (Prévia ou Visual), lembrada entre aberturas do editor. */
const VIEW_KEY = 'vvpost.diagram.view'
type View = 'preview' | 'visual'
/** Painéis escondidos (paleta e código), para sobrar espaço à prévia em telas pequenas. */
const PANELS_KEY = 'vvpost.diagram.panels'
interface Panels {
  palette: boolean
  code: boolean
}
const savedPanels = (): Panels => {
  try {
    const v = JSON.parse(localStorage.getItem(PANELS_KEY) ?? '{}') as Partial<Panels>
    return { palette: v.palette !== false, code: v.code !== false }
  } catch {
    return { palette: true, code: true }
  }
}
const savedView = (): View => {
  try {
    return localStorage.getItem(VIEW_KEY) === 'visual' ? 'visual' : 'preview'
  } catch {
    return 'preview'
  }
}

/** O que o editor de diagramas abre e para onde grava. */
export interface DiagramTarget {
  code: string
  /** Como o diagrama aparece no título ("docs/arquitetura.md, linha 7", "Mapa do projeto"). */
  label: string
  /** Onde ele vive no workspace: Salvar grava lá. Sem origem e sem buffer, só "Salvar como". */
  origin?: { file: string; line?: number }
  /** O que estava lá quando abriu (para não sobrescrever uma mudança feita fora). */
  previous?: string
  /** Diagrama do editor do documento: Salvar devolve o código ao texto ainda não salvo. */
  buffer?: (code: string) => void
}

interface IconEntry {
  name: string
  svg: string
  width: number
  height: number
}

/**
 * Editor de diagramas Mermaid ao vivo, no espírito do Mermaid Live Editor e do draw.io: paleta de
 * blocos e de ícones (os do VVPost e os dos plugins) que entram no cursor ou são arrastados para o
 * código, o código no Monaco e a prévia redesenhada a cada pausa na digitação, com zoom e clique
 * no nó para achar o trecho. Grava de volta onde o diagrama vive (bloco de um Markdown, arquivo
 * .mmd ou o texto do editor do documento) ou num .mmd novo em docs/diagramas.
 */
export default function DiagramStudio(props: {
  target: DiagramTarget | null
  diagramFiles: string[]
  onBack(): void
  onSaved(file?: string): void
  /** O código mudou em relação ao salvo (ou voltou a ele). */
  onDirty?(dirty: boolean): void
}) {
  const notify = useToast()
  const dialog = usePromptDialog()
  const [target, setTarget] = useState<DiagramTarget>(
    () =>
      props.target ?? {
        code: DIAGRAM_TEMPLATES[0]!.code,
        label: t('Diagrama novo')
      }
  )
  const [code, setCode] = useState(target.code)
  const [saved, setSaved] = useState(target.code)
  const [preview, setPreview] = useState<{ svg: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [zoom, setZoom] = useState(1)
  const [busy, setBusy] = useState(false)
  const [tab, setTab] = useState<'blocks' | 'icons'>('blocks')
  const [display, setDisplay] = useState<BlockDisplay>(savedBlockDisplay)
  const chooseDisplay = (next: BlockDisplay) => {
    setDisplay(next)
    rememberBlockDisplay(next)
  }
  const [view, setView] = useState<View>(savedView)
  const chooseView = (v: View) => {
    setView(v)
    try {
      localStorage.setItem(VIEW_KEY, v)
    } catch {
      // Sem localStorage a escolha vale só nesta abertura.
    }
  }
  const [panels, setPanels] = useState<Panels>(savedPanels)
  const togglePanel = (which: keyof Panels) =>
    setPanels((p) => {
      const next = { ...p, [which]: !p[which] }
      try {
        localStorage.setItem(PANELS_KEY, JSON.stringify(next))
      } catch {
        // Sem localStorage a escolha vale só nesta abertura.
      }
      return next
    })
  const studio = useRef<HTMLDivElement>(null)
  // Ctrl+B esconde a paleta e Ctrl+J o código, com o foco em qualquer lugar do editor.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = studio.current
      if (e.defaultPrevented || !el?.offsetParent) return
      if (e.target instanceof Element && e.target.closest('[role="dialog"]')) return
      const which = panelAction(e)
      if (!which) return
      e.preventDefault()
      togglePanel(which)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  const [query, setQuery] = useState('')
  const [pluginBlocks, setPluginBlocks] = useState<DiagramBlock[]>([])
  const [packs, setPacks] = useState<{ prefix: string; title: string; icons: IconEntry[] }[]>([])
  const handle = useRef<MermaidEditorHandle | null>(null)
  const latest = useRef({ code, target, saved })
  latest.current = { code, target, saved }
  const dirty = code !== saved
  const { onDirty } = props
  useEffect(() => {
    onDirty?.(dirty)
  }, [dirty, onDirty])

  // Um diagrama novo pedido de fora (outro botão Editar) troca o que está aberto.
  useEffect(() => {
    if (!props.target) return
    setTarget(props.target)
    setCode(props.target.code)
    setSaved(props.target.code)
    handle.current?.setValue(props.target.code)
  }, [props.target])

  // Paleta: os blocos e os ícones dos plugins ligados (lidos de novo ao abrir o editor).
  useEffect(() => {
    let cancelled = false
    reloadDiagramIcons()
    clearBlockThumbnails()
    void window.vvpost.diagramCatalog().then((r) => {
      if (cancelled || !r.ok) return
      setPluginBlocks(r.value.blocks)
      for (const issue of r.value.issues) notify(t('Plugin {pluginId}: {message}', { pluginId: issue.pluginId, message: issue.message }), 'warning')
    })
    void diagramIconPacks().then(async (loaded) => {
      const titles = new Map<string, string>([['vv', 'VVPost']])
      const r = await window.vvpost.diagramCatalog()
      if (r.ok) for (const p of r.value.iconPacks) titles.set(p.prefix, p.title)
      if (cancelled) return
      setPacks(
        loaded.map((p) => {
          const json = (p as unknown as { icons: DiagramIconPack['icons'] }).icons
          return {
            prefix: p.name,
            title: titles.get(p.name) ?? p.name,
            icons: Object.entries(json.icons).map(([name, icon]) => ({
              name,
              svg: p.name === 'vv' ? icon.body : cleanSvgBody(icon.body),
              width: icon.width ?? json.width ?? 16,
              height: icon.height ?? json.height ?? 16
            }))
          }
        })
      )
    })
    return () => {
      cancelled = true
    }
  }, [notify])

  // Prévia ao vivo: desenha depois de uma pausa; com erro, mantém o último desenho e mostra a mensagem.
  useEffect(() => {
    let cancelled = false
    const timer = setTimeout(() => {
      void renderMermaid(code).then((r) => {
        if (cancelled) return
        if ('svg' in r) {
          setPreview(r)
          setError(null)
        } else setError(r.error)
      })
    }, RENDER_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [code])

  const kind = diagramKind(code)
  const blocks = useMemo(() => {
    const all = [...BUILTIN_BLOCKS, ...pluginBlocks]
    const q = query.trim().toLowerCase()
    const found = q ? all.filter((b) => `${b.title} ${b.category} ${b.description ?? ''} ${b.code}`.toLowerCase().includes(q)) : all
    const groups = new Map<string, DiagramBlock[]>()
    for (const b of found) groups.set(b.category, [...(groups.get(b.category) ?? []), b])
    // O grupo do tipo do diagrama aberto vem primeiro.
    const first = categoryForKind(kind)
    return [...groups].sort(([a], [b]) => Number(b === first) - Number(a === first))
  }, [pluginBlocks, query, kind])

  const icons = useMemo(() => {
    const q = query.trim().toLowerCase()
    return packs
      .map((p) => ({
        ...p,
        icons: q ? p.icons.filter((i) => `${p.prefix}:${i.name}`.includes(q)) : p.icons
      }))
      .filter((p) => p.icons.length)
  }, [packs, query])

  /** Caneta: os traços vão para a linha da camada no código, desfazível no Monaco como qualquer edição. */
  const [pen, setPen] = useState<PenState>(initialPen)
  const previewBox = useRef<HTMLDivElement>(null)
  const strokes = useMemo(() => splitInk(code).strokes.length, [code])

  /** Mudança vinda do editor visual: entra no Monaco como edição (desfazível) e na prévia. */
  const applyVisual = (next: string) => {
    setCode(next)
    handle.current?.apply(next)
  }
  const ink = usePenControls({ host: previewBox, pen, onPen: setPen, code, onCode: applyVisual })
  usePenDrawing(previewBox, pen, code, ink.commit)


  const insert = (text: string, at?: { x: number; y: number }) => {
    if (handle.current) handle.current.insertBlock(text, at)
    else setCode((c) => `${c.replace(/\s+$/, '')}\n${text}\n`)
  }

  const replaceAll = async (next: string, title: string) => {
    if (latest.current.code.trim() && latest.current.code !== next) {
      const ok = await dialog.confirm({
        title: t('Trocar o diagrama por "{title}"?', { title }),
        message: t('O código atual sai do editor (Ctrl+Z desfaz até você salvar).'),
        confirmLabel: t('Trocar')
      })
      if (!ok) return
    }
    setCode(next)
    handle.current?.setValue(next)
  }

  const openFile = async (file: string) => {
    if (latest.current.code !== latest.current.saved) {
      const ok = await dialog.confirm({
        title: t('Abrir outro diagrama?'),
        message: t('As mudanças deste diagrama ainda não foram salvas e vão se perder.'),
        confirmLabel: t('Abrir'),
        danger: true
      })
      if (!ok) return
    }
    const r = await window.vvpost.readDiagram(file)
    if (!r.ok) {
      notify(t('Não foi possível abrir: {message}', { message: r.message }), 'danger')
      return
    }
    const text = r.value.replace(/\s+$/, '')
    setTarget({ code: text, label: file, origin: { file }, previous: r.value })
    setCode(text)
    setSaved(text)
    handle.current?.setValue(text)
  }

  const save = useCallback(async () => {
    const { code: current, target: tpl } = latest.current
    if (tpl.buffer) {
      tpl.buffer(current)
      setSaved(current)
      notify(t('Diagrama devolvido ao documento; salve o documento para gravar'), 'success')
      props.onBack()
      return
    }
    if (!tpl.origin) return saveAs()
    setBusy(true)
    const r = await window.vvpost.saveDiagram({
      file: tpl.origin.file,
      ...(tpl.origin.line && { line: tpl.origin.line }),
      code: current,
      ...(tpl.previous !== undefined && { previous: tpl.previous })
    })
    setBusy(false)
    if (!r.ok) {
      notify(t('Não foi possível salvar: {message}', { message: r.message }), 'danger')
      return
    }
    setSaved(current)
    setTarget((x) => ({ ...x, previous: current }))
    notify(t('Diagrama salvo em {file}{x2}', { file: r.value.file, x2: r.value.line ? `, linha ${r.value.line}` : '' }), 'success')
    props.onSaved(r.value.file)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notify, props.onBack, props.onSaved])

  const saveAs = async () => {
    const name = await dialog.prompt({
      title: t('Salvar como diagrama do projeto'),
      message: t('Vai para {dir}/ e para o Git. No documento, ele entra com {directive}.', { dir: DIAGRAMS_DIR, directive: `{{> diagram ${DIAGRAMS_DIR}/<${t('nome')}>.mmd}}` }),
      label: t('Nome do diagrama'),
      initial: latest.current.target.origin ? '' : latest.current.target.label,
      validate: (v) => (diagramSlug(v) ? undefined : t('Dê um nome com letras ou números'))
    })
    if (!name) return
    const file = `${DIAGRAMS_DIR}/${diagramSlug(name)}.mmd`
    const current = latest.current.code
    setBusy(true)
    const r = await window.vvpost.saveDiagram({
      file,
      code: current,
      create: true
    })
    setBusy(false)
    if (!r.ok) {
      notify(t('Não foi possível salvar: {message}', { message: r.message }), 'danger')
      return
    }
    setTarget({
      code: current,
      label: file,
      origin: { file },
      previous: current
    })
    setSaved(current)
    const directive = `{{> diagram ${file}}}`
    await navigator.clipboard.writeText(directive).catch(() => undefined)
    notify(t('Salvo em {file}. A diretiva {directive} foi copiada: cole no documento.', { file, directive }), 'success')
    props.onSaved(file)
  }

  const back = async () => {
    if (latest.current.code !== latest.current.saved) {
      const ok = await dialog.confirm({
        title: t('Sair sem salvar o diagrama?'),
        message: t('As mudanças deste diagrama vão se perder.'),
        confirmLabel: t('Sair sem salvar'),
        danger: true
      })
      if (!ok) return
    }
    props.onBack()
  }

  const copy = async (what: 'markdown' | 'svg') => {
    const text = what === 'markdown' ? `\`\`\`mermaid\n${latest.current.code.replace(/\s+$/, '')}\n\`\`\`\n` : preview?.svg
    if (!text) return
    await navigator.clipboard.writeText(text)
    notify(what === 'markdown' ? t('Bloco Markdown copiado') : t('SVG copiado'), 'success')
  }

  // Clique num nó da prévia: seleciona o id dele no código.
  const pickNode = (el: Element | null) => {
    const node = el?.closest('[data-id], g.node, g.actor, g.architecture-service')
    if (!node) return
    const raw = node.getAttribute('data-id') ?? node.id
    const id = /flowchart-(.+)-\d+$/.exec(raw)?.[1] ?? raw.replace(/^vvpost-mermaid-\d+-/, '').replace(/^service-/, '')
    if (id) handle.current?.selectId(id)
  }

  const dragBlock = (e: DragEvent, text: string) => {
    e.dataTransfer.setData(BLOCK_MIME, text)
    e.dataTransfer.setData('text/plain', text)
    e.dataTransfer.effectAllowed = 'copy'
  }
  const dropBlock = (e: DragEvent) => {
    const text = e.dataTransfer.getData(BLOCK_MIME)
    if (!text) return
    e.preventDefault()
    e.stopPropagation()
    insert(text, { x: e.clientX, y: e.clientY })
  }

  const where = target.buffer
    ? t('no documento em edição')
    : target.origin
      ? target.origin.line
        ? `${target.origin.file}, linha ${target.origin.line}`
        : target.origin.file
      : t('novo (sem arquivo)')

  return (
    <div ref={studio} className="flex h-full min-h-0 flex-col" aria-label={t('Editor de diagramas')}>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-3 py-2 text-xs">
        <Button size="sm" variant="ghost" icon={<ArrowLeft size={14} aria-hidden />} onClick={() => void back()}>
          {t('Voltar')}
        </Button>
        <span className="font-medium">{target.label}</span>
        <span className="text-muted">{where}</span>
        {dirty && <Badge tone="warning">{t('não salvo')}</Badge>}
        <span className="flex-1" />
        <select
          aria-label={t('Começar de um modelo')}
          className={`max-w-48 ${controlClass}`}
          value=""
          onChange={(e) => {
            const tpl = DIAGRAM_TEMPLATES.find((x) => x.id === e.target.value)
            if (tpl) void replaceAll(tpl.code, tpl.title)
          }}
        >
          <option value="">{t('Modelo…')}</option>
          {DIAGRAM_TEMPLATES.map((tpl) => (
            <option key={tpl.id} value={tpl.id}>
              {tpl.title}
            </option>
          ))}
        </select>
        {props.diagramFiles.length > 0 && (
          <select
            aria-label={t('Abrir diagrama do projeto')}
            className={`max-w-56 ${controlClass}`}
            value=""
            onChange={(e) => e.target.value && void openFile(e.target.value)}
          >
            <option value="">{t('Abrir .mmd…')}</option>
            {props.diagramFiles.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        )}
        <Button size="sm" icon={<ClipboardCopy size={14} aria-hidden />} onClick={() => void copy('markdown')}>
          {t('Copiar Markdown')}
        </Button>
        <Button size="sm" icon={<ClipboardCopy size={14} aria-hidden />} disabled={!preview} onClick={() => void copy('svg')}>
          {t('Copiar SVG')}
        </Button>
        <ExportDiagram code={code} svg={preview?.svg ?? null} label={target.label} />
        <Button size="sm" icon={<FilePlus2 size={14} aria-hidden />} disabled={busy} onClick={() => void saveAs()}>
          {t('Salvar como .mmd…')}
        </Button>
        {(target.origin || target.buffer) && (
          <Button size="sm" variant="primary" icon={<Save size={14} aria-hidden />} disabled={busy || !dirty} onClick={() => void save()}>
            {target.buffer ? t('Aplicar no documento') : t('Salvar')}
          </Button>
        )}
      </div>
      <div
        className="grid min-h-0 flex-1"
        style={{
          gridTemplateColumns: [panels.palette && '16rem', panels.code && 'minmax(0,1fr)', 'minmax(0,1.2fr)'].filter(Boolean).join(' ')
        }}
      >
        <aside className={cx('flex min-h-0 flex-col border-r border-border', !panels.palette && 'hidden')} aria-label={t('Paleta')}>
          <div className="flex flex-col gap-2 border-b border-border p-2">
            <SegmentedControl
              label={t('Paleta')}
              size="xs"
              value={tab}
              onChange={setTab}
              options={[
                { value: 'blocks', label: t('Blocos') },
                { value: 'icons', label: t('Ícones') }
              ]}
            />
            {tab === 'blocks' && (
              <SegmentedControl
                label={t('Exibição dos blocos')}
                size="xs"
                value={display}
                onChange={chooseDisplay}
                options={[
                  { value: 'grid', label: t('Grade') },
                  { value: 'list', label: t('Em lista') }
                ]}
              />
            )}
            <label className="relative">
              <Search size={12} aria-hidden className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-muted" />
              <input
                aria-label={t('Buscar na paleta')}
                className={`w-full pl-6 ${controlClass}`}
                value={query}
                placeholder={t('Buscar')}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
          </div>
          <div className="min-h-0 flex-1 overflow-auto p-2 text-xs">
            {tab === 'blocks' ? (
              <BlockPalette
                groups={blocks}
                display={display}
                icon={(id) => <PaletteIcon id={id} packs={packs} />}
                onInsert={(code) => insert(code)}
                onDrag={dragBlock}
              />
            ) : icons.length ? (
              icons.map((p) => (
                <section key={p.prefix} className="mb-3" aria-label={t('Ícones: {title}', { title: p.title })}>
                  <h3 className="mb-1 font-medium text-muted">
                    {p.title} <span className="font-mono">{p.prefix}:</span>
                  </h3>
                  <ul className="grid grid-cols-5 gap-1">
                    {p.icons.slice(0, 300).map((i) => (
                      <li key={i.name}>
                        <button
                          type="button"
                          draggable
                          onDragStart={(e) => dragBlock(e, `${p.prefix}:${i.name}`)}
                          onClick={() => insert(iconUsage(kind, `${p.prefix}:${i.name}`))}
                          title={`${p.prefix}:${i.name}`}
                          aria-label={t('Ícone {prefix}:{name}', { prefix: p.prefix, name: i.name })}
                          className="flex aspect-square w-full items-center justify-center rounded text-fg hover:bg-border/50"
                        >
                          <svg
                            viewBox={`0 0 ${i.width} ${i.height}`}
                            width="18"
                            height="18"
                            aria-hidden
                            dangerouslySetInnerHTML={{ __html: i.svg }}
                          />
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ))
            ) : (
              <p className="text-muted">{t('Nenhum ícone encontrado.')}</p>
            )}
          </div>
        </aside>
        {/* Escondido, o Monaco continua montado: a caneta e o editor visual escrevem nele. */}
        <div
          className={cx('min-h-0 border-r border-border', !panels.code && 'hidden')}
          onDragOver={(e) => e.dataTransfer.types.includes(BLOCK_MIME) && e.preventDefault()}
          onDropCapture={dropBlock}
        >
          <MermaidSource value={code} onChange={setCode} onSave={() => void save()} handle={handle} />
        </div>
        <section
          className="flex min-h-0 flex-col"
          aria-label={t('Prévia do diagrama')}
          onDragOver={(e) => e.dataTransfer.types.includes(BLOCK_MIME) && e.preventDefault()}
          onDrop={(e) => {
            const text = e.dataTransfer.getData(BLOCK_MIME)
            if (!text) return
            e.preventDefault()
            insert(text)
          }}
        >
          <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border px-2 py-1 text-xs text-muted">
            <IconButton
              label={panels.palette ? t('Esconder a paleta') : t('Mostrar a paleta')}
              title={`${panels.palette ? t('Esconder a paleta') : t('Mostrar a paleta')} (${formatShortcut(PanelShortcut.palette)})`}
              aria-keyshortcuts="Control+B"
              aria-pressed={panels.palette}
              active={panels.palette}
              onClick={() => togglePanel('palette')}
            >
              <PanelLeft size={12} aria-hidden />
            </IconButton>
            <IconButton
              label={panels.code ? t('Esconder o código') : t('Mostrar o código')}
              title={`${panels.code ? t('Esconder o código') : t('Mostrar o código')} (${formatShortcut(PanelShortcut.code)})`}
              aria-keyshortcuts="Control+J"
              aria-pressed={panels.code}
              active={panels.code}
              onClick={() => togglePanel('code')}
            >
              <Code2 size={12} aria-hidden />
            </IconButton>
            <SegmentedControl
              label={t('Vista do diagrama')}
              size="xs"
              value={view}
              onChange={chooseView}
              options={[
                { value: 'preview', label: t('Prévia') },
                { value: 'visual', label: t('Visual') }
              ]}
            />
            <span className="min-w-24 flex-1 truncate">
              {pen.on && view === 'preview'
                ? t('Caneta ligada · o desenho fica salvo junto com o diagrama')
                : view === 'visual'
                ? visualKind(code)
                  ? t('Arraste e solte · o código acompanha cada mudança')
                  : t('Visual só para fluxogramas e sequência')
                : t('Prévia ao vivo · clique num nó para achar no código')}
            </span>
            <PenToolbar
              pen={pen}
              onPen={setPen}
              disabled={view !== 'preview' || !preview}
              strokes={strokes}
              onUndo={ink.undo}
              onRedo={ink.redo}
              canRedo={ink.canRedo}
              onClear={ink.clear}
            />
            <IconButton label={t('Diminuir o zoom')} disabled={view === 'visual'} onClick={() => setZoom((z) => Math.max(0.25, z - 0.25))}>
              <Minus size={12} aria-hidden />
            </IconButton>
            <span className="w-10 text-center tabular-nums">{Math.round(zoom * 100)}%</span>
            <IconButton label={t('Aumentar o zoom')} disabled={view === 'visual'} onClick={() => setZoom((z) => Math.min(4, z + 0.25))}>
              <Plus size={12} aria-hidden />
            </IconButton>
            <IconButton label={t('Zoom 100%')} disabled={view === 'visual'} onClick={() => setZoom(1)}>
              <Scan size={12} aria-hidden />
            </IconButton>
          </div>
          {view === 'visual' && (
            <div className="min-h-0 flex-1">
              <VisualPane code={code} onChange={applyVisual} onReveal={(id) => handle.current?.selectId(id, { focus: false })} />
            </div>
          )}
          {error && view === 'preview' && (
            <pre
              role="alert"
              className="max-h-32 shrink-0 overflow-auto border-b border-danger/40 bg-danger/10 px-2 py-1 text-xs whitespace-pre-wrap text-danger"
            >
              {error}
            </pre>
          )}
          <div className={cx('min-h-0 flex-1 overflow-auto p-3', view === 'visual' && 'hidden')}>
            {preview ? (
              <div
                ref={previewBox}
                data-testid="diagram-preview"
                tabIndex={pen.on ? -1 : undefined}
                className={cx('mermaid-diagram origin-top-left transition-opacity', error && 'opacity-40', pen.on && view === 'preview' && 'vv-pen touch-none outline-none select-none')}
                style={{ transform: `scale(${zoom})`, width: `${100 / zoom}%` }}
                onClick={(e) => !pen.on && pickNode(e.target as Element)}
                dangerouslySetInnerHTML={{ __html: preview.svg }}
              />
            ) : (
              <p className="text-xs text-muted">{error ? t('O diagrama ainda não desenha.') : t('Desenhando…')}</p>
            )}
          </div>
        </section>
      </div>
      {dialog.element}
      {target.origin === undefined && !target.buffer && (
        <p className="shrink-0 border-t border-border px-3 py-1 text-xs text-muted">
          <FolderOpen size={12} aria-hidden className="mr-1 inline" />
          {t('Diagrama gerado do projeto ou novo: salve como .mmd para guardar no projeto e usar com {x}.', { x: t('{{> diagram ...}}') })}
        </p>
      )}
    </div>
  )
}

/** Como um ícone entra no código: nó com ícone no fluxograma, serviço na arquitetura, só o nome no resto. */
function iconUsage(kind: string, icon: string): string {
  const id = icon.split(':')[1]!.replace(/-/g, '_')
  if (kind === 'architecture') return `  service ${id}(${icon})[${id}]`
  if (kind === 'flowchart') return `  ${id}@{ icon: "${icon}", form: "rounded", label: "${id}", pos: "b" }` // i18n-ignore
  return icon
}

function PaletteIcon({ id, packs }: { id: string; packs: { prefix: string; icons: IconEntry[] }[] }) {
  const [prefix, name] = id.split(':')
  const icon = packs.find((p) => p.prefix === prefix)?.icons.find((i) => i.name === name)
  if (!icon) return null
  return (
    <svg
      viewBox={`0 0 ${icon.width} ${icon.height}`}
      width="14"
      height="14"
      aria-hidden
      className="shrink-0"
      dangerouslySetInnerHTML={{ __html: icon.svg }}
    />
  )
}

function MermaidSource(props: {
  value: string
  onChange(value: string): void
  onSave(): void
  handle: React.MutableRefObject<MermaidEditorHandle | null>
}) {
  const host = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(false)
  const latest = useRef(props)
  latest.current = props

  useEffect(() => {
    let disposed = false
    loadMonaco()
      .then((monaco) => {
        if (disposed || !host.current) return
        props.handle.current = monaco.create(host.current, {
          value: latest.current.value,
          onChange: (v) => latest.current.onChange(v),
          onSave: () => latest.current.onSave()
        })
        setReady(true)
      })
      .catch(() => undefined)
    return () => {
      disposed = true
      props.handle.current?.dispose()
      props.handle.current = null
    }
    // O editor é criado uma vez; mudanças de fora chegam pelo handle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={host} data-editor={ready ? 'monaco' : 'loading'} className={ready ? 'min-h-0 flex-1' : 'hidden'} />
      {!ready && <CodeEditor value={props.value} onChange={props.onChange} language="text" ariaLabel={t('Código do diagrama Mermaid')} />}
    </div>
  )
}
