import { useEffect, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import type { AppSearchHit, AppSearchResult } from '@shared/ipc'
import { Badge, controlClass, cx, useToast } from '../../design-system'
import { openDoc } from '../../app/workspace/docs'
import { navigate } from '../../lib/navigate'
import { copyText } from '../../lib/clipboard'
import { t } from '../../i18n'

const KIND_LABEL: Record<AppSearchHit['kind'], string> = {
  section: t('página'),
  endpoint: t('endpoint'),
  connector: t('conector'),
  schema: t('schema'),
  flow: t('fluxo'),
  fact: t('código')
}

/** Abre o resultado onde ele se edita: a página na seção, o endpoint e o conector no Catálogo, o fluxo no Flow Studio. */
function openHit(hit: AppSearchHit): boolean {
  if (hit.kind === 'section') {
    const hash = hit.id.indexOf('#')
    openDoc({ kind: 'markdown', file: hit.file, ...(hash > 0 && { section: hit.id.slice(hash + 1) }) })
    return true
  }
  const ref = hit.id.slice(hit.id.indexOf(':') + 1)
  if (hit.kind === 'endpoint') {
    const slash = ref.lastIndexOf('/')
    navigate({ module: 'catalog', connectorId: ref.slice(0, slash), endpointId: ref.slice(slash + 1) })
    return true
  }
  if (hit.kind === 'connector') {
    navigate({ module: 'catalog', connectorId: ref })
    return true
  }
  if (hit.kind === 'flow') {
    navigate({ module: 'flows', flowId: ref })
    return true
  }
  return false
}

/**
 * A busca da Documentação (paridade com o `vvpost search` e o `search_docs`): páginas, catálogo e fatos do código por
 * relevância, tudo local. O resultado abre onde se edita; o fato do código copia a citação.
 */
export default function DocsSearch() {
  const [query, setQuery] = useState('')
  const [result, setResult] = useState<AppSearchResult | null>(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const notify = useToast()

  useEffect(() => {
    const text = query.trim()
    if (!text) {
      setResult(null)
      setError('')
      return
    }
    let live = true
    const timer = window.setTimeout(() => {
      void window.vvpost.searchDocs(text).then((r) => {
        if (!live) return
        setActive(0)
        if (r.ok) {
          setResult(r.value)
          setError('')
        } else setError(r.message)
      })
    }, 200)
    return () => {
      live = false
      window.clearTimeout(timer)
    }
  }, [query])

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open])

  const choose = (hit: AppSearchHit) => {
    if (openHit(hit)) return setOpen(false)
    void copyText(`\`${hit.id}\``, t('Citação')).then((m) => notify(m, 'success'))
  }
  const hits = result?.hits ?? []

  return (
    <div ref={box} className="relative" data-testid="docs-search">
      <label className="flex items-center gap-1">
        <Search size={14} aria-hidden className="text-muted" />
        <input
          type="search"
          aria-label={t('Buscar na documentação')}
          placeholder={t('Buscar nas páginas, no catálogo e no código')}
          className={cx('w-72', controlClass)}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setOpen(true)
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false)
            else if (e.key === 'ArrowDown') setActive((n) => Math.min(n + 1, hits.length - 1))
            else if (e.key === 'ArrowUp') setActive((n) => Math.max(n - 1, 0))
            else if (e.key === 'Enter' && hits[active]) choose(hits[active])
            else return
            e.preventDefault()
          }}
        />
      </label>
      {open && query.trim() && (result || error) && (
        <div className="absolute right-0 top-full z-30 mt-1 max-h-[60vh] w-[32rem] overflow-auto rounded border border-border bg-surface p-1 shadow-overlay">
          {error && <p className="p-2 text-warning">{error}</p>}
          {result?.semantic && (
            <p className="px-2 py-1 text-[11px] text-muted">
              {t('Busca por sentido indexando ({done}/{total}): por enquanto, só por palavra.', { done: result.semantic.done, total: result.semantic.total })}
            </p>
          )}
          {result && !hits.length && <p className="p-2 text-muted">{t('Nada casou: tente o nome do campo, da rota ou da tabela.')}</p>}
          <ul role="listbox" aria-label={t('Resultados da busca')}>
            {hits.map((h, i) => (
              <li key={h.id} role="option" aria-selected={i === active}>
                <button
                  type="button"
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(h)}
                  title={h.kind === 'fact' || h.kind === 'schema' ? t('Copiar a citação {id}', { id: h.id }) : h.id}
                  className={cx('flex w-full flex-col gap-0.5 rounded px-2 py-1 text-left', i === active && 'bg-elevated')}
                >
                  <span className="flex items-center gap-2">
                    <Badge tone={h.kind === 'section' ? 'info' : 'neutral'}>{KIND_LABEL[h.kind]}</Badge>
                    <span className="truncate font-medium">{h.title}</span>
                    {h.supersededBy !== undefined && <Badge tone="warning">{t('substituído')}</Badge>}
                  </span>
                  {h.snippet && <span className="line-clamp-2 text-[11px] text-muted">{h.snippet}</span>}
                  <span className="truncate font-mono text-[10px] text-muted">
                    {h.file}
                    {h.line && h.line > 1 ? `:${h.line}` : ''}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
