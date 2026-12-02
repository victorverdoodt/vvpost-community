import { useEffect, useState } from 'react'
import { Bookmark, Save } from 'lucide-react'
import type { ProfileView } from '@shared/ipc'
import { Badge, Button, controlClass, cx } from '../../design-system'
import { t } from '../../i18n'

// Perfis de execução na tela de Testes (docs/tests.md, Perfis): o seletor aplica ambientes, filtro,
// concorrência e massa de .vvpost/profiles.json; mexer depois marca o perfil como alterado, com
// Salvar e Salvar como perfil…. O último perfil escolhido é preferência desta máquina. As regras
// (o que o perfil escolhe, se a tela mudou, o perfil salvo) ficam em profile-rules.ts.

const PROFILE_KEY = 'vvpost.tests.profile'

/** Os perfis do projeto aberto, relidos quando o workspace muda. */
export function useProfiles(workspaceKey: unknown): [ProfileView[], (next: ProfileView[]) => void, string | null] {
  const [profiles, setProfiles] = useState<ProfileView[]>([])
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!workspaceKey) {
      setProfiles([])
      return
    }
    let live = true
    void window.vvpost.listProfiles().then((r) => {
      if (!live) return
      setProfiles(r.ok ? r.value : [])
      setError(r.ok ? null : r.message)
    })
    return () => {
      live = false
    }
  }, [workspaceKey])
  return [profiles, setProfiles, error]
}

/** O perfil escolhido, lembrado nesta máquina (não vai para o Git). */
export function useProfileChoice(): [string, (id: string) => void] {
  const [id, setId] = useState(() => {
    try {
      return localStorage.getItem(PROFILE_KEY) ?? ''
    } catch {
      return ''
    }
  })
  const set = (next: string) => {
    setId(next)
    try {
      if (next) localStorage.setItem(PROFILE_KEY, next)
      else localStorage.removeItem(PROFILE_KEY)
    } catch {
      // Sem armazenamento, vale só nesta sessão.
    }
  }
  return [id, set]
}

/** O seletor Perfil ao lado dos ambientes, com Salvar (no perfil alterado) e Salvar como perfil…. */
export function ProfileControl(props: {
  profiles: ProfileView[]
  value: string
  modified: boolean
  disabled: boolean
  error: string | null
  onPick: (id: string) => void
  onSave: () => void
  onSaveAs: () => void
}) {
  const active = props.profiles.find((p) => p.profile.id === props.value)
  const problems = active ? [...active.errors, ...active.warnings] : []
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-[10px] font-medium tracking-wider text-muted uppercase">{t('Perfil')}</span>
      <div className="flex h-8 items-center gap-1.5">
        <select
          aria-label={t('Perfil de execução')}
          title={props.error ?? active?.profile.description ?? t('Ambientes, filtro, concorrência e massa salvos em .vvpost/profiles.json')}
          className={cx(controlClass, 'h-8 max-w-48')}
          value={active ? props.value : ''}
          disabled={props.disabled}
          onChange={(e) => props.onPick(e.target.value)}
        >
          <option value="">{t('Nenhum')}</option>
          {props.profiles.map((p) => (
            <option key={p.profile.id} value={p.profile.id}>
              {p.profile.name}
            </option>
          ))}
        </select>
        {active && props.modified && <Badge tone="warning">{t('alterado')}</Badge>}
        {problems.length > 0 && (
          <Badge tone={active?.errors.length ? 'danger' : 'warning'} title={problems.join('\n')}>
            {t('{n} aviso', { n: problems.length, plural: '{n} avisos' })}
          </Badge>
        )}
        {props.error && (
          <Badge tone="danger" title={props.error}>
            {t('perfis inválidos')}
          </Badge>
        )}
        {active && props.modified && (
          <Button size="sm" icon={<Save size={13} aria-hidden />} disabled={props.disabled} onClick={props.onSave}>
            {t('Salvar')}
          </Button>
        )}
        <Button size="sm" variant="ghost" icon={<Bookmark size={13} aria-hidden />} disabled={props.disabled || !!props.error} onClick={props.onSaveAs}>
          {t('Salvar como perfil…')}
        </Button>
      </div>
    </div>
  )
}
