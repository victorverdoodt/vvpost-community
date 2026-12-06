import type { BackendFact, FactSource } from '../../core/src/docs/backend-facts'
import { citeByName, CODE, C_LIKE, lineOf, withoutComments } from '../../core/src/docs/facts/shared'
import { scheduleDetail, type Schedule } from '../../core/src/docs/facts/schedules'
import { cloudformationBlocks, isCloudFormation, isInfraFile, isTerraform, terraformBlocks, type InfraBlock } from './infra'


/**
 * Agendamento: quando cada job roda. Um fato `schedule` por agenda, com a expressão, o fuso e o alvo no detalhe
 * (`rate(5 minutes) · UTC → aws_lambda_function.limpeza`), lido de onde ela está:
 *
 * - IaC: EventBridge Scheduler (`aws_scheduler_schedule`, `AWS::Scheduler::Schedule`), regras do EventBridge
 *   (`aws_cloudwatch_event_rule` com o `aws_cloudwatch_event_target`, `AWS::Events::Rule`), o evento `Schedule` de uma
 *   função do SAM, o Cloud Scheduler (`google_cloud_scheduler_job`) e o CronJob do Kubernetes;
 * - código: o `PeriodicTimer` e o `Timer` com período num `BackgroundService` (o alvo é a classe), o `[TimerTrigger]` do
 *   Azure Functions, o `RecurringJob.AddOrUpdate` do Hangfire com o cron, o `WithCronSchedule` do Quartz, o
 *   `cron.schedule` do node-cron e o `beat_schedule` do Celery.
 *
 * O intervalo do código vira duração ISO 8601 (`PT15M`). O `{{> jobs}}` junta cada agenda ao job que ela dispara (o
 * mesmo nome, ou o alvo da IaC com uma palavra do nome do job) e mostra o horário legível no fuso.
 */

const UNITS: Record<string, string> = { Milliseconds: 'MS', Seconds: 'S', Minutes: 'M', Hours: 'H', Days: 'D' }

/** `TimeSpan.FromMinutes(15)` → `PT15M`; `FromDays(1)` → `P1D`. */
function isoDuration(unit: string, value: string): string | undefined {
  const u = UNITS[unit]
  if (!u || !/^\d+(\.\d+)?$/.test(value)) return undefined
  if (u === 'D') return `P${value}D`
  if (u === 'MS') return `PT${Number(value) / 1000}S`
  return `PT${value}${u}`
}

const attr = (body: string, name: string): string | undefined =>
  new RegExp(`^\\s*${name}\\s*=\\s*"([^"]*)"`, 'm').exec(body)?.[1] ?? new RegExp(`"?${name}"?\\s*:\\s*['"]?([^'"\\n,}]+?)['"]?\\s*(?:,|$|\\n|})`, 'm').exec(body)?.[1]

/** O alvo de um bloco do Terraform: o recurso citado no `arn` (a função, o serviço). */
const tfTarget = (body: string): string | undefined => /\barn\s*=\s*([a-z][\w-]*\.[\w-]+)\./.exec(body)?.[1] ?? /\buri\s*=\s*"([^"]+)"/.exec(body)?.[1] ?? /\btopic_name\s*=\s*([a-z][\w-]*\.[\w-]+)/.exec(body)?.[1]

function terraformSchedules(file: string, text: string): BackendFact[] {
  const blocks = terraformBlocks(text)
  const out: BackendFact[] = []
  const fact = (b: InfraBlock, s: Schedule) => out.push({ kind: 'schedule', name: b.name, file, line: b.line, detail: scheduleDetail(s) })
  for (const b of blocks) {
    if (b.type === 'aws_scheduler_schedule') {
      const expr = attr(b.body, 'schedule_expression')
      if (expr) fact(b, { expr, ...(attr(b.body, 'schedule_expression_timezone') && { tz: attr(b.body, 'schedule_expression_timezone')! }), ...(tfTarget(b.body) && { target: tfTarget(b.body)! }) })
    } else if (b.type === 'aws_cloudwatch_event_rule') {
      const expr = attr(b.body, 'schedule_expression')
      if (!expr) continue
      // O alvo da regra está no aws_cloudwatch_event_target que a cita (rule = aws_cloudwatch_event_rule.x.name).
      const target = blocks.find((t) => t.type === 'aws_cloudwatch_event_target' && t.body.includes(`${b.name}.`))
      const to = target && tfTarget(target.body)
      fact(b, { expr, tz: 'UTC', ...(to && { target: to }) })
    } else if (b.type === 'google_cloud_scheduler_job') {
      const expr = attr(b.body, 'schedule')
      if (expr) fact(b, { expr, ...(attr(b.body, 'time_zone') && { tz: attr(b.body, 'time_zone')! }), ...(tfTarget(b.body) && { target: tfTarget(b.body)! }) })
    }
  }
  return out
}

/** O recurso citado por `!GetAtt X.Arn`, `!Ref X` ou o JSON equivalente. */
const cfnRef = (body: string): string | undefined =>
  /!GetAtt\s+([\w-]+)\.Arn|!Ref\s+([\w-]+)|"Fn::GetAtt"\s*:\s*\[\s*"([\w-]+)"|"Ref"\s*:\s*"([\w-]+)"/.exec(body)?.slice(1).find(Boolean)

function cloudformationSchedules(file: string, text: string): BackendFact[] {
  const out: BackendFact[] = []
  for (const r of cloudformationBlocks(text)) {
    const fact = (name: string, line: number, s: Schedule) => out.push({ kind: 'schedule', name, file, line, detail: scheduleDetail(s) })
    if (r.type === 'AWS::Events::Rule' || r.type === 'AWS::Scheduler::Schedule') {
      const expr = attr(r.body, 'ScheduleExpression')
      if (!expr) continue
      const tz = r.type === 'AWS::Events::Rule' ? 'UTC' : attr(r.body, 'ScheduleExpressionTimezone')
      const to = cfnRef(r.body)
      fact(r.name, r.line, { expr, ...(tz && { tz }), ...(to && { target: to }) })
    } else if (/^(AWS::Serverless::Function|AWS::Lambda::Function)$/.test(r.type)) {
      // SAM: Events: { Limpeza: { Type: Schedule, Properties: { Schedule: rate(1 hour) } } } dispara a própria função.
      for (const m of r.body.matchAll(/^(\s*)([\w-]+)\s*:\s*\n\s*Type\s*:\s*['"]?(Schedule|ScheduleV2)['"]?\s*\n([\s\S]*?)(?=^\1[\w-]+\s*:|(?![\s\S]))/gm)) {
        const expr = attr(m[4]!, 'ScheduleExpression') ?? attr(m[4]!, 'Schedule')
        if (!expr) continue
        const tz = m[3] === 'ScheduleV2' ? attr(m[4]!, 'ScheduleExpressionTimezone') : 'UTC'
        fact(`${r.name}.${m[2]}`, r.line, { expr, ...(tz && { tz }), target: r.name })
      }
    }
  }
  return out
}

/** Os CronJob do Kubernetes de um YAML (um ou mais documentos separados por `---`). */
function kubernetesSchedules(file: string, text: string): BackendFact[] {
  const out: BackendFact[] = []
  let offset = 0
  for (const doc of text.split(/^---\s*$/m)) {
    const at = offset
    offset += doc.length + 4
    if (!/^kind\s*:\s*CronJob\s*$/m.test(doc)) continue
    const name = /^metadata\s*:\s*\n(?:\s+.*\n)*?\s+name\s*:\s*['"]?([\w.{}\s-]+?)['"]?\s*$/m.exec(doc)?.[1]?.trim()
    const expr = /^\s+schedule\s*:\s*['"]?([^'"\n#]+?)['"]?\s*$/m.exec(doc)?.[1]
    if (!name || !expr) continue
    const tz = /^\s+timeZone\s*:\s*['"]?([\w/+-]+)['"]?\s*$/m.exec(doc)?.[1]
    const image = /^\s+image\s*:\s*['"]?([^'"\s]+)/m.exec(doc)?.[1]
    out.push({ kind: 'schedule', name, file, line: lineOf(text, at + doc.search(/^kind\s*:/m)), detail: scheduleDetail({ expr, ...(tz && { tz }), target: image ? `${name} (${image})` : name }) })
  }
  return out
}

/** A classe que contém a posição (a última declarada antes dela). */
function enclosingClass(text: string, index: number): string | undefined {
  let name: string | undefined
  for (const m of text.slice(0, index).matchAll(/\b(?:class|record)\s+(\w+)/g)) name = m[1]
  return name
}

function codeSchedules(file: string, raw: string): BackendFact[] {
  const text = C_LIKE.test(file) ? withoutComments(raw) : raw
  const out: BackendFact[] = []
  const fact = (name: string | undefined, index: number, s: Schedule) => {
    if (name) out.push({ kind: 'schedule', name, file, line: lineOf(text, index), detail: scheduleDetail(s) })
  }
  if (text.includes('PeriodicTimer') || text.includes('Timer(')) {
    for (const m of text.matchAll(/\bnew\s+PeriodicTimer\(\s*TimeSpan\.From(\w+)\(\s*([\d.]+)\s*\)/g)) {
      const cls = enclosingClass(text, m.index ?? 0)
      const expr = isoDuration(m[1]!, m[2]!)
      if (expr) fact(cls, m.index ?? 0, { expr, ...(cls && { target: cls }) })
    }
    for (const m of text.matchAll(/\bnew\s+(?:System\.Threading\.)?Timer\([^;]*?,[^;]*?,[^;]*?,\s*TimeSpan\.From(\w+)\(\s*([\d.]+)\s*\)\s*\)/g)) {
      const cls = enclosingClass(text, m.index ?? 0)
      const expr = isoDuration(m[1]!, m[2]!)
      if (expr) fact(cls, m.index ?? 0, { expr, ...(cls && { target: cls }) })
    }
  }
  // Azure Functions: [Function("Limpeza")] ... [TimerTrigger("0 */5 * * * *")] (o nome vem do atributo ou do método).
  for (const m of text.matchAll(/\[(?:Function|FunctionName)\(\s*(?:nameof\((\w+)\)|"([^"]+)")\s*\)\][\s\S]{0,300}?\[TimerTrigger\(\s*"([^"]+)"/g)) fact(m[2] ?? m[1], m.index ?? 0, { expr: m[3]! })
  for (const m of text.matchAll(/@\w+\.timer_trigger\(\s*schedule\s*=\s*['"]([^'"]+)['"][^)]*\)\s*(?:@[^\n]*\n\s*)*(?:async\s+)?def\s+(\w+)/g)) fact(m[2], m.index ?? 0, { expr: m[1]! })
  // Hangfire: RecurringJob.AddOrUpdate<Limpeza>("limpeza", x => x.Rodar(), "0 3 * * *" | Cron.Daily(3), new RecurringJobOptions { TimeZone = ... }).
  for (const m of text.matchAll(/\bRecurringJob\.AddOrUpdate(?:<(\w+)>)?\(\s*(?:"([^"]+)"\s*,)?([^;]*?),\s*(?:"([^"]+)"|Cron\.(\w+)\(([^)]*)\))([^;]*)\)\s*;/g)) {
    const expr = m[4] ?? `Cron.${m[5]}(${m[6]})`
    const tz = /FindSystemTimeZoneById\(\s*"([^"]+)"/.exec(m[7]!)?.[1] ?? (/TimeZoneInfo\.Local/.test(m[7]!) ? 'local' : undefined)
    fact(m[2] ?? m[1], m.index ?? 0, { expr, ...(tz && { tz }), ...(m[1] && { target: m[1] }) })
  }
  // Quartz: .ForJob(chave ou <Job>) ... .WithCronSchedule("0 0 3 * * ?").
  for (const m of text.matchAll(/\.ForJob(?:<(\w+)>\(\)|\(\s*(?:"([^"]+)"|(\w+))\s*\))[\s\S]{0,400}?\.WithCronSchedule\(\s*"([^"]+)"/g)) {
    const job = m[1] ?? m[2] ?? m[3]
    fact(job, m.index ?? 0, { expr: m[4]!, ...(job && { target: job }) })
  }
  // node-cron: cron.schedule('0 3 * * *', limpar, { timezone: 'America/Sao_Paulo' }).
  for (const m of text.matchAll(/\bcron\.schedule\(\s*['"]([^'"]+)['"]\s*,\s*([\w.]+)?([^;\n]*)/g)) {
    const tz = /timezone\s*:\s*['"]([^'"]+)['"]/.exec(m[3]!)?.[1]
    const fn = m[2] && !/^(async|function)$/.test(m[2]) ? m[2].split('.').pop() : undefined
    fact(fn ?? `cron ${m[1]}`, m.index ?? 0, { expr: m[1]!, ...(tz && { tz }), ...(fn && { target: fn }) })
  }
  // Celery beat: 'limpar-anexos': { 'task': 'anexos.tasks.limpar', 'schedule': crontab(minute=0, hour=3) }.
  for (const m of text.matchAll(/['"]([\w.:-]+)['"]\s*:\s*\{\s*['"]task['"]\s*:\s*['"]([\w.]+)['"]\s*,\s*['"]schedule['"]\s*:\s*(crontab\([^)]*\)|timedelta\([^)]*\)|[\d.]+)/g)) {
    fact(m[1], m.index ?? 0, { expr: m[3]!, target: m[2]!.split('.').pop()! })
  }
  return out
}

const K8S = /\.ya?ml$/i

export const schedulesSource: FactSource = {
  id: 'schedules',
  kinds: ['schedule'],
  matches: (file) => CODE.test(file) || isInfraFile(file) || K8S.test(file),
  facts(file, text) {
    if (isTerraform(file)) return terraformSchedules(file, text)
    const out: BackendFact[] = []
    if (isCloudFormation(file, text)) out.push(...cloudformationSchedules(file, text))
    if (K8S.test(file) && text.includes('CronJob')) out.push(...kubernetesSchedules(file, text))
    if (CODE.test(file)) out.push(...codeSchedules(file, text))
    return out
  },
  citation: (f) => citeByName('schedule', f.name)
}

// ---- {{> jobs}}: o job com quando ele roda ------------------------------------------------------------------------

