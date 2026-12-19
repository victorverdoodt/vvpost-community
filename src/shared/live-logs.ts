export const LOG_PROTOCOLS = { 'logs-sse': 'sse', 'logs-ws': 'websocket' } as const
export type LogEndpoint = keyof typeof LOG_PROTOCOLS
export type Level = 'error' | 'warn' | 'info' | 'debug' | 'unknown'
export interface LogRow {
  seq: number
  at: string
  level: Level
  service: string
  requestId?: string
  correlationId?: string
  source?: string
  traceId: string
  message: string
}
export interface LogFilter {
  text?: string
  service?: string
  traceId?: string
  level?: string
  minutes?: number
  limit?: number
}
export type LogCommand =
  | { op: 'correlate'; workspace: string; environmentId: string; ids: string[] }
  | ({ id: string } & (
      | { op: 'start'; connectorId: string; endpointId: LogEndpoint; environmentId?: string; workspace: string }
      | { op: 'read'; filter: LogFilter }
      | { op: 'share'; enabled: boolean }
      | { op: 'clear' | 'stop' }
    ))
export interface LogView {
  status: string
  shared: boolean
  total: number
  discarded: number
  errors: number
  matching: number
  rows: LogRow[]
}

export function correlationIds(headers: readonly { name: string; value: string }[]): string[] {
  const ids = new Set<string>()
  for (const h of headers) {
    const name = h.name.toLowerCase(),
      value = h.value.trim()
    let candidate = ''
    if (name === 'traceparent')
      candidate = /^[\da-f]{2}-([\da-f]{32})-[\da-f]{16}-[\da-f]{2}$/i.exec(value)?.[1]?.toLowerCase() ?? ''
    else if (name === 'x-cloud-trace-context') candidate = value.split('/')[0]!
    else if (['trace-id', 'x-trace-id', 'x-b3-traceid', 'x-request-id', 'x-correlation-id', 'request-id'].includes(name))
      candidate = value
    if (/^[a-zA-Z0-9_.:-]{1,160}$/.test(candidate) && !/^0+$/.test(candidate)) ids.add(candidate)
  }
  return [...ids].slice(0, 12)
}
