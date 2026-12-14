import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { File, FileCode, Folder, FolderOpen } from 'lucide-react'
import type { CodeListing } from '@shared/ipc'
import type { useContextMenu, usePromptDialog, useToast } from '../../design-system'
import { WORKSPACE_CHANGED } from '../../panels/useWorkspace'
import { FILES_CHANGED, openDoc, type DocRef } from './docs'
import { codeFileMenu, codeFolderMenu, type ExplorerMenuDeps } from './explorer-menus'
import { Row } from './explorer-row'
import { templateFor } from './editors/plugin-editor'
import { t } from '../../i18n'

const icon = { size: 14, strokeWidth: 1.75, 'aria-hidden': true } as const
const CODE_EXT = /\.(c|cc|cpp|cs|css|go|h|html|java|js|jsx|json|kt|mjs|php|py|rb|rs|scss|sh|sql|swift|ts|tsx|vue|xml|ya?ml)$/i

type Listing = CodeListing | { error: string }

/**
 * O grupo Código do Explorador (docs/interface.md): a árvore da pasta do código do projeto, uma pasta por vez (lida ao
 * abrir), sem o que o .gitignore ignora. Clique abre o arquivo numa aba editável; o menu da pasta cria um arquivo nela.
 */
export function useCodeTree(deps: { dialog: ReturnType<typeof usePromptDialog>; notify: ReturnType<typeof useToast> }) {
  const [listings, setListings] = useState<ReadonlyMap<string, Listing>>(new Map())
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const openRef = useRef(open)
  openRef.current = open

  const load = useCallback((dirs: readonly string[]) => {
    for (const dir of dirs) {
      void window.vvpost.codeFiles({ op: 'list', ...(dir && { dir }) }).then((r) =>
        setListings((prev) => new Map(prev).set(dir, r.ok ? r.value : { error: r.message }))
      )
    }
  }, [])
  // A raiz e as pastas abertas, de novo quando o projeto ou os arquivos mudam.
  const reload = useCallback(() => load(['', ...openRef.current]), [load])
  useEffect(() => {
    const handle = requestIdleCallback(reload, { timeout: 2000 })
    const reset = () => {
      setOpen(new Set())
      openRef.current = new Set()
      setListings(new Map())
      load([''])
    }
    window.addEventListener(WORKSPACE_CHANGED, reset)
    window.addEventListener(FILES_CHANGED, reload)
    return () => {
      cancelIdleCallback(handle)
      window.removeEventListener(WORKSPACE_CHANGED, reset)
      window.removeEventListener(FILES_CHANGED, reload)
    }
  }, [load, reload])

  const toggle = (dir: string) => {
    if (!open.has(dir) && !listings.has(dir)) load([dir])
    setOpen((prev) => {
      const next = new Set(prev)
      if (next.has(dir)) next.delete(dir)
      else next.add(dir)
      return next
    })
  }

  const newFile = async (dir = '') => {
    const name = await deps.dialog.prompt({
      title: t('Novo arquivo'),
      message: dir ? t('Dentro de {dir}/. Uma barra no nome cria as pastas.', { dir }) : t('Na pasta do código do projeto. Uma barra no nome cria as pastas.'),
      label: t('Nome do arquivo'),
      confirmLabel: t('Criar'),
      validate: (v) => (!v.trim() || v.includes('..') || v.startsWith('/') ? t('Use um nome dentro da pasta.') : undefined)
    })
    if (!name) return
    const file = [dir, name.trim().replace(/^\/+/, '')].filter(Boolean).join('/')
    // Arquivo novo com a extensão de um editor de plugin nasce com o modelo dele (editor.newFile).
    const pages = await window.vvpost.listPluginPages().then((p) => (p.ok ? p.value : []), () => [])
    const r = await window.vvpost.codeFiles({ op: 'write', file, text: templateFor(pages, file) })
    if (!r.ok) return deps.notify(r.message, 'danger')
    if (dir) setOpen((prev) => new Set(prev).add(dir))
    load(['', ...openRef.current, ...(dir ? [dir] : [])])
    openDoc({ kind: 'file', file: r.value.file })
  }

  const root = listings.get('')
  const count = root && 'entries' in root ? root.entries.length : 0

  const rows = (props: { q: string; doc: DocRef | null; ctx: ReturnType<typeof useContextMenu>; menu: ExplorerMenuDeps }): ReactNode => {
    const { q, doc, ctx, menu } = props
    const level = (dir: string, depth: number): ReactNode[] => {
      const listing = listings.get(dir)
      if (!listing) return depth === 0 ? [<p key="loading" className="px-2 py-1 text-[11px] text-faint">{t('Lendo a pasta do código…')}</p>] : []
      if ('error' in listing) return [<p key={`error:${dir}`} className="px-2 py-1 text-[11px] text-danger">{listing.error}</p>]
      const out: ReactNode[] = []
      for (const e of listing.entries) {
        // Com filtro, o nome bate ou a pasta (já lida) tem algo que bate.
        if (q && !e.name.toLowerCase().includes(q) && !(e.dir && open.has(e.path))) continue
        if (e.dir) {
          const isOpen = open.has(e.path)
          out.push(
            <Row
              key={e.path}
              depth={depth}
              icon={isOpen ? <FolderOpen {...icon} /> : <Folder {...icon} />}
              label={e.name}
              title={e.path}
              expanded={isOpen}
              onToggle={() => toggle(e.path)}
              onOpen={() => toggle(e.path)}
              menu={ctx.bind(t('Pasta {name}', { name: e.name }), () => codeFolderMenu(e.path, (d) => void newFile(d), menu))}
            />
          )
          if (isOpen) out.push(...level(e.path, depth + 1))
        } else {
          const openFile = () => openDoc({ kind: 'file', file: e.path })
          out.push(
            <Row
              key={e.path}
              depth={depth}
              icon={CODE_EXT.test(e.name) ? <FileCode {...icon} /> : <File {...icon} />}
              label={e.name}
              title={e.path}
              active={doc?.kind === 'file' && doc.file === e.path}
              onOpen={openFile}
              menu={ctx.bind(t('Arquivo {name}', { name: e.name }), () => codeFileMenu(e.path, openFile, menu))}
            />
          )
        }
      }
      if (listing.truncated) out.push(<p key={`more:${dir}`} className="px-2 py-1 text-[11px] text-faint">{t('A pasta tem mais arquivos do que a árvore mostra.')}</p>)
      return out
    }
    return level('', 0)
  }

  return { count, rows, newFile, reload, root: root && 'root' in root ? root.root : undefined }
}
