import { useEffect, useRef, useState } from 'react'
import { CloudDownload, Plus, Search } from 'lucide-react'
import type { ProjectGitRequest } from '@shared/ipc'
import { Button, cx, ErrorNotice } from '../../design-system'
import { t } from '../../i18n'
import { GitHubAccount } from './GitHubAccount'

/** O exemplo de pasta do clone: nome de pasta, igual nos dois idiomas. */
const CODE_DIR = 'codigo' // i18n-ignore

interface Repo {
  fullName: string
  private: boolean
  description: string | null
}

/**
 * O conector Git no Explorador: "Escolher do conector" lista os repositórios do GitHub da conta (a do VVPost ou a da máquina), com
 * busca, e clona o escolhido no projeto (ou na raiz, para o Compartilhado); "Criar no GitHub" cria um repositório novo,
 * privado por padrão, e liga. Push fica com a pessoa, pelo painel Git.
 */
export function RepoPicker(props: {
  mode: 'clone' | 'create'
  project: string
  projectName: string
  onClose: () => void
  onRun: (req: ProjectGitRequest, done: string) => Promise<void>
}) {
  const [mode, setMode] = useState(props.mode)
  const [query, setQuery] = useState('')
  const [repos, setRepos] = useState<Repo[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [chosen, setChosen] = useState<string | null>(null)
  const [pasta, setPasta] = useState(props.project === '/' ? '.' : '')
  const [name, setName] = useState(props.project === '/' ? '' : props.project)
  const [priv, setPriv] = useState(true)
  // Entrou no GitHub pelo painel: a lista lê de novo.
  const [rev, setRev] = useState(0)
  const restore = useRef(document.activeElement as HTMLElement | null)

  useEffect(() => {
    const back = restore.current
    return () => back?.focus()
  }, [])
  useEffect(() => {
    if (mode !== 'clone') return
    const timer = setTimeout(() => {
      setError(null)
      void window.vvpost.projectGit({ op: 'list', ...(query.trim() && { query: query.trim() }) }).then((r) => {
        if (!r.ok) {
          setRepos([])
          return setError(r.message)
        }
        setRepos(((r.value as { repos?: Repo[] }).repos ?? []).slice(0, 100))
      })
    }, 250)
    return () => clearTimeout(timer)
  }, [mode, query, rev])

  const submit = () => {
    if (mode === 'clone' && chosen) {
      void props.onRun(
        { op: 'clone', project: props.project, repo: chosen, ...(props.project !== '/' && pasta.trim() && { pasta: pasta.trim() }) },
        t('{repo} clonado em {name}.', { repo: chosen, name: props.projectName })
      )
    } else if (mode === 'create' && name.trim()) {
      void props.onRun(
        { op: 'create', project: props.project, name: name.trim(), private: priv, ...(props.project !== '/' && pasta.trim() && { pasta: pasta.trim() }) },
        t('Repositório {name} criado no GitHub e ligado a {project}. O push fica no painel Git.', { name: name.trim(), project: props.projectName })
      )
    }
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center bg-black/50 pt-[12vh]" onMouseDown={props.onClose}>
      <form
        role="dialog"
        aria-modal="true"
        aria-label={mode === 'clone' ? t('Escolher do conector Git') : t('Criar no GitHub')}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            props.onClose()
          }
        }}
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
        className="flex max-h-[76vh] w-[min(34rem,92vw)] flex-col gap-3 overflow-auto rounded-[var(--radius-card)] bg-elevated p-4 text-xs shadow-[var(--shadow-overlay)]"
      >
        <h2 className="text-[13px] font-semibold text-fg">{t('Git de {name}', { name: props.projectName })}</h2>
        <GitHubAccount onChange={() => setRev((r) => r + 1)} />
        <div role="tablist" className="flex gap-1">
          {(['clone', 'create'] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => setMode(m)}
              className={cx('flex h-7 items-center gap-1.5 rounded-[var(--radius-control)] border px-2', mode === m ? 'border-accent bg-accent/10 text-fg' : 'border-border text-muted hover:text-fg')}
            >
              {m === 'clone' ? <CloudDownload size={14} aria-hidden /> : <Plus size={14} aria-hidden />}
              {m === 'clone' ? t('Escolher do conector') : t('Criar no GitHub')}
            </button>
          ))}
        </div>
        {mode === 'clone' ? (
          <>
            <label className="flex items-center gap-2 rounded-[var(--radius-control)] border border-border px-2">
              <Search size={14} aria-hidden className="text-faint" />
              <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('Buscar por dono/nome')} aria-label={t('Buscar repositório')} className="h-7 flex-1 bg-transparent outline-none" />
            </label>
            <ul role="listbox" aria-label={t('Repositórios do GitHub')} className="flex max-h-64 flex-col overflow-auto">
              {repos === null && <li className="p-2 text-muted">{t('Carregando os repositórios…')}</li>}
              {repos?.length === 0 && !error && <li className="p-2 text-muted">{t('Nenhum repositório com “{query}”.', { query })}</li>}
              {repos?.map((r) => (
                <li
                  key={r.fullName}
                  role="option"
                  aria-selected={chosen === r.fullName}
                  tabIndex={0}
                  onClick={() => setChosen(r.fullName)}
                  onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setChosen(r.fullName))}
                  className={cx('flex cursor-pointer flex-col rounded-[var(--radius-control)] px-2 py-1', chosen === r.fullName ? 'bg-accent/15 text-fg' : 'hover:bg-border/40')}
                >
                  <span className="font-medium">
                    {r.fullName}
                    {r.private && <span className="ml-1.5 text-[10px] text-faint">{t('privado')}</span>}
                  </span>
                  {r.description && <span className="truncate text-muted">{r.description}</span>}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <>
            <label className="flex flex-col gap-1">
              <span className="text-muted">{t('Nome do repositório')}</span>
              <input autoFocus value={name} onChange={(e) => setName(e.target.value)} className="h-7 rounded-[var(--radius-control)] border border-border bg-transparent px-2" />
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={priv} onChange={(e) => setPriv(e.target.checked)} />
              {t('Privado')}
            </label>
          </>
        )}
        {props.project !== '/' && (
          <label className="flex flex-col gap-1">
            <span className="text-muted">{t('Pasta do Git dentro do projeto (vazio: {hint})', { hint: mode === 'clone' ? t('o nome do repositório') : t('a pasta do projeto') })}</span>
            <input value={pasta} onChange={(e) => setPasta(e.target.value)} placeholder={mode === 'clone' ? CODE_DIR : '.'} className="h-7 rounded-[var(--radius-control)] border border-border bg-transparent px-2 font-mono" />
          </label>
        )}
        {error && <ErrorNotice compact title={t('O conector Git não respondeu')} code="GIT_CONNECTOR" message={error} hint={t('Entre com a conta do GitHub logo acima e a lista lê de novo.')} />}
        <div className="flex justify-end gap-2">
          <Button type="button" size="sm" variant="ghost" onClick={props.onClose}>
            {t('Cancelar')}
          </Button>
          <Button type="submit" size="sm" variant="primary" disabled={mode === 'clone' ? !chosen : !name.trim()}>
            {mode === 'clone' ? t('Clonar e ligar') : t('Criar e ligar')}
          </Button>
        </div>
      </form>
    </div>
  )
}
