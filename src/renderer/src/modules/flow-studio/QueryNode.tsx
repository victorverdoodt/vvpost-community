import { useMemo } from 'react'
import type { CatalogConnector, Flow, FlowNodeResult, FlowPlugin } from '@shared/ipc'
import { checkSql, compileSqlTemplates, sqlDialect, type SqlDialect } from '@vvpost/core/database/sql'
import type { Endpoint } from '@vvpost/schemas'
import { DATABASE_ADAPTERS, databaseConnectors, databaseEngine, isQueryEndpoint, paramText, paramValue, queryFolderOf, queryId, splitQueryName } from '../../app/workspace/databases'
import { openDoc } from '../../app/workspace/docs'
import { Button, usePromptDialog, useToast } from '../../design-system'
import { WORKSPACE_CHANGED } from '../../panels/useWorkspace'
import { ResultGrid } from '../../design-system/tables/ResultGrid'
import { Field, Prop, selectClass } from './parts'
import { TemplateInput } from './TemplateInput'
import type { KnownOutputs } from './model'
import { t } from '../../i18n'

/**
 * O nó Consulta do Flow Studio: um nó de plugin com o adapter do driver de banco (docs/databases.md,
 * Nos fluxos). Leva o SQL escrito no nó ou uma consulta salva do banco (plugin.query; um .sql em
 * databases/<banco>/ ou um endpoint do conector), e o SQL do nó vira consulta salva ali mesmo, com os
 * parâmetros por {{ $nodes... }} e {{VAR}}; a saída em $nodes.<nó>.data é { rows, fields, rowCount, truncated }.
 */

/** Um nó de plugin que fala com um banco (o adapter de um driver oficial). */
export const isQueryPlugin = (plugin: FlowPlugin): boolean => !!plugin.adapter && DATABASE_ADAPTERS.has(plugin.adapter)

type Params = Record<string, unknown>

const asParams = (v: unknown): Params => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Params) : {})

/** Os :nome do SQL que a pessoa preenche (os {{...}} do texto viram parâmetro sozinhos). */
function paramNames(sql: string, dialect: SqlDialect): string[] {
  try {
    const compiled = compileSqlTemplates(sql, dialect)
    return checkSql(compiled.sql, dialect).params.filter((n) => !(n in compiled.templates))
  } catch {
    return checkSql(sql, dialect).params
  }
}

export function QueryNodeEditor({
  plugin,
  connectors,
  installed,
  ancestors,
  outputs,
  onChange
}: {
  plugin: FlowPlugin
  connectors: CatalogConnector[]
  /** O driver do adapter está ligado; sem ele, o app baixa o oficial quando o fluxo roda. */
  installed: boolean
  ancestors: readonly string[]
  outputs: KnownOutputs
  onChange(plugin: FlowPlugin): void
}) {
  const databases = useMemo(() => databaseConnectors(connectors), [connectors])
  const connector = databases.find((c) => c.id === plugin.connector)
  const queries = connector?.endpoints.filter(isQueryEndpoint) ?? []
  const saved = plugin.query ? queries.find((q) => q.id === plugin.query) : undefined
  const config = plugin.config ?? {}
  const savedConfig = saved?.plugin?.config ?? {}
  const sql = plugin.query ? (typeof savedConfig['sql'] === 'string' ? savedConfig['sql'] : '') : typeof config['sql'] === 'string' ? config['sql'] : ''
  const names = paramNames(sql, sqlDialect(plugin.adapter))
  const own = asParams(config['params'])
  const defaults = asParams(savedConfig['params'])

  const setConfig = (next: Params) => {
    const { config: _, ...rest } = plugin
    onChange(Object.keys(next).length ? { ...rest, config: next } : rest)
  }
  const setParam = (name: string, text: string) => {
    const params = { ...own }
    if (text === '') delete params[name]
    else params[name] = paramValue(text)
    const { params: _, ...rest } = config
    setConfig(Object.keys(params).length ? { ...rest, params } : rest)
  }
  const setConnector = (id: string) => {
    const next = databases.find((c) => c.id === id)
    const { connector: _c, query: _q, ...rest } = plugin
    onChange({ ...rest, ...(id && { connector: id }), adapter: (next && databaseEngine(next)) ?? plugin.adapter ?? 'postgres' })
  }
  const setQuery = (id: string) => {
    // Sem o config do nó: o sql sai, e o resto (params, rowLimit) volta abaixo, quando houver.
    const { query: _q, config: _c, ...rest } = plugin
    const { sql: _s, ...withoutSql } = config
    if (id) onChange({ ...rest, query: id, ...(Object.keys(withoutSql).length && { config: withoutSql }) })
    // De volta ao SQL do nó: começa pelo SQL da consulta que estava escolhida.
    else onChange({ ...rest, config: { ...withoutSql, sql } })
  }
  const rowLimit = typeof config['rowLimit'] === 'number' ? String(config['rowLimit']) : ''
  const dialog = usePromptDialog()
  const notify = useToast()
  // As consultas por pasta (databases/<banco>/<pasta>/), como no explorador: as da raiz primeiro.
  const groups = useMemo(() => {
    const by = new Map<string, typeof queries>()
    for (const q of queries) {
      const folder = connector ? queryFolderOf(connector.id, q) : ''
      by.set(folder, [...(by.get(folder) ?? []), q])
    }
    return [...by].sort(([a], [b]) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b)))
  }, [queries, connector])
  /** O SQL do nó vira um .sql do banco (databases/<banco>/<pasta>/<id>.sql), e o nó passa a usar a consulta. */
  const saveAsQuery = async () => {
    if (!connector || !sql.trim()) return
    const typed = await dialog.prompt({
      title: t('Nova consulta'),
      message: t('Vira um arquivo .sql em databases/{db}/ e o nó passa a usar a consulta. Para guardar numa pasta, escreva pasta/Nome.', { db: connector.id }),
      label: t('Nome'),
      confirmLabel: t('Salvar')
    })
    if (!typed) return
    const { folder, name } = splitQueryName(typed)
    if (!name) return
    const id = queryId(name, connector.endpoints.map((e) => e.id))
    const endpoint: Endpoint = { id, name, method: 'GET', path: `/${id}`, plugin: { adapter: plugin.adapter ?? databaseEngine(connector) ?? 'postgres', config: { sql } } }
    const r = await window.vvpost.editProject([{ op: 'upsertEndpoint', connectorId: connector.id, endpoint, ...(folder && { folder }) }])
    if (!r.ok) return notify(r.message, 'danger')
    window.dispatchEvent(new Event(WORKSPACE_CHANGED))
    setQuery(id)
    const file = r.value.changed.find((path) => path.endsWith(`/${id}.sql`))
    notify(file ? t('Consulta {name} salva em {file}.', { name, file }) : t('Consulta {name} salva em {db}.', { name, db: connector.name }), 'success')
  }

  return (
    <>
      {!installed && (
        <p className="text-[11px] text-muted">
          {t('O driver {adapter} ainda não está instalado: o app baixa o driver oficial quando o fluxo rodar.', { adapter: plugin.adapter ?? '' })}
        </p>
      )}
      <Field label={t('Banco')} hint={t('O conector do banco: a baseUrl, o usuário e a senha do cofre.')}>
        <Prop path="plugin.connector">
          <select aria-label={t('Banco do nó')} className={selectClass} value={plugin.connector ?? ''} onChange={(e) => setConnector(e.target.value)}>
            <option value="">{databases.length ? t('Escolha o banco') : t('Nenhum banco no catálogo')}</option>
            {databases.map((c) => (
              <option key={c.id} value={c.id} disabled={!!c.error}>
                {c.name}
              </option>
            ))}
          </select>
        </Prop>
      </Field>
      <Field label={t('Consulta')}>
        <Prop path="plugin.query">
          <select aria-label={t('Consulta do nó')} className={selectClass} value={plugin.query ?? ''} onChange={(e) => setQuery(e.target.value)}>
            <option value="">{t('SQL escrito neste nó')}</option>
            {groups.map(([folder, list]) =>
              folder ? (
                <optgroup key={folder} label={folder}>
                  {list.map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.name}
                    </option>
                  ))}
                </optgroup>
              ) : (
                list.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.name}
                  </option>
                ))
              )
            )}
            {plugin.query && !saved && <option value={plugin.query}>{t('{id} (não está no conector)', { id: plugin.query })}</option>}
          </select>
        </Prop>
      </Field>
      {plugin.query ? (
        <Field label="SQL" hint={t('Da consulta salva. Para mudar, edite a consulta ou escreva o SQL no nó.')}>
          <pre aria-label={t('SQL da consulta salva')} className="max-h-40 overflow-auto whitespace-pre-wrap break-all rounded bg-surface p-2 font-mono text-[11px]">
            {sql || t('(sem SQL)')}
          </pre>
        </Field>
      ) : (
        <Field label="SQL" hint={t('Valores por :nome ou {{ $nodes... }} e {{VAR}}: vão ao banco como parâmetro, nunca no texto do comando.')}>
          <Prop path="plugin.config.sql">
            <TemplateInput
              label="SQL"
              multiline
              rows={6}
              value={sql}
              ancestors={ancestors}
              outputs={outputs}
              placeholder={t('select id, status from pedidos where cliente_id = :cliente')}
              onChange={(text) => setConfig({ ...config, sql: text })}
            />
          </Prop>
        </Field>
      )}
      {/* Fora do <label> do Field: dentro dele, o botão levaria o nome do campo. */}
      {plugin.query
        ? saved &&
          connector && (
            <Button size="sm" className="self-start" onClick={() => openDoc({ kind: 'query', connectorId: connector.id, endpointId: saved.id })} title={saved.sqlFile}>
              {t('Abrir no editor de consultas')}
            </Button>
          )
        : (
            <Button
              size="sm"
              className="self-start"
              disabled={!connector || !sql.trim()}
              title={connector ? t('Grava o SQL como consulta .sql em databases/{db}/ e o nó passa a usar ela', { db: connector.id }) : t('Escolha o banco')}
              onClick={() => void saveAsQuery()}
            >
              {t('Salvar como consulta…')}
            </Button>
          )}
      {dialog.element}
      {names.map((name) => (
        <Field key={name} label={`:${name}`}>
          <Prop path={`plugin.config.params.${name}`}>
            <TemplateInput
              label={t('Parâmetro {name}', { name })}
              value={name in own ? paramText(own[name]) : ''}
              ancestors={ancestors}
              outputs={outputs}
              placeholder={name in defaults ? paramText(defaults[name]) : t('valor, {{ $nodes... }} ou null')}
              onChange={(text) => setParam(name, text)}
            />
          </Prop>
        </Field>
      ))}
      <Field label={t('Linhas no máximo')} hint={t('Menor que o limite do ambiente (padrão 200).')}>
        <input
          aria-label={t('Linhas no máximo')}
          type="number"
          min={1}
          className={selectClass}
          value={rowLimit}
          onChange={(e) => {
            const { rowLimit: _, ...rest } = config
            const n = Number(e.target.value)
            setConfig(e.target.value && Number.isInteger(n) && n > 0 ? { ...rest, rowLimit: n } : rest)
          }}
        />
      </Field>
    </>
  )
}

interface QueryData {
  rows: Record<string, unknown>[]
  fields: { name: string; type?: string }[]
  rowCount: number
  truncated?: boolean
  command?: string
  masked?: string[]
}

/** A saída de um driver de banco ({ rows, fields, rowCount }). */
export function queryData(output: FlowNodeResult['output']): QueryData | undefined {
  const data = output?.data as Partial<QueryData> | undefined
  return data && Array.isArray(data.rows) && Array.isArray(data.fields) && typeof data.rowCount === 'number' ? (data as QueryData) : undefined
}

/** O resultado do nó Consulta na grade, como no editor de consultas. */
export function QueryResultGrid({ data }: { data: QueryData }) {
  if (!data.fields.length) {
    return <p className="text-muted">{t('{command}: {n} linha afetada.', { command: data.command ?? 'OK', n: data.rowCount, plural: '{command}: {n} linhas afetadas.' })}</p>
  }
  return (
    <div className="flex flex-col gap-1">
      <div className="h-56 min-h-0 border border-border">
        <ResultGrid fields={data.fields} rows={data.rows} masked={data.masked ?? []} ariaLabel={t('Resultado da consulta do nó')} />
      </div>
      <span className="text-[11px] text-muted" aria-live="polite">
        {t('{n} linha', { n: data.rows.length, plural: '{n} linhas' })}
        {data.truncated ? ` · ${t('cortado no limite de linhas')}` : ''}
      </span>
    </div>
  )
}

/**
 * A transação de teste do fluxo (database.rollback), com nenhum nó selecionado: aparece quando o fluxo
 * tem um nó Consulta.
 */
export function FlowDatabaseSettings({ flow, onChange }: { flow: Flow; onChange(flow: Flow): void }) {
  if (!flow.nodes.some((n) => n.type === 'plugin' && isQueryPlugin(n.plugin)) && !flow.database) return null
  const on = flow.database?.rollback === true
  return (
    <section aria-label={t('Banco de dados do fluxo')} className="mb-4 flex flex-col gap-1 text-xs">
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => {
            const { database: _, ...rest } = flow
            onChange(e.target.checked ? { ...rest, database: { rollback: true } } : rest)
          }}
        />
        <span className="font-semibold text-fg">{t('Transação de teste')}</span>
      </label>
      <p className="text-[11px] text-muted">
        {t('As consultas de cada banco rodam numa transação só, desfeita no fim do fluxo, mesmo com falha: prepara a massa e confere sem sujar o banco. Escrever continua pedindo a escrita liberada no ambiente.')}
      </p>
    </section>
  )
}
