import { useEffect, useRef, useState } from 'react'
import { Database, ShieldAlert } from 'lucide-react'
import type { EnvironmentDatabase, ProjectEdit, SecretInventory } from '@shared/ipc'
import { Badge, Button, controlClass, cx, usePromptDialog } from '../../design-system'
import { t } from '../../i18n'

type InventoryEnvironment = SecretInventory['environments'][number]

/** Os padrões do core (database/gate.ts), para o texto de ajuda. */
const DEFAULT_ROW_LIMIT = 200
const MAX_ROW_LIMIT = 5000
const DEFAULT_TIMEOUT_MS = 10_000

type Protection = 'name' | 'on' | 'off'

/**
 * Configurações do ambiente que não são variáveis: a proteção (produção) e o bloco database
 * (escrita, linhas e tempo das consultas). É para onde leva o erro "o ambiente não libera escrita"
 * (ErrorNotice › configDestination): `field` destaca o campo que o erro citou.
 */
export function EnvironmentSettings(props: {
  env: InventoryEnvironment
  /** Campo do arquivo citado pelo erro (database.allowWrite, protected...): rola até ele e destaca. */
  field?: string | undefined
  /** Pedido de foco: muda a cada navegação, para rolar de novo ao mesmo campo. */
  focus?: number
  readOnly?: string | undefined
  onSave: (op: ProjectEdit, done: string) => Promise<boolean>
}) {
  const { env } = props
  const dialog = usePromptDialog()
  const initial = () => ({
    protection: (env.protectedSetting === undefined ? 'name' : env.protectedSetting ? 'on' : 'off') as Protection,
    allowWrite: env.database?.allowWrite === true,
    rowLimit: env.database?.rowLimit !== undefined ? String(env.database.rowLimit) : '',
    timeoutMs: env.database?.timeoutMs !== undefined ? String(env.database.timeoutMs) : ''
  })
  const [form, setForm] = useState(initial)
  const [saving, setSaving] = useState(false)
  const key = `${env.id}|${env.protectedSetting}|${JSON.stringify(env.database ?? {})}`
  // Outro ambiente ou o arquivo mudou (pelo app, pelo Git): o formulário volta ao que está gravado.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setForm(initial()), [key])

  const root = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!props.field && !props.focus) return
    const el = root.current?.querySelector<HTMLElement>(`[data-field="${CSS.escape(props.field ?? '')}"]`) ?? root.current
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    el?.querySelector<HTMLElement>('input, select')?.focus({ preventScroll: true })
  }, [props.field, props.focus])

  // Proteção efetiva: a do arquivo, ou pelo nome quando o arquivo não diz.
  const byName = env.protectedSetting === undefined ? !!env.protected : undefined
  const protectedNow = form.protection === 'on' || (form.protection === 'name' && (byName ?? false))
  const rowLimit = form.rowLimit.trim() ? Number(form.rowLimit) : undefined
  const timeoutMs = form.timeoutMs.trim() ? Number(form.timeoutMs) : undefined
  const rowLimitError = rowLimit !== undefined && (!Number.isInteger(rowLimit) || rowLimit < 1 || rowLimit > MAX_ROW_LIMIT) ? t('Um inteiro de 1 a {max}.', { max: MAX_ROW_LIMIT }) : null
  const timeoutError = timeoutMs !== undefined && (!Number.isInteger(timeoutMs) || timeoutMs < 1) ? t('Um inteiro em milissegundos, maior que zero.') : null
  const dirty = JSON.stringify(form) !== JSON.stringify(initial())

  const save = async () => {
    if (rowLimitError || timeoutError) return
    if (form.allowWrite && env.database?.allowWrite !== true) {
      const ok = await dialog.confirm({
        title: t('Liberar escrita no banco em {name}?', { name: env.name }),
        message: t('INSERT, UPDATE, DELETE e DDL passam a rodar nos bancos deste ambiente, pelo app, pelo CLI e pelo agente (que só usa ambientes não protegidos). A mudança vai para {file} e entra no próximo commit.', { file: env.file }),
        confirmLabel: t('Liberar escrita'),
        danger: true
      })
      if (!ok) return
    }
    if (form.protection === 'off' && env.protected) {
      const ok = await dialog.confirm({
        title: t('Tirar a proteção de {name}?', { name: env.name }),
        message: t('Sem a proteção, o agente pelo MCP e os webhooks disparam neste ambiente, e o app deixa de pedir confirmação. Use só se {name} não é produção.', { name: env.name }),
        confirmLabel: t('Tirar a proteção'),
        danger: true
      })
      if (!ok) return
    }
    const { credentials } = env.database ?? {}
    const database: EnvironmentDatabase = {
      ...(form.allowWrite && { allowWrite: true }),
      ...(rowLimit !== undefined && { rowLimit }),
      ...(timeoutMs !== undefined && { timeoutMs }),
      ...(credentials && { credentials })
    }
    setSaving(true)
    await props.onSave(
      {
        op: 'upsertEnvironment',
        environment: {
          id: env.id,
          name: env.name,
          protected: form.protection === 'name' ? null : form.protection === 'on',
          database: Object.keys(database).length ? database : null
        }
      },
      t('Configurações de {name} salvas em {file}.', { name: env.name, file: env.file })
    )
    setSaving(false)
  }

  const row = (field: string, label: string, control: React.ReactNode, hint: React.ReactNode) => (
    <div
      data-field={field}
      className={cx(
        'grid grid-cols-[180px_minmax(0,1fr)] items-start gap-3 rounded-[var(--radius-control)] px-2 py-2',
        props.field === field && 'bg-accent/10 ring-1 ring-accent/50'
      )}
    >
      <span className="pt-1.5 text-xs text-muted">{label}</span>
      <div className="flex min-w-0 flex-col gap-1">
        {control}
        <span className="text-[11px] text-muted">{hint}</span>
      </div>
    </div>
  )
  const disabled = !!props.readOnly || saving

  return (
    <section ref={root} id="environment-settings" aria-label={t('Configurações de {name}', { name: env.name })} className="mt-4 px-4 pb-4">
      <div className="flex items-center gap-2 py-2">
        <h3 className="text-[13px] font-semibold">{t('Configurações do ambiente')}</h3>
        <span className="text-xs text-muted">{env.file}</span>
        {protectedNow && (
          <Badge tone="warning">
            <ShieldAlert size={11} aria-hidden />
            {t('Protegido')}
          </Badge>
        )}
      </div>
      {props.readOnly && <p className="px-2 pb-2 text-xs text-muted">{props.readOnly}</p>}
      {row(
        'protected',
        t('Ambiente protegido'),
        <select
          className={controlClass}
          aria-label={t('Ambiente protegido')}
          value={form.protection}
          disabled={disabled}
          onChange={(e) => setForm({ ...form, protection: e.target.value as Protection })}
        >
          <option value="name">{byName === undefined ? t('Pelo nome') : byName ? t('Pelo nome (protegido)') : t('Pelo nome (não protegido)')}</option>
          <option value="on">{t('Sim, sempre')}</option>
          <option value="off">{t('Não')}</option>
        </select>,
        t('Produção: o agente e os webhooks só planejam e validam, o app pede confirmação a cada disparo e o banco só lê.')
      )}
      <div className="mt-2 flex items-center gap-2 px-2 text-xs font-medium text-fg">
        <Database size={13} aria-hidden className="text-muted" />
        {t('Bancos de dados')}
      </div>
      {row(
        'database.allowWrite',
        t('Escrita no banco'),
        <label className="flex items-center gap-2 pt-1.5 text-xs">
          <input type="checkbox" checked={form.allowWrite} disabled={disabled} onChange={(e) => setForm({ ...form, allowWrite: e.target.checked })} />
          {t('Liberar INSERT, UPDATE, DELETE e DDL')}
        </label>,
        protectedNow && form.allowWrite
          ? <span className="text-warning">{t('Num ambiente protegido a escrita nunca vale: o banco segue só leitura.')}</span>
          : t('Desligado, toda consulta roda numa transação só leitura (database.allowWrite).')
      )}
      {row(
        'database.rowLimit',
        t('Limite de linhas'),
        <input
          className={cx(controlClass, 'w-32')}
          inputMode="numeric"
          aria-label={t('Limite de linhas')}
          placeholder={String(DEFAULT_ROW_LIMIT)}
          value={form.rowLimit}
          disabled={disabled}
          onChange={(e) => setForm({ ...form, rowLimit: e.target.value })}
        />,
        rowLimitError ? <span className="text-danger">{rowLimitError}</span> : t('Linhas por consulta; o resto é cortado (padrão {n}).', { n: DEFAULT_ROW_LIMIT })
      )}
      {row(
        'database.timeoutMs',
        t('Tempo máximo (ms)'),
        <input
          className={cx(controlClass, 'w-32')}
          inputMode="numeric"
          aria-label={t('Tempo máximo (ms)')}
          placeholder={String(DEFAULT_TIMEOUT_MS)}
          value={form.timeoutMs}
          disabled={disabled}
          onChange={(e) => setForm({ ...form, timeoutMs: e.target.value })}
        />,
        timeoutError ? <span className="text-danger">{timeoutError}</span> : t('Quanto uma consulta pode levar no banco (padrão {n} ms).', { n: DEFAULT_TIMEOUT_MS })
      )}
      {row(
        'database.credentials',
        t('Credencial dinâmica'),
        env.database?.credentials && Object.keys(env.database.credentials).length ? (
          <ul className="flex flex-col gap-0.5 pt-1.5 font-mono text-xs">
            {Object.entries(env.database.credentials).map(([connector, ref]) => (
              <li key={connector}>
                {connector} → {ref}
              </li>
            ))}
          </ul>
        ) : (
          <span className="pt-1.5 text-xs text-muted">{t('Nenhuma')}</span>
        ),
        t('Usuário temporário por conector, do módulo VVPost Enterprise (database.credentials no arquivo do ambiente).')
      )}
      <div className="flex justify-end gap-2 px-2 pt-2">
        <Button size="sm" disabled={!dirty || disabled} onClick={() => setForm(initial())}>
          {t('Descartar')}
        </Button>
        <Button size="sm" variant="primary" disabled={!dirty || disabled || !!rowLimitError || !!timeoutError} onClick={() => void save()}>
          {t('Salvar configurações')}
        </Button>
      </div>
      {dialog.element}
    </section>
  )
}
