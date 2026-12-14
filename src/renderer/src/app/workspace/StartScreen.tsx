import { useState, type ReactNode } from 'react'
import { FileInput, FolderOpen, FolderPlus, History, Sparkles } from 'lucide-react'
import { Button, cx, formatShortcut, Shortcut, useToast } from '../../design-system'
import { useWorkspace, WORKSPACE_CHANGED } from '../../panels/useWorkspace'
import { navigate } from '../../lib/navigate'
import { showNewProject } from '../shell/NewProject'
import { showNewItemStep } from './NewItem'
import { createDirect, isStep, needsWorkspace, NEW_ITEM_OPTIONS } from './new-items'
import { t } from '../../i18n'

/**
 * A área de trabalho sem nenhuma aba aberta. Sem workspace, o centro da tela diz o que o VVPost faz
 * e aponta as quatro portas de entrada (projeto novo, pasta, importação e o projeto de demonstração), com a requisição avulsa
 * logo abaixo: quase tudo do modal Novo pede um projeto. Com workspace, os atalhos do modal Novo;
 * o que pede um nome ou um conector abre o modal já no passo do tipo.
 */
export function StartScreen(props: { onNewRequest: () => void; onReopen?: () => void }) {
  const ws = useWorkspace()
  const noWorkspace = !ws.workspace
  // O workspace é lido depois do primeiro paint: até lá, nada no centro (sem piscar uma tela e trocar pela outra).
  if (!ws.result) return <div className="h-full" data-start-screen="loading" />
  if (noWorkspace) return <Doors onNewRequest={props.onNewRequest} onOpenFolder={ws.open} onOpened={ws.reload} />
  return (
    <div className="flex h-full items-center justify-center overflow-auto p-8" data-start-screen>
      <div className="flex w-[min(40rem,100%)] flex-col gap-4">
        <div className="space-y-1 text-center">
          <h2 className="text-sm font-semibold text-fg">{t('Nada aberto')}</h2>
          <p className="text-xs text-muted">{t('Crie algo novo ou abra um item pelo explorador.')}</p>
        </div>
        <div role="list" aria-label={t('O que criar')} className="grid gap-1 sm:grid-cols-2">
          {NEW_ITEM_OPTIONS.map((o) => {
            const disabled = noWorkspace && needsWorkspace(o.kind)
            return (
              <div role="listitem" key={o.kind} className="flex">
                <button
                  type="button"
                  data-new-item={o.kind}
                  disabled={disabled}
                  title={disabled ? t('Abra um workspace antes') : undefined}
                  onClick={() => (isStep(o.kind) ? showNewItemStep(o.kind) : createDirect(o.kind, props.onNewRequest))}
                  className={cx(
                    'flex flex-1 items-start gap-2.5 rounded-[var(--radius-control)] border border-transparent p-2.5 text-left text-xs',
                    'hover:border-border hover:bg-elevated focus-visible:border-accent focus-visible:outline-none disabled:opacity-40'
                  )}
                >
                  <span className="mt-0.5 shrink-0 text-accent">{o.icon}</span>
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="flex items-center gap-2 text-[13px] font-medium text-fg">
                      {o.label}
                      {o.hint && <span className="text-[11px] font-normal text-faint">{formatShortcut(o.hint)}</span>}
                    </span>
                    <span className="text-muted">{o.description}</span>
                  </span>
                </button>
              </div>
            )
          })}
        </div>
        {props.onReopen && (
          <div className="flex justify-center">
            <Button size="sm" variant="ghost" icon={<History size={14} aria-hidden />} onClick={props.onReopen}>
              {t('Reabrir aba fechada')} <span className="text-faint">{formatShortcut(Shortcut.reopenTab)}</span>
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}

function Doors(props: { onNewRequest: () => void; onOpenFolder: () => void; onOpened: () => void }) {
  const toast = useToast()
  const [opening, setOpening] = useState(false)
  // A quarta porta: o projeto que vem com o app, copiado para Documentos/VVPost, com o segredo de
  // Development preenchido e a API de mentira rodando, para a primeira requisição sair sem configurar nada.
  const openDemo = () => {
    if (opening) return
    setOpening(true)
    void window.vvpost
      .openDemoProject()
      .then((r) => {
        if (!r.ok) return toast(r.message, 'danger')
        props.onOpened()
        window.dispatchEvent(new Event(WORKSPACE_CHANGED))
        if (r.value.api === 'busy')
          toast(t('Outro programa usa a porta 4010: as requisições do projeto de demonstração só respondem quando ela ficar livre.'), 'warning', { keep: true })
        else toast(t('Projeto de demonstração em {path}, com a API de mentira rodando.', { path: r.value.dir }), 'success', { copy: r.value.dir })
      })
      .finally(() => setOpening(false))
  }
  const doors: { id: string; icon: ReactNode; label: string; description: string; run: () => void }[] = [
    {
      id: 'new-project',
      icon: <FolderPlus size={22} aria-hidden />,
      label: t('Novo projeto'),
      description: t('A partir de um modelo, com ambiente e auth prontos para a primeira requisição.'),
      run: showNewProject
    },
    {
      id: 'open-folder',
      icon: <FolderOpen size={22} aria-hidden />,
      label: t('Abrir pasta'),
      description: t('Uma pasta de projeto VVPost, como um clone do repositório da equipe.'),
      run: props.onOpenFolder
    },
    {
      id: 'import',
      icon: <FileInput size={22} aria-hidden />,
      label: t('Importar'),
      description: t('Uma coleção do Postman, uma spec OpenAPI ou um pacote do VVPost, com a prévia antes de gravar.'),
      run: () => navigate({ module: 'import-export' })
    },
    {
      id: 'demo',
      icon: <Sparkles size={22} aria-hidden />,
      label: t('Projeto de demonstração'),
      description: t('Uma API de pagamentos com auth, cenários, fluxos e documentação, já rodando para explorar.'),
      run: openDemo
    }
  ]
  return (
    <div className="flex h-full items-center justify-center overflow-auto p-8" data-start-screen="doors">
      <div className="flex w-[min(44rem,100%)] flex-col gap-5">
        <div className="space-y-1 text-center">
          <h2 className="text-base font-semibold text-fg">{t('Comece por um projeto')}</h2>
          <p className="text-xs text-muted">
            {t('Um projeto guarda conectores, ambientes, cenários, fluxos e documentação numa pasta versionada no Git.')}
          </p>
        </div>
        <div role="list" aria-label={t('Como começar')} className="grid gap-3 sm:grid-cols-2">
          {doors.map((d) => (
            <div role="listitem" key={d.id} className="flex">
              <button
                type="button"
                data-start-door={d.id}
                onClick={d.run}
                disabled={opening}
                aria-busy={d.id === 'demo' && opening ? true : undefined}
                className={cx(
                  'flex flex-1 flex-col items-start gap-2 rounded-[var(--radius-card)] border border-border bg-panel p-4 text-left text-xs',
                  'hover:border-accent/60 hover:bg-elevated focus-visible:border-accent focus-visible:outline-none disabled:opacity-60'
                )}
              >
                <span className="text-accent">{d.icon}</span>
                <span className="text-sm font-medium text-fg">{d.label}</span>
                <span className="text-muted">{d.description}</span>
              </button>
            </div>
          ))}
        </div>
        <div className="flex justify-center">
          <Button size="sm" variant="ghost" onClick={props.onNewRequest}>
            {t('Ou faça uma requisição avulsa')} <span className="text-faint">{formatShortcut(Shortcut.newRequest)}</span>
          </Button>
        </div>
      </div>
    </div>
  )
}
