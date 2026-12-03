import { readFile, stat } from 'node:fs/promises'
import { isAbsolute, relative, resolve } from 'node:path'
import type { Assertion, Scenario } from '@vvpost/schemas'
import type { HttpResponseData, ScenarioResult, ScenarioRunReport } from '@shared/ipc'
import type { LoadedWorkspace } from '@vvpost/core/connectors/workspace'
import { dataFormatOf, MAX_DATA_ROWS, parseDataFile } from '@vvpost/core/scenarios/data'
import { ConfigError } from '@vvpost/core/connectors/errors'
import { evaluateAssertion, toSubject } from '@vvpost/core/scenarios/assert'
import { isSensitiveName } from '@vvpost/core/sanitizer'
import { cut, selectedBody, ToolError, type ToolContext } from './tools'
import { Aggregator, normalizeAggregate, type AggregateSpec } from './aggregate'

/**
 * Execução em lote do execute_dry_run: várias requisições avulsas da IA (do mesmo endpoint ou de
 * vários), uma massa de dados (cada linha é uma iteração) e o paralelismo pedido, pelo mesmo
 * runScenarios da tela de Testes. A resposta é um resumo (totais, status, tempos e as falhas
 * agrupadas pela mensagem) e, com where, só as execuções que batem, com os campos do select: o agente lê
 * o que procura na massa sem trazer as respostas inteiras.
 */

/** Paralelismo do lote: o padrão do runScenarios e um teto, para não virar teste de carga. */
export const BATCH_MAX_CONCURRENCY = 16
/**
 * Prazo do lote inteiro: passou, o que está em voo é cancelado e o resto volta em skipped. Folgado
 * para a taxa do servidor (60 por minuto no padrão), que deixa um lote de 200 com uns 3 minutos.
 */
export const BATCH_DEADLINE_MS = 10 * 60_000
/** 429 (ou 503 com Retry-After) da API: até 3 novas tentativas, esperando no máximo 30 s cada. */
export const BATCH_RETRY = { attempts: 3, maxWaitMs: 30_000 }
/** Grupos de falha e exemplos por grupo na resposta. */
const FAILURE_GROUPS = 20
const GROUP_EXAMPLES = 10
const EXAMPLE_BODY_CHARS = 600
/** Linhas do where na resposta (o resto conta em moreRows) e caracteres do select por linha. */
export const BATCH_MAX_ROWS = 100
const ROW_VALUES_CHARS = 2000
/** Tamanho máximo do arquivo da massa (CSV ou JSON). */
export const MAX_DATA_FILE_BYTES = 5 * 1024 * 1024

export interface BatchItem {
  id?: string
  endpointId: string
  overrides?: Scenario['overrides']
  assertions?: Assertion[]
  select?: string[]
  aggregate?: AggregateSpec
  capture?: Record<string, string>
  dependsOn?: string[]
}

const ITEM_KEYS = ['id', 'endpointId', 'overrides', 'assertions', 'select', 'aggregate', 'capture', 'dependsOn']

/** Asserções da IA (dos itens e do where): lista de {target, operator, expected?}. */
export function checkAssertions(value: unknown, where: string): asserts value is Assertion[] {
  const bad = !Array.isArray(value) || value.some((a) => !a || typeof a !== 'object' || typeof a.target !== 'string' || typeof a.operator !== 'string')
  if (bad) throw new ToolError(`${where} precisa ser uma lista de {target, operator, expected}`, { code: 'INVALID_ARGUMENT' })
}

/** As requisições da IA como cenários avulsos; id repetido ou dependsOn para item que não existe é erro da chamada. */
export function batchScenarios(items: readonly BatchItem[]): { endpointId: string; scenario: Scenario; select?: string[]; aggregate?: AggregateSpec }[] {
  // O schema anunciado não detalha os itens (cada definição custa tokens em todo turno): a conferência é aqui.
  items.forEach((item, i) => {
    if (!item || typeof item !== 'object' || Array.isArray(item) || typeof item.endpointId !== 'string') {
      throw new ToolError(`requests[${i}] precisa ser um objeto com endpointId`, { code: 'INVALID_ARGUMENT' })
    }
    const unknown = Object.keys(item).filter((k) => !ITEM_KEYS.includes(k))
    if (unknown.length) throw new ToolError(`requests[${i}] não tem ${unknown.join(', ')}`, { code: 'INVALID_ARGUMENT', hint: `campos: ${ITEM_KEYS.join(', ')}` })
    if (item.id !== undefined && typeof item.id !== 'string') throw new ToolError(`requests[${i}].id precisa ser texto`, { code: 'INVALID_ARGUMENT' })
    if (item.select !== undefined && (!Array.isArray(item.select) || !item.select.length || item.select.some((p) => typeof p !== 'string'))) {
      throw new ToolError(`requests[${i}].select precisa ser uma lista de caminhos`, { code: 'INVALID_ARGUMENT' })
    }
    const aggregate = item.aggregate !== undefined ? normalizeAggregate(item.aggregate) : undefined
    if (typeof aggregate === 'string') throw new ToolError(`requests[${i}].${aggregate}`, { code: 'INVALID_ARGUMENT' })
    if (item.dependsOn !== undefined && (!Array.isArray(item.dependsOn) || item.dependsOn.some((d) => typeof d !== 'string'))) {
      throw new ToolError(`requests[${i}].dependsOn precisa ser uma lista de ids`, { code: 'INVALID_ARGUMENT' })
    }
    if (item.capture !== undefined && (!item.capture || typeof item.capture !== 'object' || Object.values(item.capture).some((v) => typeof v !== 'string'))) {
      throw new ToolError(`requests[${i}].capture precisa ser {nome: alvo}`, { code: 'INVALID_ARGUMENT' })
    }
    if (item.assertions !== undefined) checkAssertions(item.assertions, `requests[${i}].assertions`)
  })
  const ids = items.map((item, i) => item.id ?? String(i + 1))
  const dup = ids.find((id, i) => ids.indexOf(id) !== i)
  if (dup) throw new ToolError(`requests tem o id "${dup}" repetido`, { code: 'INVALID_ARGUMENT' })
  const keyOf = new Map(items.map((item, i) => [ids[i]!, `${item.endpointId}/${ids[i]}`]))
  return items.map((item, i) => {
    const dependsOn = item.dependsOn?.map((dep) => {
      const key = keyOf.get(dep)
      if (!key) throw new ToolError(`requests[${i}].dependsOn cita "${dep}", que não é id de nenhum item`, { code: 'INVALID_ARGUMENT', hint: `ids: ${ids.join(', ')}` })
      return key
    })
    return {
      endpointId: item.endpointId,
      scenario: {
        id: ids[i]!,
        name: `Lote da IA: ${ids[i]}`,
        ...(item.overrides && { overrides: item.overrides }),
        assertions: (item.assertions ?? []) as Scenario['assertions'],
        ...(item.capture && { capture: item.capture }),
        ...(dependsOn?.length && { dependsOn })
      },
      ...(item.select && { select: item.select }),
      ...(item.aggregate !== undefined && { aggregate: normalizeAggregate(item.aggregate) as AggregateSpec })
    }
  })
}

/**
 * A massa: `data`, uma lista de objetos da chamada ou o caminho de um CSV ou JSON do projeto.
 * Uma coluna não pode ter o nome de uma variável do ambiente ou de um segredo: trocaria, por
 * exemplo, a URL base para onde a auth do conector vai.
 */
export async function batchData(
  args: Record<string, unknown>,
  ws: LoadedWorkspace,
  protectedNames: ReadonlySet<string>
): Promise<{ name?: string; rows: Record<string, string>[] } | undefined> {
  const inline = args['data']
  const file = args['data']
  let data: { name?: string; rows: Record<string, string>[] } | undefined
  if (Array.isArray(inline)) {
    try {
      data = { rows: parseDataFile(JSON.stringify(inline), 'json').rows }
    } catch (err) {
      if (err instanceof ConfigError) throw new ToolError(err.message.replace('o arquivo de dados', 'data'), { code: 'INVALID_ARGUMENT' })
      throw err
    }
  } else if (typeof file === 'string') {
    const path = resolve(ws.dir, file)
    const rel = relative(ws.dir, path)
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) throw new ToolError(`data "${file}" fica fora do projeto`, { code: 'INVALID_ARGUMENT' })
    let text: string
    try {
      const { size } = await stat(path)
      if (size > MAX_DATA_FILE_BYTES) {
        throw new ToolError(`data "${file}" tem ${Math.ceil(size / 1024)} KB; o máximo é ${MAX_DATA_FILE_BYTES / 1024 / 1024} MB`, { code: 'INVALID_ARGUMENT' })
      }
      text = await readFile(path, 'utf8')
    } catch (err) {
      if (err instanceof ToolError) throw err
      throw new ToolError(`data "${file}" não foi encontrado no projeto`, { code: 'NOT_FOUND' })
    }
    try {
      data = { name: rel.replace(/\\/g, '/'), rows: parseDataFile(text, dataFormatOf(path)).rows }
    } catch (err) {
      if (err instanceof ConfigError) throw new ToolError(`data "${file}": ${err.message}`, { code: 'INVALID_ARGUMENT' })
      throw err
    }
  }
  if (!data) return undefined
  if (data.rows.length > MAX_DATA_ROWS) throw new ToolError(`a massa tem ${data.rows.length} linhas; o máximo é ${MAX_DATA_ROWS}`, { code: 'INVALID_ARGUMENT' })
  const envNames = new Set(protectedNames)
  for (const env of ws.environments.values()) for (const name of Object.keys(env.variables)) envNames.add(name)
  const shadow = [...new Set(data.rows.flatMap((r) => Object.keys(r)))].filter((c) => envNames.has(c))
  if (shadow.length) {
    throw new ToolError(`a massa tem coluna com nome de variável do ambiente ou segredo (${shadow.join(', ')}): renomeie a coluna e use {{coluna}} no request`, {
      code: 'INVALID_ARGUMENT'
    })
  }
  return data
}

/**
 * Capture de credencial (pelo nome ou pelo último campo do alvo: token, senha, chave, sessão...)
 * entra no Secret Sanitizer: o lote encadeia o token, e ele não aparece para a IA, no histórico nem
 * num erro. Um id capturado continua visível, para o agente ler o que procurou.
 */
export function hideSensitiveCaptures(sanitizer: Pick<ToolContext['sanitizer'], 'add'>): (name: string, target: string, value: string) => void {
  return (name, target, value) => {
    const field = target.split(/[.[\]]/).filter(Boolean).at(-1) ?? ''
    if (isSensitiveName(name) || isSensitiveName(field)) sanitizer.add(value)
  }
}

/** A resposta como as asserções da IA a veem: sem dado pessoal e sem segredo. */
export function maskedForAssertions(ctx: Pick<ToolContext, 'sanitizer' | 'pii'>): (response: HttpResponseData) => HttpResponseData {
  return (response) => ctx.sanitizer.sanitize({ ...response, headers: ctx.pii.sanitize(response.headers), body: ctx.pii.text(response.body) })
}

/** O select de uma linha cabe em ROW_VALUES_CHARS: maior que isso, vem o texto cortado. */
function capped(value: unknown): unknown {
  const text = typeof value === 'string' ? value : JSON.stringify(value ?? null)
  return text.length > ROW_VALUES_CHARS ? cut(text, ROW_VALUES_CHARS) : value
}

/** O que o lote guarda de cada resposta, já mascarado: o começo do corpo, o select e se a condição where bateu. */
export interface Observed {
  preview: string
  values?: unknown
  selectError?: string
  match?: boolean
  aggregateError?: string
}

/**
 * Lê cada resposta quando chega (o dispatcher só guarda as últimas), pelo requestId do resultado:
 * o select, o where e o aggregate rodam sobre a resposta mascarada, como as asserções da IA. O
 * aggregate de um item soma as respostas dele (páginas, iterações da massa); com where, só as que batem.
 */
export function batchObserver(
  ctx: Pick<ToolContext, 'sanitizer' | 'pii'>,
  selectOf: (scenarioId: string) => string[] | undefined,
  where: readonly Assertion[] | undefined,
  aggregateOf: (scenarioId: string) => AggregateSpec | undefined = () => undefined
) {
  const mask = maskedForAssertions(ctx)
  const seen = new Map<string, Observed>()
  const aggregates = new Map<string, Aggregator>()
  const observe = ({ requestId, scenarioId, environmentId }: { requestId: string; scenarioId: string; environmentId?: string }, raw: HttpResponseData) => {
    const response = mask(raw)
    const select = selectOf(scenarioId)
    const picked = select ? selectedBody(response.body, select) : undefined
    const subject = where?.length ? toSubject(response) : undefined
    const match = subject && where!.every((a) => evaluateAssertion(a as Parameters<typeof evaluateAssertion>[0], subject).passed)
    const spec = aggregateOf(scenarioId)
    let aggregateError: string | undefined
    if (spec && match !== false) {
      // Uma conta por item e ambiente: a homologação e a produção não se somam.
      const key = `${scenarioId}\0${environmentId ?? ''}`
      let acc = aggregates.get(key)
      if (!acc) aggregates.set(key, (acc = new Aggregator(spec)))
      aggregateError =
        response.status < 200 || response.status >= 300
          ? `status ${response.status}: a resposta de erro ficou fora da conta`
          : response.truncated
            ? `a resposta veio cortada (${response.sizeBytes} bytes) e ficou fora da conta`
            : acc.add(response.body)
    }
    seen.set(requestId, {
      preview: cut(response.body, EXAMPLE_BODY_CHARS),
      ...(picked && 'body' in picked && { values: capped(picked.body) }),
      ...(picked?.selectError && { selectError: picked.selectError }),
      ...(subject && { match }),
      ...(aggregateError && { aggregateError })
    })
  }
  return { seen, observe, aggregates }
}

export interface BatchSummaryOptions {
  connectorId: string
  report: ScenarioRunReport
  /** As linhas da massa, para devolver os valores de cada iteração quando vieram de um arquivo. */
  data?: { name?: string; rows: Record<string, string>[] }
  excluded?: { id: string; reason: string }[]
  /** Execuções por iteração (itens × ambientes), para dizer quantas o prazo deixou de fora. */
  planned: number
  /** O que o observer guardou de cada resposta. */
  seen: ReadonlyMap<string, Observed>
  /** O aggregate de cada item e ambiente ("<item>\0<ambiente>"), somado nas respostas dele. */
  aggregates?: ReadonlyMap<string, Aggregator>
  /** Com where: só as execuções em que a condição bateu voltam em rows. */
  where?: boolean
  text(value: string): string
}

/** O resumo do lote; com where, as execuções que batem. */
export function summarizeBatch(o: BatchSummaryOptions) {
  const { report } = o
  const results = report.results
  const multiEndpoint = new Set(results.map((r) => r.endpointId)).size > 1
  const multiEnv = new Set(results.map((r) => r.environmentId)).size > 1
  const status: Record<string, number> = {}
  for (const r of results) {
    const key = r.status !== undefined ? String(r.status) : (r.error?.code ?? 'sem resposta')
    status[key] = (status[key] ?? 0) + 1
  }
  const aborted = results.filter((r) => r.error?.code === 'ABORTED').length
  const retried = results.reduce((n, r) => n + (r.retries ?? 0), 0)
  const planned = o.data ? o.data.rows.length * o.planned : o.planned
  const notRun = Math.max(0, planned - results.length)
  const times = results.filter((r) => r.status !== undefined).map((r) => r.durationMs).sort((a, b) => a - b)
  const pct = (p: number) => times[Math.min(times.length - 1, Math.ceil((p / 100) * times.length) - 1)]!
  const where = (r: ScenarioResult) => ({
    ...(multiEndpoint && { endpointId: r.endpointId }),
    item: r.scenarioId,
    ...(r.iteration !== undefined && { iteration: r.iteration }),
    ...(multiEnv && { environmentId: r.environmentId })
  })
  const reason = (r: ScenarioResult) =>
    r.error ? `${r.error.code}: ${o.text(r.error.message)}` : r.assertions.filter((a) => !a.passed).map((a) => o.text(a.message)).join('; ')

  // Falhas agrupadas pela mensagem: 200 linhas que dão o mesmo 422 viram um grupo.
  const groups = new Map<string, { first: ScenarioResult; count: number; at: ScenarioResult[] }>()
  for (const r of results) {
    if (r.outcome === 'passed') continue
    const key = `${r.endpointId}\0${r.scenarioId}\0${r.outcome}\0${reason(r)}`
    const g = groups.get(key)
    if (g) {
      g.count++
      if (g.at.length < GROUP_EXAMPLES) g.at.push(r)
    } else groups.set(key, { first: r, count: 1, at: [r] })
  }
  const failures = [...groups.values()].slice(0, FAILURE_GROUPS).map(({ first, count, at }) => {
    const shown = first.requestId ? o.seen.get(first.requestId) : undefined
    return {
      ...(multiEndpoint && { endpointId: first.endpointId }),
      item: first.scenarioId,
      outcome: first.outcome,
      ...(first.status !== undefined && { status: first.status }),
      reason: reason(first),
      count,
      ...(at.some((r) => r.iteration !== undefined) && { iterations: at.map((r) => r.iteration) }),
      ...(multiEnv && { environmentIds: [...new Set(at.map((r) => r.environmentId))] }),
      ...(shown?.preview && { body: shown.preview })
    }
  })

  const rowValues = (r: ScenarioResult) => {
    if (!o.data?.name || r.iteration === undefined) return {}
    const row = o.data.rows[r.iteration - 1]
    return row ? { data: JSON.parse(o.text(JSON.stringify(row))) as Record<string, string> } : {}
  }
  const observed = (r: ScenarioResult) => (r.requestId ? o.seen.get(r.requestId) : undefined)
  // Com where, as execuções que batem; sem where, as dos itens com select (sondar vários endpoints numa chamada).
  const matched = o.where
    ? results.filter((r) => observed(r)?.match)
    : results.some((r) => { const x = observed(r); return !!x && ('values' in x || !!x.selectError) })
      ? results.filter((r) => { const x = observed(r); return !!x && ('values' in x || !!x.selectError) })
      : undefined
  const rows =
    matched &&
    matched.slice(0, BATCH_MAX_ROWS).map((r) => {
        const picked = observed(r)
        return {
          ...where(r),
          outcome: r.outcome,
          ...(r.status !== undefined && { status: r.status }),
          ms: r.durationMs,
          ...rowValues(r),
          ...(r.outcome !== 'passed' && { reason: reason(r) }),
          ...(picked && 'values' in picked && { values: picked.values }),
          ...(picked?.selectError && { selectError: picked.selectError })
        }
      })

  // Relatórios de execução: as asserções e, com mais de um ambiente, os totais de cada um.
  const assertions = { passed: 0, failed: 0 }
  for (const r of results) for (const a of r.assertions) assertions[a.passed ? 'passed' : 'failed']++
  const byEnvironment: Record<string, ScenarioRunReport['totals']> = {}
  if (multiEnv) for (const r of results) (byEnvironment[r.environmentId || '-'] ??= { passed: 0, failed: 0, error: 0 })[r.outcome]++

  return {
    mode: 'batch',
    connectorId: o.connectorId,
    executions: results.length,
    durationMs: report.durationMs,
    totals: report.totals,
    ...((assertions.passed || assertions.failed) && { assertions }),
    ...(multiEnv && { byEnvironment }),
    // Parar por falha deixa terminar o que estava em voo; prazo e cancelamento cortam (ABORTED). O que nem começou é skipped.
    ...(report.skipped && { skipped: report.skipped, stoppedOnFailure: true }),
    ...(report.timedOut ? { timedOut: true, skipped: notRun } : report.canceled && { canceled: true, skipped: notRun }),
    ...(aborted && { aborted }),
    ...(retried && { retried }),
    ...(report.error !== undefined && { error: o.text(report.error) }),
    ...(o.excluded?.length && { excluded: o.excluded }),
    ...(o.data && { iterations: o.data.rows.length }),
    ...(matched && o.where && { matched: matched.length }),
    status,
    // Só as execuções com resposta HTTP (também as que falharam nas asserções; a da última tentativa).
    ...(times.length && { latencyMs: { n: times.length, p50: pct(50), p95: pct(95), max: times.at(-1)! } }),
    ...(failures.length && { failures }),
    ...(groups.size > FAILURE_GROUPS && { moreFailureGroups: groups.size - FAILURE_GROUPS }),
    ...(o.aggregates?.size && { aggregate: aggregateView(o.aggregates, results, o.seen) }),
    ...(rows && { rows }),
    ...(matched && matched.length > BATCH_MAX_ROWS && { moreRows: matched.length - BATCH_MAX_ROWS })
  }
}

/**
 * Os totais do aggregate por item e ambiente (um só: o resultado direto; senão, pela chave "<item>",
 * "<ambiente>" ou "<item>@<ambiente>") e as respostas que ficaram fora da conta e por quê (status de
 * erro, resposta que não é JSON, cortada, sem a lista).
 */
function aggregateView(aggregates: ReadonlyMap<string, Aggregator>, results: readonly ScenarioResult[], seen: ReadonlyMap<string, Observed>) {
  const keys = [...aggregates.keys()].map((k) => k.split('\0') as [string, string])
  const multiItem = new Set(keys.map(([i]) => i)).size > 1
  const multiEnv = new Set(keys.map(([, e]) => e)).size > 1
  const out = (key: string, a: Aggregator) => {
    const [id, env] = key.split('\0') as [string, string]
    const left = results.filter((r) => r.scenarioId === id && (r.environmentId ?? '') === env && r.requestId && seen.get(r.requestId)?.aggregateError)
    const errors = [...new Set(left.map((r) => seen.get(r.requestId!)!.aggregateError!))]
    return { ...a.result(), ...(left.length && { leftOut: left.length, leftOutReason: errors.slice(0, 3).join('; ') }) }
  }
  if (aggregates.size === 1) {
    const [[key, a]] = [...aggregates] as [[string, Aggregator]]
    return out(key, a)
  }
  const label = (key: string) => {
    const [id, env] = key.split('\0') as [string, string]
    return multiItem && multiEnv ? `${id}@${env || '-'}` : multiItem ? id : env || '-'
  }
  return Object.fromEntries([...aggregates].map(([key, a]) => [label(key), out(key, a)]))
}
