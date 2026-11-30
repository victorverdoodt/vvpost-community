import type { Flow, FlowCase, FlowCondition } from '@vvpost/schemas'
import type { FlowRunReport } from '../types'
import { evaluateAssertion } from '../scenarios/assert'
import { ExpressionError, Substitutions, type NodeOutput, type NodesTree } from './expressions'
import { t } from '../i18n'

// Casos do fluxo (flow.cases): o fluxo inteiro roda uma vez por caso, com as variáveis do caso
// trocadas nos nós, e o caso confere o erro esperado e as asserções dele no fim.

const VAR = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g
const EXACT_VAR = /^\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}$/

const asText = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value) ?? '')

/**
 * Troca {{nome}} pelas variáveis do caso. Onde o campo aceita qualquer valor (o corpo da
 * requisição e o expected das condições), um texto que é só {{nome}} recebe o valor com o tipo;
 * no resto, e no meio de um texto, entra como texto. Nomes que o caso não define ficam como
 * estão, para o ambiente resolver.
 */
function substitute(value: unknown, vars: Readonly<Record<string, unknown>>, typed: boolean): unknown {
  if (typeof value === 'string') {
    const exact = EXACT_VAR.exec(value)?.[1]
    if (exact !== undefined && Object.hasOwn(vars, exact)) return typed ? vars[exact] : asText(vars[exact])
    return value.replace(VAR, (whole, name: string) => (Object.hasOwn(vars, name) ? asText(vars[name]) : whole))
  }
  if (Array.isArray(value)) return value.map((v) => substitute(v, vars, typed))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, substitute(v, vars, typed || k === 'body' || k === 'expected')]))
  }
  return value
}

/** O fluxo como roda neste caso: as variáveis trocadas nos nós de requisição, condição e webhook. */
export function applyCase(flow: Flow, c: FlowCase): Flow {
  const vars = c.vars ?? {}
  if (Object.keys(vars).length === 0) return flow
  return {
    ...flow,
    nodes: flow.nodes.map((n) => (n.type === 'request' || n.type === 'condition' || n.type === 'webhook' ? (substitute(n, vars, false) as typeof n) : n))
  }
}

/** As variáveis do caso como texto, para {{nome}} fora dos nós (headers do conector, da base). */
export function caseVariables(c: FlowCase): Record<string, string> {
  return Object.fromEntries(Object.entries(c.vars ?? {}).map(([k, v]) => [k, asText(v)]))
}

function check(condition: FlowCondition, nodes: NodesTree, vars: Readonly<Record<string, unknown>>): { passed: boolean; message: string } {
  const expected = new Substitutions(nodes).value(substitute(condition.expected, vars, true))
  const path = condition.target.slice('$nodes'.length)
  const name = /^\$nodes\.([A-Za-z_][A-Za-z0-9_]*)/.exec(condition.target)?.[1] ?? ''
  if (!(name in nodes)) return { passed: false, message: t('{target}: o nó {name} não rodou nem devolveu saída', { target: condition.target, name }) }
  const result = evaluateAssertion(
    { target: `body${path}`, operator: condition.operator, ...(expected !== undefined && { expected }) },
    { status: 0, responseTimeMs: 0, headers: [], body: nodes, bodyIsJson: true, truncated: false }
  )
  const message = result.message.replaceAll(`body${path}`, condition.target)
  return { passed: result.passed, message: message.includes(condition.target) ? message : `${condition.target}: ${message}` }
}

/**
 * Confere o caso no relatório da execução: o nó do expectError falhou (com o código pedido),
 * nenhum outro nó falhou e as asserções do caso valem sobre a saída dos nós (também a de um
 * nó que falhou com status HTTP de erro). O outcome do relatório passa a ser o do caso.
 */
export function evaluateCase(report: FlowRunReport, c: FlowCase): FlowRunReport {
  const exp = c.expectError
  const meta = { id: c.id, name: c.name, failures: [] as string[], ...(exp && { expectedError: exp.node }) }
  if (report.error || report.outcome === 'canceled') return { ...report, case: meta }
  const failures = meta.failures
  if (exp) {
    const node = report.results.find((r) => r.name === exp.node)
    const want = exp.code ? ` ${t('com {code}', { code: exp.code })}` : ''
    if (!node) failures.push(t('esperava erro{want} no nó {node}, mas ele não rodou', { want, node: exp.node }))
    else if (node.status !== 'error') failures.push(t('esperava erro{want} no nó {node}, mas ele {x3}', { want, node: exp.node, x3: node.status === 'success' ? t('passou') : t('foi pulado') }))
    else if (exp.code && node.error?.code !== exp.code) failures.push(t('esperava {code} no nó {node}, veio {code3}: {message}', { code: exp.code, node: exp.node, code3: node.error?.code, message: node.error?.message }))
  }
  const nodes: Record<string, NodeOutput> = {}
  for (const r of report.results) if (r.output) nodes[r.name] = r.output
  for (const a of c.assertions ?? []) {
    try {
      const r = check(a, nodes, c.vars ?? {})
      if (!r.passed) failures.push(r.message)
    } catch (err) {
      if (!(err instanceof ExpressionError)) throw err
      failures.push(err.message)
    }
  }
  const unexpected = report.results.some((r) => r.status === 'error' && r.name !== exp?.node)
  return { ...report, outcome: unexpected || failures.length > 0 ? 'failed' : 'success', case: meta }
}
