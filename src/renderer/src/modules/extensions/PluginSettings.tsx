import { useEffect, useState } from 'react'
import type { PluginInfo, PluginSettingsView } from '@shared/ipc'
import { buttonClass as buttonClassFor } from '../../design-system'
import { t } from '../../i18n'

const buttonClass = buttonClassFor('secondary', 'sm')
const fieldClass = 'w-full border px-2 py-1 text-xs'

type Field = NonNullable<PluginInfo['settings']>[number]

/**
 * As configurações de um plugin (contributes.settings) na aba dele: cada campo salva ao mudar, e o núcleo confere o
 * valor contra o manifesto (caminho que existe, opção da lista). Os valores ficam nesta máquina, fora do workspace.
 */
export function PluginSettings({ plugin }: { plugin: PluginInfo }) {
  const [view, setView] = useState<PluginSettingsView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    void window.vvpost.pluginSettings(plugin.id).then((r) => {
      if (!live) return
      if (r.ok) setView(r.value)
      else setError(r.message)
    })
    return () => {
      live = false
    }
  }, [plugin.id])

  const save = async (id: string, value: string | boolean | null) => {
    setBusy(true)
    const r = await window.vvpost.setPluginSettings(plugin.id, { [id]: value === '' ? null : value })
    setBusy(false)
    if (r.ok) {
      setView(r.value)
      setError(null)
    } else setError(r.message)
  }

  const pick = async (f: Field) => {
    const path = await window.vvpost.pickPluginSettingPath(f.type === 'folder' ? 'folder' : 'file')
    if (path) await save(f.id, path)
  }

  if (!view) return error ? <p className="mt-2 text-xs text-danger">{error}</p> : null
  return (
    <section aria-label={t('Configurações de {name}', { name: plugin.name })} className="mt-2 rounded border border-border p-2">
      <h4 className="text-xs font-semibold">{t('Configurações')}</h4>
      <p className="text-[11px] text-muted">{t('Ficam só nesta máquina, fora do workspace.')}</p>
      <div className="mt-2 space-y-2">
        {view.fields.map((f) => (
          <SettingField key={f.id} field={f} value={view.values[f.id]} missing={view.missing.includes(f.id)} busy={busy} onSave={(v) => void save(f.id, v)} onPick={() => void pick(f)} />
        ))}
      </div>
      {error && (
        <p role="alert" className="mt-2 text-xs text-danger">
          {error}
        </p>
      )}
    </section>
  )
}

function SettingField({
  field,
  value,
  missing,
  busy,
  onSave,
  onPick
}: {
  field: Field
  value: string | boolean | undefined
  missing: boolean
  busy: boolean
  onSave(value: string | boolean | null): void
  onPick(): void
}) {
  const [draft, setDraft] = useState(typeof value === 'string' ? value : '')
  useEffect(() => setDraft(typeof value === 'string' ? value : ''), [value])
  const label = field.title ?? field.id
  const hint = (
    <>
      {field.description && <span className="block text-[11px] text-muted">{field.description}</span>}
      {missing && <span className="block text-[11px] text-warning">{t('Obrigatória, sem valor')}</span>}
    </>
  )
  if (field.type === 'boolean') {
    return (
      <label className="flex items-start gap-2 text-xs">
        <input type="checkbox" aria-label={label} checked={value === true} disabled={busy} onChange={(e) => onSave(e.target.checked)} />
        <span>
          {label}
          {hint}
        </span>
      </label>
    )
  }
  if (field.type === 'select') {
    return (
      <label className="block text-xs">
        {label}
        <select aria-label={label} className={fieldClass} value={typeof value === 'string' ? value : ''} disabled={busy} onChange={(e) => onSave(e.target.value)}>
          <option value="">{t('(sem valor)')}</option>
          {(field.options ?? []).map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
        {hint}
      </label>
    )
  }
  const isPath = field.type === 'file' || field.type === 'folder'
  return (
    <div className="text-xs">
      <label className="block">
        {label}
        <input
          aria-label={label}
          className={`${fieldClass} ${isPath ? 'font-mono' : ''}`}
          value={draft}
          disabled={busy}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => draft !== (typeof value === 'string' ? value : '') && onSave(draft)}
          onKeyDown={(e) => e.key === 'Enter' && draft !== (typeof value === 'string' ? value : '') && onSave(draft)}
        />
      </label>
      {isPath && (
        <button type="button" className={`${buttonClass} mt-1`} disabled={busy} onClick={onPick}>
          {field.type === 'folder' ? t('Escolher pasta') : t('Escolher arquivo')}
        </button>
      )}
      {hint}
    </div>
  )
}
