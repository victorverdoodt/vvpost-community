import { useEffect, useState } from 'react'
import { t } from '../../i18n'
import { navigate } from '../../lib/navigate'
import { pluginPanelId } from '../../panels/plugin-panels'

const target = { pluginId: 'vvpost-vvbuilder', pageId: 'console', session: 'extensions' }
type State = 'checking' | 'offline' | 'ready' | 'busy' | 'changing' | 'starting' | 'applying' | 'done' | 'error'
type Update = { state: State; step?: string; startedAt?: number }

export function BuilderUpdate({ close }: { close(): void }) {
  const [update, setUpdate] = useState<Update>({ state: 'checking' })
  const [waiting, setWaiting] = useState(false)
  const { state, step } = update
  useEffect(() => {
    let cancelled = false
    let timer: number | undefined
    async function check() {
      try {
        if (state === 'applying') {
          const result = await window.vvpost.pluginPageContainers({ ...target, op: 'status' })
          if (cancelled) return
          if (!result.ok) throw new Error(result.message)
          const { status } = result.value as { status: { op?: { startedAt: number; running: boolean; error?: string; step: string } } }
          const op = status.op
          if (!op || op.startedAt !== update.startedAt) throw new Error(t('Confira o resultado em Instalação.'))
          if (op.error) throw new Error(op.error)
          setUpdate(op.running ? { ...update, step: op.step } : { state: 'done' })
          return
        }
        const result = await window.vvpost.pluginPageContainers({ ...target, op: 'builderCheck' })
        if (cancelled) return
        if (!result.ok) throw new Error(result.message)
        const next = result.value as Update
        if (waiting && next.state === 'ready') {
          setWaiting(false)
          await apply()
        } else {
          if (next.state !== 'busy' && next.state !== 'changing') setWaiting(false)
          setUpdate(next)
        }
      } catch {
        if (!cancelled) {
          setWaiting(false)
          setUpdate({ state: 'error' })
        }
      }
    }
    if (state === 'checking') void check()
    else if (state === 'applying' || waiting) timer = window.setTimeout(check, state === 'applying' ? 3000 : 15000)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [update, waiting])

  async function apply() {
    setUpdate({ state: 'starting' })
    try {
      const result = await window.vvpost.pluginPageContainers({ ...target, op: 'builderApply' })
      if (!result.ok) throw new Error(result.message)
      setUpdate(result.value as Update)
    } catch {
      setUpdate({ state: 'error' })
    }
  }
  const labels: Record<State, string> = {
    checking: t('Verificando o VVBuilder local…'),
    offline: t('O plugin será aplicado na próxima inicialização do VVBuilder local.'),
    ready: t('Nenhuma tarefa em andamento. Reinicie o VVBuilder local para aplicar os plugins.'),
    busy: t('Há trabalho na fila ou em execução. Você pode esperar sem interromper o agente.'),
    changing: step || t('O VVBuilder está sendo atualizado.'),
    starting: t('Preparando atualização…'),
    applying: step || t('Aplicando plugins…'),
    done: t('Atualização do VVBuilder concluída.'),
    error: t('Não foi possível confirmar a atualização. Confira a instalação do VVBuilder local.')
  }
  const setup = state === 'offline' || state === 'error' || state === 'changing'
  return <section className="mt-2 space-y-2 text-xs">
    <strong>{t('VVBuilder')}</strong>
    <p role="status">{waiting ? t('Aguardando a fila terminar. Mantenha esta tela aberta para reiniciar automaticamente.') : labels[state]}</p>
    <div className="flex flex-wrap gap-3">
      {state === 'ready' && <button className="font-semibold text-accent" onClick={() => void apply()}>{t('Reiniciar agora')}</button>}
      {state === 'busy' && !waiting && <button className="font-semibold text-accent" onClick={() => setWaiting(true)}>{t('Reiniciar quando terminar')}</button>}
      {setup && <button className="text-accent" onClick={() => navigate({ module: pluginPanelId(target.pluginId, target.pageId), route: 'instalacao' })}>{t('Abrir instalação')}</button>}
      {(state === 'error' || state === 'changing') && !waiting && <button onClick={() => setUpdate({ state: 'checking' })}>{t('Verificar novamente')}</button>}
      <button onClick={close}>{waiting ? t('Cancelar espera') : state === 'ready' || state === 'busy' ? t('Mais tarde') : t('Fechar')}</button>
    </div>
  </section>
}
