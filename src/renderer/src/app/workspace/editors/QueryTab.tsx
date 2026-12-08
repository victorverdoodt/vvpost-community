import { useEffect, useMemo, useRef, useState } from 'react'
import { Database, Download, FileDown, FolderOpen, Loader2, Play, Save, ShieldAlert, Square, TableProperties } from 'lucide-react'
import type { ConfigFix, DatabaseDriverInstalled } from '@shared/ipc'
import type { Endpoint } from '@vvpost/schemas'
import { checkSql, compileSqlTemplates, sqlDialect, type CompiledSql, type SqlCheck, type SqlDialect } from '@vvpost/core/database/sql'
import { Button, CodeEditor, controlClass, EmptyState, ErrorNotice, formatMs, matchesShortcut, Shortcut, useContextMenu, usePromptDialog, useToast } from '../../../design-system'
import { ResultGrid, type GridField } from '../../../design-system/tables/ResultGrid'
import { useWorkspace, WORKSPACE_CHANGED } from '../../../panels/useWorkspace'
import { databaseConnectors, databaseEngine, paramText, paramValue, queryFolderOf, queryId, splitQueryName } from '../databases'
import { openDoc, RUN_QUERY, takeRun, type DocTab } from '../docs'
import { createDatabase } from '../new-database'
import { t } from '../../../i18n'

/** O que o driver devolve em data (packages/core/src/database/gate.ts, finishDatabaseResult). */
interface QueryData {
  rows: Record<string, unknown>[]
  fields: GridField[]
  rowCount: number
  truncated: boolean
  command?: string
  masked?: string[]
}

type Outcome = { ok: true; data: QueryData; ms: number } | { ok: false; code: string; message: string; fix?: ConfigFix; ms: number }

const selectClass = `max-w-56 ${controlClass}`

type ExportFormat = Parameters<typeof window.vvpost.exportDatabaseQuery>[0]['format']

/** Os formatos do menu Exportar; o CSV para Excel vai com ponto e vírgula e BOM, como o Excel em português abre. */
const exportChoices = (): { id: string; label: string; hint: string; format: ExportFormat; extra?: { delimiter?: string; bom?: boolean } }[] => [
  { id: 'csv', label: 'CSV', hint: '.csv', format: 'csv' },
  { id: 'csv-excel', label: t('CSV para o Excel (;)'), hint: '.csv', format: 'csv', extra: { delimiter: ';', bom: true } },
  { id: 'xlsx', label: t('Excel'), hint: '.xlsx', format: 'xlsx' },
  { id: 'tsv', label: 'TSV', hint: '.tsv', format: 'tsv' },
  { id: 'json', label: 'JSON', hint: '.json', format: 'json' },
  { id: 'jsonl', label: t('JSON Lines'), hint: '.jsonl', format: 'jsonl' },
  { id: 'sql', label: t('INSERT do SQL'), hint: '.sql', format: 'sql' },
  { id: 'markdown', label: t('Tabela Markdown'), hint: '.md', format: 'markdown' }
]

/** A compilação dos {{VAR}} em parâmetros (a mesma do motor), ou o motivo de não compilar. */
function compile(sql: string, dialect: SqlDialect): CompiledSql | { error: string } {
  try {
    return compileSqlTemplates(sql, dialect)
  } catch (err) {
    return { error: (err as Error).message }
  }
}

function parse(sql: string, dialect: SqlDialect): SqlCheck | null {
  try {
    return sql.trim() ? checkSql(sql, dialect) : null
  } catch {
    return null
  }
}

/**
 * Editor de consultas de um banco: o banco e o ambiente, o SQL com os parâmetros (:nome) que ele usa,
 * Ctrl+Enter roda pelo driver (com a trava de só leitura, o limite de linhas e a máscara de dado
 * pessoal do motor) e a grade mostra o resultado. Ctrl+S salva como consulta com nome no conector do
 * banco, que o fluxo, o CLI (vvpost db query banco.consulta) e os cenários usam.
 */
export default function QueryTab(props: { connectorId: string | null; endpointId?: string; folder?: string; tab: DocTab }) {
  const ws = useWorkspace()
  const notify = useToast()
  const dialog = usePromptDialog()
  const dbs = useMemo(() => databaseConnectors(ws.workspace?.connectors ?? []), [ws.workspace])
  const [connectorId, setConnectorId] = useState(props.connectorId)
  const [endpointId, setEndpointId] = useState(props.endpointId)
  const db = dbs.find((c) => c.id === connectorId) ?? (props.endpointId ? undefined : dbs[0])
  const endpoint = endpointId ? db?.endpoints.find((e) => e.id === endpointId) : undefined
  const engine = db ? databaseEngine(db) : undefined

  const [sql, setSql] = useState('')
  const [params, setParams] = useState<Record<string, string>>({})
  const [saved, setSaved] = useState({ sql: '', params: '{}' })
  const [loaded, setLoaded] = useState(!props.endpointId)
  const [running, setRunning] = useState<string | null>(null)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [installing, setInstalling] = useState(false)
  /** O download do driver falhou: o aviso oferece escolher a pasta com o pacote. */
  const [installFailed, setInstallFailed] = useState(false)
  const [exporting, setExporting] = useState<{ id: string; rows: number } | null>(null)
  const exportMenu = useContextMenu()
  const root = useRef<HTMLDivElement>(null)

  useEffect(
    () =>
      window.vvpost.onDatabaseExportProgress((p) => setExporting((cur) => (cur && cur.id === p.id ? { id: p.id, rows: p.rows } : cur))),
    []
  )

  // A consulta salva abre com o SQL e os parâmetros do arquivo (uma vez: depois vale o que se digitou).
  useEffect(() => {
    if (loaded || !endpoint) return
    const config = endpoint.plugin?.config ?? {}
    const text = typeof config['sql'] === 'string' ? config['sql'] : ''
    const values = config['params'] && typeof config['params'] === 'object' && !Array.isArray(config['params']) ? (config['params'] as Record<string, unknown>) : {}
    const shown = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, paramText(v)]))
    setSql(text)
    setParams(shown)
    setSaved({ sql: text, params: JSON.stringify(shown) })
    setLoaded(true)
  }, [endpoint, loaded])

  const dialect = sqlDialect(engine)
  const check = useMemo(() => parse(sql, dialect), [sql, dialect])
  const compiled = useMemo(() => compile(sql, dialect), [sql, dialect])
  const templates = 'templates' in compiled ? Object.entries(compiled.templates) : []
  const [showCompiled, setShowCompiled] = useState(false)
  const names = check?.params ?? []
  const used = Object.fromEntries(names.map((n) => [n, params[n] ?? '']))
  const dirty = loaded && (sql !== saved.sql || JSON.stringify(used) !== saved.params)
  const { setDirty } = props.tab
  useEffect(() => setDirty(dirty && !!sql.trim()), [dirty, sql, setDirty])

  const env = ws.environment
  /** A consulta salva sem mudança no SQL vai pelo id (a política da organização reconhece a consulta salva); o resto, como SQL. */
  const savedOrSql = (values: Record<string, unknown>) => {
    const params = names.length ? { params: values } : {}
    return endpoint && sql === saved.sql ? { query: endpoint.id, config: params } : { config: { sql, ...params } }
  }
  const run = async () => {
    if (!db || !engine || running || !sql.trim()) return
    if (check && check.statements > 1) return setOutcome({ ok: false, code: 'CONFIG_ERROR', message: t('um comando por consulta (este SQL tem {count})', { count: check.statements }), ms: 0 })
    if (check?.kind === 'write') {
      const go = await dialog.confirm({
        title: t('Escrever no banco?'),
        message: t('{reason} muda dados de {db} no ambiente {env}. Só roda onde o ambiente libera escrita (database.allowWrite), e nunca num ambiente protegido.', {
          reason: (check.reason ?? check.verb).toUpperCase(),
          db: db.name,
          env: env?.name ?? t('sem ambiente')
        }),
        confirmLabel: t('Executar'),
        danger: true
      })
      if (!go) return
    }
    const id = crypto.randomUUID()
    setRunning(id)
    const started = performance.now()
    try {
      const values = Object.fromEntries(names.map((n) => [n, paramValue(params[n] ?? '')]))
      const r = await window.vvpost.sendPluginRequest({
        id,
        adapter: engine,
        connectorId: db.id,
        ...(env && { environmentId: env.id }),
        ...savedOrSql(values)
      })
      const ms = r.ok ? r.response.timings.totalMs : r.timings.totalMs || performance.now() - started
      if (!r.ok) return setOutcome({ ok: false, code: r.error.code, message: r.error.message, ...(r.error.fix && { fix: r.error.fix }), ms })
      const data = JSON.parse(r.response.body) as QueryData
      setOutcome({ ok: true, data: { ...data, rows: data.rows ?? [], fields: data.fields ?? [] }, ms })
    } catch (err) {
      setOutcome({ ok: false, code: 'PLUGIN_ERROR', message: (err as Error).message, ms: performance.now() - started })
    } finally {
      setRunning(null)
    }
  }

  /** Grava o resultado inteiro num arquivo, lido do banco aos poucos (sem o limite de linhas da grade). */
  const exportAs = async (format: ExportFormat, extra: { delimiter?: string; bom?: boolean } = {}) => {
    if (!db || !engine || exporting || !sql.trim()) return
    if (check?.kind === 'write') return notify(t('Exportar vale só para consulta que lê ({reason} escreve).', { reason: (check.reason ?? check.verb).toUpperCase() }), 'danger')
    const id = crypto.randomUUID()
    setExporting({ id, rows: 0 })
    try {
      const values = Object.fromEntries(names.map((n) => [n, paramValue(params[n] ?? '')]))
      const r = await window.vvpost.exportDatabaseQuery({
        id,
        adapter: engine,
        connectorId: db.id,
        ...(env && { environmentId: env.id }),
        ...savedOrSql(values),
        format,
        name: endpoint?.name ?? db.name,
        ...extra
      })
      if (!r.ok) return notify(r.message, 'danger')
      if (!r.value) return
      const masked = r.value.masked.length ? ` ${t('Mascaradas: {columns}.', { columns: r.value.masked.join(', ') })}` : ''
      notify(`${t('{n} linha exportada para {file}.', { n: r.value.rows, file: r.value.file, plural: '{n} linhas exportadas para {file}.' })}${masked}`, 'success')
    } finally {
      setExporting(null)
    }
  }

  const exportEntries = () =>
    exportChoices().map((c) => ({ id: `export-${c.id}`, label: c.label, hint: c.hint, run: () => void exportAs(c.format, c.extra) }))

  const [readingSchema, setReadingSchema] = useState(false)
  /** Guarda as tabelas, colunas e chaves do banco no Git, para o {{> schema}} da documentação. */
  const refreshSchema = async () => {
    if (!db || !engine || readingSchema) return
    setReadingSchema(true)
    try {
      const r = await window.vvpost.refreshDatabaseSchema({ adapter: engine, connectorId: db.id, ...(env && { environmentId: env.id }) })
      if (!r.ok) return notify(r.message, 'danger')
      const where = r.value.changed
        ? t('{n} tabela em {file}.', { n: r.value.tables, file: r.value.file, plural: '{n} tabelas em {file}.' })
        : t('{file} já estava em dia.', { file: r.value.file })
      notify(`${where} ${t('Cite na documentação com {directive}.', { directive: `{{> schema ${db.id}}}` })}`, 'success')
    } finally {
      setReadingSchema(false)
    }
  }

  const install = async () => {
    if (!engine) return
    setInstalling(true)
    const r = await window.vvpost.installDatabaseDriver(engine)
    setInstalling(false)
    if (!r.ok) {
      setInstallFailed(true)
      return notify(r.message, 'danger')
    }
    setInstallFailed(false)
    notify(installedMessage(r.value), 'success')
    void run()
  }

  const installedMessage = (v: DatabaseDriverInstalled) =>
    v.jdbc
      ? t('Sem o driver oficial, o banco roda pela ponte JDBC: {jar}, com o Java de {java}.', { jar: v.jdbc.jar, java: v.jdbc.java })
      : v.from
        ? t('Driver {plugin} {version} instalado da pasta local ({file}).', { plugin: v.plugin, version: v.version, file: v.from })
        : t('Driver {plugin} {version} instalado.', { plugin: v.plugin, version: v.version })

  /** Sem rede: a pessoa aponta a pasta com o pacote oficial (conferido pelo mesmo SHA-256) ou com o .jar JDBC. */
  const installFrom = async () => {
    if (!engine) return
    setInstalling(true)
    const r = await window.vvpost.installDatabaseDriverFrom(engine)
    setInstalling(false)
    if (!r.ok) return notify(r.message, 'danger')
    if (!r.value) return
    setInstallFailed(false)
    notify(installedMessage(r.value), 'success')
    void run()
  }

  // "Executar" no explorador: a consulta salva roda assim que o editor carrega o SQL dela.
  const runLatest = useRef<() => void>(() => {})
  runLatest.current = () => void run()
  const dbId = db?.id
  const queryKey = endpoint?.id
  useEffect(() => {
    if (!loaded || !dbId || !queryKey) return
    const pending = () => {
      if (takeRun(dbId, queryKey)) runLatest.current()
    }
    pending()
    window.addEventListener(RUN_QUERY, pending)
    return () => window.removeEventListener(RUN_QUERY, pending)
  }, [loaded, dbId, queryKey])

  const save = async () => {
    if (!db || !engine || !sql.trim()) return
    let id = endpoint?.id
    let name = endpoint?.name
    let folder: string | undefined
    if (!id) {
      const typed = await dialog.prompt({
        title: t('Salvar a consulta'),
        message: t('Vira um arquivo .sql em databases/{db}/, com nome para o fluxo e o CLI. Para guardar numa pasta, escreva pasta/Nome.', { db: db.id }),
        label: t('Nome'),
        initial: props.folder ?? ''
      })
      if (!typed) return
      ;({ folder, name } = splitQueryName(typed, props.folder))
      if (!name) return
      id = queryId(name, db.endpoints.map((e) => e.id))
    }
    // Do arquivo, para não perder o que a grade não mostra (descrição, dicas, timeout); a consulta .sql vem do catálogo.
    const src = endpoint && !endpoint.sqlFile ? await window.vvpost.readConnector(db.id) : null
    if (src && !src.ok) return notify(src.message, 'danger')
    const original = src?.ok
      ? src.value.connector.endpoints?.find((e) => e.id === id)
      : endpoint?.sqlFile
        ? ({ id: endpoint.id, name: endpoint.name, ...(endpoint.description && { description: endpoint.description }), method: 'GET', path: endpoint.path, plugin: endpoint.plugin } as Endpoint)
        : undefined
    const { scenarios: _keep, ...rest } = original ?? ({} as Partial<Endpoint>)
    const config: Record<string, unknown> = { ...(original?.plugin?.config ?? {}), sql }
    if (names.length) config['params'] = Object.fromEntries(names.map((n) => [n, paramValue(params[n] ?? '')]))
    else delete config['params']
    const next: Endpoint = {
      method: 'GET',
      path: `/${id}`,
      ...rest,
      id,
      name: name!,
      plugin: { ...(original?.plugin ?? {}), adapter: original?.plugin?.adapter ?? engine, config }
    } as Endpoint
    const r = await window.vvpost.editProject([{ op: 'upsertEndpoint', connectorId: db.id, endpoint: next, ...(folder && { folder }) }])
    if (!r.ok) return notify(r.message, 'danger')
    setSaved({ sql, params: JSON.stringify(used) })
    const file = r.value.changed.find((path) => path.endsWith(`/${id}.sql`))
    notify(file ? t('Consulta {name} salva em {file}.', { name: name!, file }) : t('Consulta {name} salva em {db}.', { name: name!, db: db.name }), 'success')
    window.dispatchEvent(new Event(WORKSPACE_CHANGED))
    if (!endpoint) {
      setConnectorId(db.id)
      setEndpointId(id)
      props.tab.replace({ kind: 'query', connectorId: db.id, endpointId: id })
    }
  }

  const newDatabase = async () => {
    const id = await createDatabase(dialog, ws.workspace?.connectors.map((c) => c.id) ?? [], notify)
    if (id) {
      ws.reload()
      setConnectorId(id)
    }
  }

  if (!ws.workspace) return null
  if (!dbs.length)
    return (
      <>
        <EmptyState
          icon={<Database size={20} aria-hidden />}
          title={t('Nenhum banco no projeto')}
          description={t('Um banco é um conector com a baseUrl postgres://host:porta/banco e o usuário e a senha no cofre. O driver é baixado na primeira consulta.')}
        >
          <Button variant="primary" icon={<Database size={14} aria-hidden />} onClick={() => void newDatabase()}>
            {t('Nova conexão')}
          </Button>
        </EmptyState>
        {dialog.element}
      </>
    )

  const data = outcome?.ok ? outcome.data : null
  return (
    <div
      ref={root}
      className="flex h-full min-h-0 flex-col"
      onKeyDown={(e) => {
        if (matchesShortcut(e, Shortcut.run)) {
          e.preventDefault()
          void run()
        } else if (matchesShortcut(e, Shortcut.save)) {
          e.preventDefault()
          void save()
        }
      }}
    >
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-3 py-2 text-xs">
        <Database size={14} className="text-muted" aria-hidden />
        <select
          aria-label={t('Banco')}
          value={db?.id ?? ''}
          disabled={!!endpoint}
          title={endpoint ? t('A consulta salva fica no banco dela') : undefined}
          onChange={(e) => setConnectorId(e.target.value)}
          className={selectClass}
        >
          {!db && <option value="">{t('(banco não encontrado)')}</option>}
          {dbs.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select aria-label={t('Ambiente')} value={env?.id ?? ''} onChange={(e) => ws.selectEnvironment(e.target.value)} className={selectClass}>
          <option value="">{t('Nenhum')}</option>
          {ws.workspace.environments.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </select>
        {env?.protected && (
          <span className="inline-flex items-center gap-1 rounded border border-warning/50 px-1.5 py-0.5 text-warning" title={t('Ambiente protegido: o banco só aceita leitura')}>
            <ShieldAlert size={12} aria-hidden />
            {t('protegido')}
          </span>
        )}
        <span className="flex-1" />
        {running ? (
          <Button size="sm" icon={<Square size={14} aria-hidden />} onClick={() => void window.vvpost.cancelRequest(running)}>
            {t('Cancelar')}
          </Button>
        ) : (
          <Button size="sm" variant="primary" icon={<Play size={14} aria-hidden />} disabled={!db || !sql.trim()} onClick={() => void run()} title="Ctrl+Enter">
            {t('Executar')}
          </Button>
        )}
        <Button size="sm" icon={<Save size={14} aria-hidden />} disabled={!db || !sql.trim() || (!!endpoint && !dirty)} onClick={() => void save()} title="Ctrl+S">
          {endpoint ? t('Salvar') : t('Salvar como…')}
        </Button>
        {exporting ? (
          <Button size="sm" icon={<Square size={14} aria-hidden />} onClick={() => void window.vvpost.cancelRequest(exporting.id)}>
            {t('Parar a exportação ({n})', { n: exporting.rows })}
          </Button>
        ) : (
          <Button
            size="sm"
            icon={<FileDown size={14} aria-hidden />}
            disabled={!db || !sql.trim() || check?.kind === 'write'}
            aria-haspopup="menu"
            title={t('O resultado inteiro num arquivo, sem o limite de linhas da grade')}
            onClick={(e) => exportMenu.open(e.currentTarget, t('Exportar'), exportEntries())}
          >
            {t('Exportar')}
          </Button>
        )}
        {exportMenu.menu}
        {db && (
          <Button
            size="sm"
            icon={<TableProperties size={14} aria-hidden />}
            disabled={readingSchema}
            title={t('Lê as tabelas, colunas e chaves do banco e guarda no projeto, para citar na documentação')}
            onClick={() => void refreshSchema()}
          >
            {readingSchema ? t('Lendo o schema…') : t('Atualizar o schema')}
          </Button>
        )}
        {db && (
          <Button size="sm" onClick={() => openDoc({ kind: 'connector', connectorId: db.id })}>
            {t('Conexão')}
          </Button>
        )}
      </div>
      <div className="flex h-[38%] min-h-28 shrink-0 border-b border-border">
        <div className="flex min-w-0 flex-1 flex-col">
          {showCompiled && 'sql' in compiled ? (
            <CodeEditor value={compiled.sql} language="text" ariaLabel={t('SQL compilado')} className="min-h-0 flex-1" />
          ) : (
            <CodeEditor
              value={sql}
              onChange={setSql}
              language="text"
              ariaLabel={t('SQL')}
              placeholder={t('select id, status from pedidos where cliente_id = :cliente')}
              className="min-h-0 flex-1"
            />
          )}
          <div className="flex h-6 shrink-0 items-center gap-2 border-t border-border px-3 text-[11px] text-muted">
            {'error' in compiled ? (
              <span className="truncate text-danger" title={compiled.error}>
                {compiled.error}
              </span>
            ) : check ? (
              check.statements > 1 ? (
                <span className="text-danger">{t('Um comando por consulta ({count} aqui).', { count: check.statements })}</span>
              ) : check.kind === 'write' ? (
                <span className="text-warning">{t('Escreve no banco ({reason}): só onde o ambiente libera.', { reason: (check.reason ?? check.verb).toUpperCase() })}</span>
              ) : (
                <span>{t('Só lê: roda numa transação só leitura.')}</span>
              )
            ) : (
              <span>{t('Valores entram por parâmetro (:nome) ou {{VAR}}, nunca no texto do SQL.')}</span>
            )}
            <span className="flex-1" />
            {(templates.length > 0 || showCompiled) && (
              <button type="button" aria-pressed={showCompiled} onClick={() => setShowCompiled((v) => !v)} className="text-accent hover:underline">
                {showCompiled ? t('Editar o SQL') : t('Ver o SQL compilado')}
              </button>
            )}
          </div>
        </div>
        {(names.length > 0 || templates.length > 0) && (
          <aside aria-label={t('Parâmetros')} className="flex w-64 shrink-0 flex-col gap-2 overflow-y-auto border-l border-border p-3 text-xs">
            {templates.length > 0 && (
              <>
                <p className="font-medium text-muted">{t('Variáveis compiladas')}</p>
                <ul aria-label={t('Variáveis compiladas')} className="flex flex-col gap-1 font-mono text-[11px]">
                  {templates.map(([name, text]) => (
                    <li key={name} className="truncate" title={t('{text} vai ao banco como o parâmetro :{name}', { text, name })}>
                      <span className="text-accent">{text}</span> <span className="text-faint">→ :{name}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {names.length > 0 && <p className="font-medium text-muted">{t('Parâmetros')}</p>}
            {names.map((n) => (
              <label key={n} className="flex flex-col gap-1">
                <span className="font-mono text-faint">:{n}</span>
                <input
                  value={params[n] ?? ''}
                  onChange={(e) => setParams((p) => ({ ...p, [n]: e.target.value }))}
                  placeholder={t('texto, número ou null; {{VAR}} do ambiente')}
                  className={`rounded-[var(--radius-control)] bg-surface font-mono ${controlClass} border-border`}
                />
              </label>
            ))}
          </aside>
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col">
        {running && !outcome ? (
          <p className="flex items-center gap-2 p-4 text-xs text-muted">
            <Loader2 size={14} className="animate-spin" aria-hidden />
            {t('Executando…')}
          </p>
        ) : !outcome ? (
          <EmptyState icon={<Play size={20} aria-hidden />} title={t('Ctrl+Enter executa a consulta')} description={t('O resultado aparece aqui, numa grade: clique no cabeçalho ordena, arrastar a borda muda a largura, Ctrl+C copia a célula.')} />
        ) : !outcome.ok ? (
          <div className="p-3">
            <ErrorNotice
              title={t('A consulta não rodou')}
              code={outcome.code}
              message={outcome.message}
              {...(env && { environmentId: env.id })}
              {...(outcome.fix && { fix: outcome.fix })}
              {...(outcome.code === 'PLUGIN_UNAVAILABLE' && {
                fix: null,
                hint: installFailed
                  ? t('O download do driver falhou (sem rede ou bloqueado) e o DBeaver não tem o driver JDBC deste banco. Escolha a pasta com o pacote oficial (o VVPost confere o SHA-256) ou com o .jar do driver JDBC: a pasta fica lembrada.')
                  : t('O driver do banco ainda não está instalado. O VVPost baixa o pacote oficial e confere o SHA-256 antes de instalar.'),
                actions: (
                  <>
                    <Button size="sm" variant="primary" icon={installing ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Download size={14} aria-hidden />} disabled={installing} onClick={() => void install()}>
                      {installFailed ? t('Tentar baixar de novo') : t('Instalar o driver e executar')}
                    </Button>
                    {installFailed && (
                      <Button size="sm" icon={<FolderOpen size={14} aria-hidden />} disabled={installing} onClick={() => void installFrom()}>
                        {t('Escolher pasta com o driver')}
                      </Button>
                    )}
                  </>
                )
              })}
            />
          </div>
        ) : (
          <div className={running ? 'flex min-h-0 flex-1 flex-col opacity-60' : 'flex min-h-0 flex-1 flex-col'}>
            {data!.fields.length ? (
              <div className="min-h-0 flex-1">
                <ResultGrid fields={data!.fields} rows={data!.rows} masked={data!.masked ?? []} ariaLabel={t('Resultado da consulta')} onCopy={(what) => notify(what, 'success')} />
              </div>
            ) : (
              <p className="flex-1 p-4 text-xs text-muted">{t('{command}: {n} linha afetada.', { command: data!.command ?? 'OK', n: data!.rowCount, plural: '{command}: {n} linhas afetadas.' })}</p>
            )}
            <div className="flex h-6 shrink-0 items-center gap-3 border-t border-border px-3 text-[11px] text-muted" aria-live="polite">
              <span className="tabular-nums">{t('{n} linha', { n: data!.rows.length, plural: '{n} linhas' })}</span>
              <span className="tabular-nums">{formatMs(outcome.ms)}</span>
              {data!.truncated && <span className="text-warning">{t('cortado no limite de linhas do ambiente (database.rowLimit)')}</span>}
              {!!data!.masked?.length && <span className="text-info">{t('mascaradas: {cols}', { cols: data!.masked.join(', ') })}</span>}
            </div>
          </div>
        )}
      </div>
      {dialog.element}
    </div>
  )
}
