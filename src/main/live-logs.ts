import type { RealtimeEvent } from '@vvpost/core/realtime'
import { createPiiMasker } from '@vvpost/core/pii'
import type { Level, LogRow, LogFilter, LogView } from '@shared/live-logs'

type RecordData = Record<string, unknown>
const obj = (value: unknown): RecordData =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as RecordData) : {}
const str = (...values: unknown[]) =>
  String(values.find((v) => (typeof v === 'string' && v.trim()) || typeof v === 'number') ?? '')
const privateKey = /(?:password|passwd|authorization|cookie|secret|token|apikey|privatekey|accesskey|credential)$/i
const mask = createPiiMasker({ detect: true })
function clean(input: string) {
  const text = input
    .replace(/\b(?:Bearer|Basic)\s+\S+/gi, '[redacted]')
    .replace(
      /((?:password|passwd|authorization|cookie|secret|token|api[-_]?key|access[-_]?key|credential)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s&,;]+)/gi,
      '$1[redacted]',
    )
    .replace(/:\/\/[^/\s@]+@/g, '://[redacted]@')
  return mask.sanitize(text)
}
function severity(value: string): Level {
  if (/\b(error|err|fatal|panic|critical|crit|alert|emergency|severe)\b/i.test(value)) return 'error'
  if (/\b(warn|warning)\b/i.test(value)) return 'warn'
  if (/\b(debug|trace|verbose)\b/i.test(value)) return 'debug'
  if (/\b(info|information|notice)\b/i.test(value)) return 'info'
  return 'unknown'
}
function timestamp(raw: string, fallback: string) {
  const n = Number(raw)
  const date = new Date(raw && Number.isFinite(n) ? (n >= 1e17 ? n / 1e6 : n >= 1e14 ? n / 1e3 : n >= 1e11 ? n : n * 1000) : raw)
  return Number.isNaN(date.valueOf()) ? fallback : date.toISOString()
}
function parse(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

export function normalizeLogs(data: string, received: string): Omit<LogRow, 'seq'>[] {
  const out: Omit<LogRow, 'seq'>[] = []
  function add(value: unknown, labels: RecordData = {}, at = '') {
    if (out.length >= 200) return
    const event = obj(value),
      payload = obj(event.jsonPayload),
      attrs = obj(event.attributes)
    const service = str(
      event.service,
      event['service.name'],
      attrs['service.name'],
      payload.service,
      obj(obj(event.resource).labels).service_name,
      labels.service_name,
      labels.service,
      labels.app,
      labels.logStream,
      event.cloud_RoleName,
      event.logStreamName,
      event.logStream,
    )
    const traceId = str(
      event.traceId,
      event.trace_id,
      event.operation_Id,
      event.trace,
      payload.traceId,
      attrs.trace_id,
      labels.trace_id,
    )
      .split('/')
      .pop()!
    const requestId = str(
      event.requestId,
      event.request_id,
      event['x-request-id'],
      payload.requestId,
      attrs.request_id,
      labels.request_id,
    )
    const correlationId = str(
      event.correlationId,
      event.correlation_id,
      event['x-correlation-id'],
      payload.correlationId,
      attrs.correlation_id,
    )
    const msg = str(
      event.message,
      event.msg,
      event.textPayload,
      payload.message,
      attrs.message,
      obj(event.body).stringValue,
      event.body,
      event.log,
      value,
    )
    const raw = msg || JSON.stringify(value, (k, v) => (privateKey.test(k.replace(/[^a-z0-9]/gi, '')) ? '[redacted]' : v))
    const level = severity(
      str(event.level, event.severity, event.severityText, event.levelname, payload.level, attrs.status, labels.level) ||
        raw.slice(0, 160),
    )
    out.push({
      at: timestamp(str(event.timestamp, event.time, event['@timestamp'], event.timeUnixNano, event.ts, at), received),
      level,
      service: clean(service).slice(0, 120),
      traceId: clean(traceId).slice(0, 160),
      ...(requestId && { requestId: clean(requestId).slice(0, 160) }),
      ...(correlationId && { correlationId: clean(correlationId).slice(0, 160) }),
      message: clean(raw).slice(0, 2048),
    })
  }
  const decoded = parse(data)
  const root = obj(decoded)
  const streams = root.streams ?? obj(root.data).result
  if (Array.isArray(root.resourceLogs)) {
    for (const resource of root.resourceLogs) {
      const attributes = obj(obj(resource).resource).attributes
      const service = Array.isArray(attributes)
        ? obj(attributes.find((a) => a?.key === 'service.name')?.value).stringValue
        : undefined
      const scopes = obj(resource).scopeLogs
      if (!Array.isArray(scopes)) continue
      for (const scope of scopes) {
        const records = obj(scope).logRecords
        if (!Array.isArray(records)) continue
        for (const record of records) {
          add(record, { service })
          if (out.length >= 200) return out
        }
      }
    }
  } else if (Array.isArray(streams)) {
    for (const stream of streams.slice(0, 200)) {
      const s = obj(stream)
      if (Array.isArray(s.values))
        for (const pair of s.values.slice(0, 200)) {
          if (Array.isArray(pair) && typeof pair[1] === 'string') add(parse(pair[1]), obj(s.stream), String(pair[0]))
          if (out.length >= 200) break
        }
    }
  } else {
    const items = root.events ?? root.records ?? root.logEvents ?? root.entries ?? root.logs ?? root.data ?? decoded
    if (Array.isArray(items)) for (const value of items.slice(0, 200)) add(value, root)
    else if (typeof decoded === 'string' && decoded.includes('\n'))
      for (const line of decoded.split('\n', 200)) {
        if (line.trim()) add(parse(line))
      }
    else add(decoded)
  }
  return out
}

export class LiveLog {
  rows: LogRow[] = []
  private bucket = 0
  private frames = 0
  private chars = 0
  seq = 0
  discarded = 0
  status = 'connecting'
  shared = false
  constructor(
    readonly workspace: string,
    readonly connectorId: string,
    readonly endpointId: string,
    readonly environmentId: string,
  ) {}
  event(e: RealtimeEvent) {
    if (e.type === 'status') {
      this.status = e.status
      return
    }
    const m = e.message
    if (m.direction !== 'in') return
    const second = Math.floor(Date.now() / 1000)
    if (this.bucket !== second) {
      this.bucket = second
      this.frames = 0
      this.chars = 0
    }
    this.chars += m.data.length
    if (m.binary || m.truncated || m.data.length > 131072 || ++this.frames > 500 || this.chars > 1048576) {
      this.discarded++
      return
    }
    try {
      for (const row of normalizeLogs(m.data, m.at)) this.rows.push({ ...row, seq: ++this.seq })
      if (this.rows.length > 1500) this.discarded += this.rows.splice(0, this.rows.length - 1500).length
    } catch {
      this.discarded++
    }
  }
  clear() {
    this.rows = []
    this.discarded = 0
  }
  read(f: LogFilter, max = 200): LogView {
    const cutoff = f.minutes ? Date.now() - Math.min(10080, Math.max(1, Number(f.minutes))) * 60000 : 0
    const needle = String(f.text ?? '')
      .toLowerCase()
      .slice(0, 200)
    const rows = this.rows.filter(
      (r) =>
        (!f.level || r.level === f.level) &&
        (!f.service || r.service === f.service) &&
        (!f.traceId || r.traceId === f.traceId) &&
        (!cutoff || Date.parse(r.at) >= cutoff) &&
        (!needle || r.message.toLowerCase().includes(needle)),
    )
    return {
      status: this.status,
      shared: this.shared,
      total: this.rows.length,
      discarded: this.discarded,
      errors: this.rows.filter((r) => r.level === 'error').length,
      matching: rows.length,
      rows: rows.slice(-Math.min(max, Math.max(1, Math.floor(Number(f.limit) || max)))).reverse(),
    }
  }
}
export const liveLogs = new Map<string, LiveLog>()

export function correlateLogs(workspace: string, environmentId: string, ids: string[]): LogView {
  const keys = new Set(ids.slice(0, 12).filter((v) => typeof v === 'string' && v.length > 0 && v.length <= 160))
  const rows: LogRow[] = []
  for (const stream of liveLogs.values()) {
    if (stream.workspace !== workspace || stream.environmentId !== environmentId) continue
    for (const row of stream.rows) {
      if (
        keys.has(row.traceId) ||
        (row.requestId && keys.has(row.requestId)) ||
        (row.correlationId && keys.has(row.correlationId))
      )
        rows.push({ ...row, source: stream.connectorId })
    }
  }
  rows.sort((a, b) => b.at.localeCompare(a.at))
  return {
    status: 'snapshot',
    shared: false,
    total: rows.length,
    matching: rows.length,
    errors: rows.filter((r) => r.level === 'error').length,
    discarded: 0,
    rows: rows.slice(0, 200),
  }
}
