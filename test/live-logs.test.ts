import { correlationIds } from '@shared/live-logs'
import { correlateLogs } from '../src/main/live-logs'
import { afterEach, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { LiveLog, liveLogs, normalizeLogs } from '../src/main/live-logs'
import { searchLogsTool } from '../src/main/mcp/search-logs'
import { createMcpServer } from '../src/main/mcp/server'
const now = new Date().toISOString()
const parse = (value: unknown) => normalizeLogs(JSON.stringify(value), now)
const add = (s: LiveLog, data: string) =>
  s.event({ type: 'message', id: 'test', message: { data, bytes: data.length, at: now, seq: 1, direction: 'in' } })
afterEach(() => liveLogs.clear())
it('normalizes Loki, Cloud Logging, plain text and batched subscription records', () => {
  expect(
    parse({
      streams: [
        { stream: { app: 'orders' }, values: [['1700000000000000000', '{"level":"error","msg":"timeout","trace_id":"r1"}']] },
      ],
    }),
  ).toMatchObject([{ at: '2023-11-14T22:13:20.000Z', level: 'error', service: 'orders', traceId: 'r1', message: 'timeout' }])
  expect(
    parse({ severity: 'WARNING', trace: 'projects/x/traces/a', jsonPayload: { message: 'slow', service: 'api' } }),
  ).toMatchObject([{ level: 'warn', message: 'slow', service: 'api', traceId: 'a' }])
  expect(parse({ logStream: 'queue', logEvents: [{ timestamp: 1700000000000, message: 'ERROR failed' }] })).toMatchObject([
    { level: 'error', service: 'queue' },
  ])
  expect(normalizeLogs('INFO ok\nWARN slow', now).map((r) => r.level)).toEqual(['info', 'warn'])
})
it('reads OpenTelemetry envelopes and trace attributes', () => {
  const record = { severityText: 'ERROR', body: { stringValue: 'queue offline' }, traceId: 'abc123' }
  expect(
    parse({
      resourceLogs: [
        {
          resource: { attributes: [{ key: 'service.name', value: { stringValue: 'worker' } }] },
          scopeLogs: [{ logRecords: [record] }],
        },
      ],
    }),
  ).toMatchObject([{ service: 'worker', level: 'error', message: 'queue offline', traceId: 'abc123' }])
})
it('masks common secrets before retention and filters by service, trace, period and text', () => {
  const s = new LiveLog('p', 'orders', 'logs-sse', 'test')
  add(
    s,
    JSON.stringify({
      level: 'error',
      message: 'Timeout token=never-print Bearer hidden-value',
      traceId: 'r1',
      service: 'orders',
    }),
  )
  add(s, JSON.stringify({ message: 'timeout', timestamp: '2020-01-01T00:00:00Z' }))
  add(s, JSON.stringify({ password: 'hidden-password' }))
  expect(JSON.stringify(s.rows)).not.toMatch(/never-print|hidden-value|hidden-password/)
  expect(s.read({ text: 'TIMEOUT', level: 'error', traceId: 'r1', service: 'orders' }).matching).toBe(1)
  expect(s.read({ text: 'timeout', minutes: 5 }).matching).toBe(1)
  expect(s.read({ traceId: 'wrong' }).matching).toBe(0)
  s.clear()
  expect(s.rows).toHaveLength(0)
})
it('bounds retention and limits returned events', () => {
  const s = new LiveLog('p', 'orders', 'logs-sse', 'test')
  for (let i = 0; i < 8; i++) add(s, JSON.stringify(Array(200).fill('info')))
  expect(s.read({})).toMatchObject({ total: 1500, discarded: 100 })
  expect(s.read({ limit: 500 }, 50).rows).toHaveLength(50)
})
it('exposes only explicitly shared streams in the allowed workspace and environment over MCP', async () => {
  const workspaceDir = mkdtempSync(join(tmpdir(), 'vv-logs-'))
  try {
    const s = new LiveLog(workspaceDir, 'logs.orders', 'logs-sse', 'dev')
    liveLogs.set('test', s)
    add(s, 'ERROR checkout')
    const http = {
      async send(): Promise<never> {
        throw Error('unexpected')
      },
      cancel() {},
      async close() {},
    }
    const make = (env: string) =>
      createMcpServer({
        workspaceDir,
        http,
        auth: createAuthEngine(),
        profile: 'orchestrator',
        extraTools: [searchLogsTool],
        allowEnvironments: new Set([env]),
      })
    const call = async (env: string, args: Record<string, unknown>) =>
      JSON.stringify(
        await make(env).handle({ jsonrpc: '2.0', method: 'tools/call', id: 1, params: { name: 'search_logs', arguments: args } }),
      )
    expect(await call('dev', {})).not.toContain('logs.orders')
    s.shared = true
    expect(await call('dev', {})).toContain('logs.orders')
    expect(await call('dev', { streamId: 'test', level: 'error' })).toContain('checkout')
    expect(await call('prod', { streamId: 'test' })).not.toContain('checkout')
    liveLogs.set('other', new LiveLog('different', 'logs.private', 'logs-sse', 'dev'))
    liveLogs.get('other')!.shared = true
    expect(await call('dev', {})).not.toContain('logs.private')
    s.shared = false
    expect(await call('dev', { streamId: 'test' })).not.toContain('checkout')
  } finally {
    rmSync(workspaceDir, { recursive: true, force: true })
  }
})

it('matches response and sent identifiers across connectors only within the request scope', () => {
  const id = '4bf92f3577b34da6a3ce929d0e0e4736'
  const ids = correlationIds([
    { name: 'Traceparent', value: '00-' + id + '-00f067aa0ba902b7-01' },
    { name: 'x-request-id', value: 'r2' },
    { name: 'X-Correlation-ID', value: 'r3' },
    { name: 'authorization', value: 'skipped' },
  ])
  expect(ids).toEqual([id, 'r2', 'r3'])
  for (const [key, workspace, env] of [
    ['one', 'w', 'prod'],
    ['two', 'w', 'dev'],
    ['three', 'different', 'prod'],
  ] as const) {
    const s = new LiveLog(workspace, key, 'logs-sse', env)
    liveLogs.set(key, s)
    for (const fields of [{ traceId: id }, { request_id: 'r2' }, { correlationId: 'r3' }, { traceId: 'bad' }])
      add(s, JSON.stringify({ message: 'hello', ...fields }))
  }
  const matches = correlateLogs('w', 'prod', ids)
  expect(matches.matching).toBe(3)
  expect(matches.rows.every((r) => r.source === 'one')).toBe(true)
  expect(correlateLogs('w', 'prod', []).rows).toEqual([])
})
