import type { BackendFact } from '../backend-facts'
import { codeWhere } from './where'

// O extrator (o fato schedule) fica nos plugins oficiais: packages/extractors/src/schedules.ts.

export interface Schedule {
  /** A expressão: cron, `rate(...)`, `at(...)` ou a duração ISO 8601 do intervalo. */
  expr: string
  /** O fuso declarado (`America/Sao_Paulo`); vazio quando a fonte não diz. */
  tz?: string
  /** O que a agenda dispara: o recurso da IaC, a função, a classe, a tarefa. */
  target?: string
}

/** O detalhe do fato: `expr · tz → alvo`. */
export const scheduleDetail = (s: Schedule): string => `${s.expr}${s.tz ? ` · ${s.tz}` : ''}${s.target ? ` → ${s.target}` : ''}`

/** A agenda de volta do detalhe do fato. */
export function parseScheduleDetail(detail: string | undefined): Schedule {
  const [left = '', target] = (detail ?? '').split(' → ')
  const [expr = '', tz] = left.split(' · ')
  return { expr, ...(tz && { tz }), ...(target && { target }) }
}

export interface JobRow {
  /** O job (fato `job`), ou vazio para a agenda cujo alvo não é um job do código (a função da IaC). */
  job?: { name: string; detail?: string; file: string; line: number }
  schedules: (Schedule & { name: string; file: string; line: number })[]
}

const words = (s: string) =>
  s
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !['function', 'lambda', 'aws', 'job', 'jobs', 'cron', 'schedule', 'rule', 'task', 'worker', 'service'].includes(w))

/** A agenda dispara o job: o mesmo nome ou o alvo com o nome dele. */
const exact = (s: Schedule & { name: string }, job: string) => s.name === job || s.target === job || s.target?.split('.').pop() === job

/** Pelo alvo da IaC: todas as palavras do nome do job no alvo ou no nome da agenda (`limpeza_anexos` → LimpezaAnexos). */
function byWords(s: Schedule & { name: string }, job: string): boolean {
  const mine = words(job)
  const theirs = new Set([...words(s.target ?? ''), ...words(s.name)])
  return mine.length > 0 && mine.every((w) => theirs.has(w))
}

/** Os jobs do código com as agendas que os disparam, e as agendas que não disparam nenhum job do código. */
export function jobsModel(facts: readonly BackendFact[]): JobRow[] {
  const schedules = facts.filter((f) => f.kind === 'schedule').map((f) => ({ ...parseScheduleDetail(f.detail), name: f.name, file: f.file, line: f.line }))
  const jobs = facts.filter((f) => f.kind === 'job')
  const owner = schedules.map((s) => jobs.find((j) => exact(s, j.name)) ?? jobs.find((j) => byWords(s, j.name)))
  const rows: JobRow[] = jobs.map((f) => {
    const mine = schedules.filter((_, i) => owner[i] === f)
    // O @Scheduled e a lista do Bree trazem o horário no próprio job.
    if (!mine.length && f.detail && /\s|^rate\(|^PT|^\d+$/.test(f.detail.trim()) && !/^[A-Z]\w+$/.test(f.detail)) mine.push({ expr: f.detail, name: f.name, file: f.file, line: f.line })
    return { job: { name: f.name, ...(f.detail && { detail: f.detail }), file: f.file, line: f.line }, schedules: mine }
  })
  schedules.forEach((s, i) => {
    if (!owner[i]) rows.push({ schedules: [s] })
  })
  return rows.sort((a, b) => (a.job?.name ?? a.schedules[0]!.name).localeCompare(b.job?.name ?? b.schedules[0]!.name))
}

const DURATION = /^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/
const RATE = /^rate\(\s*(\d+)\s+(minute|minutes|hour|hours|day|days)\s*\)$/i
const pad = (n: string) => n.padStart(2, '0')

/** O horário legível: `a cada 15 min`, `todo dia às 03:00`; undefined quando a expressão não é simples. */
export function readableSchedule(expr: string, en = false): string | undefined {
  const every = (n: number, unit: 'min' | 'h' | 's' | 'd') => (en ? `every ${n} ${unit === 'd' ? (n === 1 ? 'day' : 'days') : unit}` : `a cada ${n} ${unit === 'd' ? (n === 1 ? 'dia' : 'dias') : unit}`)
  const d = DURATION.exec(expr)
  if (d && expr !== 'P' && expr !== 'PT') {
    const [days, h, m, s] = d.slice(1).map((x) => (x ? Number(x) : 0)) as [number, number, number, number]
    if (days && !h && !m && !s) return every(days, 'd')
    if (h && !m && !s && !days) return every(h, 'h')
    if (m && !h && !s && !days) return every(m, 'min')
    if (s && !h && !m && !days) return every(s, 's')
  }
  const r = RATE.exec(expr)
  if (r) return every(Number(r[1]), r[2]!.startsWith('minute') ? 'min' : r[2]!.startsWith('hour') ? 'h' : 'd')
  // cron de 5 campos, de 6 com segundos (Quartz, NCRONTAB) e o cron(...) da AWS (6 com o ano).
  const body = /^cron\((.*)\)$/i.exec(expr)?.[1] ?? expr
  const f = body.trim().split(/\s+/)
  const [min, hour, dom, mon, dow] = f.length === 5 ? f : f.length === 6 && /^cron\(/i.test(expr) ? f : f.length >= 6 ? f.slice(1) : []
  if (min === undefined || hour === undefined || dom === undefined || mon === undefined || dow === undefined) return undefined
  const any = (x: string) => x === '*' || x === '?'
  if (/^\d+$/.test(min) && /^\d+$/.test(hour) && any(dom) && any(mon) && any(dow)) return en ? `daily at ${pad(hour)}:${pad(min)}` : `todo dia às ${pad(hour)}:${pad(min)}`
  const step = /^\*\/(\d+)$/.exec(min)
  if (step && any(hour) && any(dom) && any(mon) && any(dow)) return every(Number(step[1]), 'min')
  if (/^\d+$/.test(min) && any(hour) && any(dom) && any(mon) && any(dow)) return en ? `hourly at minute ${min}` : `de hora em hora, no minuto ${min}`
  return undefined
}

const cell = (s: string) => s.replace(/\|/g, '\\|')

/** `{{> jobs}}`: uma linha por job (e por agenda sem job no código), com o horário, o fuso e quem agenda. */
export function renderJobsMarkdown(rows: readonly JobRow[], lang?: string, prefix?: string): string {
  const en = !!lang && !/^pt/i.test(lang)
  const list = rows.filter((r) => !prefix || (r.job?.name ?? r.schedules[0]!.name).toLowerCase().startsWith(prefix.toLowerCase()))
  if (!list.length) return ''
  const when = (s: Schedule) => {
    const human = readableSchedule(s.expr, en)
    return `\`${cell(s.expr)}\`${human ? ` (${human})` : ''}`
  }
  const head = en ? '| Job | Kind | Schedule | Time zone | Scheduled by | Where |' : '| Job | Tipo | Horário | Fuso | Agendado por | Onde |'
  return [
    head,
    '| --- | --- | --- | --- | --- | --- |',
    ...list.map((r) => {
      const s = r.schedules
      const by = s.map((x) => (x.name === r.job?.name && x.file === r.job?.file ? (en ? 'code' : 'código') : `\`${cell(x.name)}\`${codeWhere(x.file, x.line) ? ` (${codeWhere(x.file, x.line)})` : ''}`))
      return `| ${r.job ? `\`${cell(r.job.name)}\`` : '—'} | ${cell(r.job?.detail && !s.some((x) => x.expr === r.job!.detail) ? r.job.detail : r.job ? '' : (s[0]!.target ?? ''))} | ${s.map(when).join('<br>') || '—'} | ${s.map((x) => cell(x.tz ?? '—')).join('<br>') || '—'} | ${by.join('<br>') || '—'} | ${r.job ? (codeWhere(r.job.file, r.job.line) ?? '—') : '—'} |`
    })
  ].join('\n')
}
