import type { FactSource } from '../../core/src/docs/backend-facts'
import { citeByName, CODE, DOTNET, scan } from '../../core/src/docs/facts/shared'

/**
 * Jobs em segundo plano e agendados: .NET (`BackgroundService`, `IHostedService`, Quartz `IJob`, Hangfire
 * `RecurringJob.AddOrUpdate`), Spring (`@Scheduled`), Agenda (`agenda.define`), Bree (`{ name, cron }`), Sidekiq e ActiveJob, APScheduler (`add_job`,
 * `@scheduled_job`) e Celery (`@shared_task`, `@app.task`). O nome é a classe ou a função, que é o id.
 */
export const jobsSource: FactSource = {
  id: 'jobs',
  kinds: ['job'],
  matches: (file) => CODE.test(file),
  facts(file, text) {
    const seen = new Set<string>()
    return scan(file, text, 'job', [
      { re: /\bclass\s+(\w+)[^{;]{0,300}?:\s*[^{;]{0,300}?\bBackgroundService\b/g, name: (m) => m[1], detail: () => 'BackgroundService', files: DOTNET, when: ['BackgroundService'] },
      { re: /\bclass\s+(\w+)[^{;]{0,300}?:\s*[^{;]{0,300}?\bIHostedService\b/g, name: (m) => m[1], detail: () => 'IHostedService', files: DOTNET, when: ['IHostedService'] },
      { re: /\bclass\s+(\w+)[^{;]{0,300}?:\s*[^{;]{0,300}?\bIJob\b/g, name: (m) => m[1], detail: () => 'Quartz', files: DOTNET, when: ['IJobExecutionContext'] },
      { re: /\bRecurringJob\.AddOrUpdate(?:<(\w+)>)?\(\s*(?:"([^"]+)")?/g, name: (m) => m[2] ?? m[1], detail: () => 'Hangfire' },
      { re: /@Scheduled\(([^)]*)\)\s*(?:public\s+|protected\s+|private\s+)?(?:\w+\s+)*?void\s+(\w+)/g, name: (m) => m[2], detail: (m) => /(?:cron|fixedRate|fixedDelay)\s*=\s*"?([^",)]+)/.exec(m[1]!)?.[1] },
      // Bree e listas de jobs no mesmo formato: `{ name: 'limpar', cron: '0 * * * *' }`.
      { re: /\{\s*(?:name|nome)\s*:\s*['"]([^'"]+)['"]\s*,\s*(?:cron|schedule)\s*:\s*['"]([^'"]+)['"]/g, name: (m) => m[1], detail: (m) => m[2] },
      // Sidekiq (a classe que inclui o worker, como no GitLab) e ActiveJob.
      { re: /\bclass\s+(\w+)[^\n]*\n(?:[^\n]*\n){0,20}?\s*include\s+(?:ApplicationWorker|Sidekiq::(?:Worker|Job))\b/g, name: (m) => m[1], detail: () => 'Sidekiq', when: ['ApplicationWorker', 'Sidekiq::'] },
      { re: /\bclass\s+(\w+)\s*<\s*(?:ApplicationJob|ActiveJob::Base)\b/g, name: (m) => m[1], detail: () => 'ActiveJob', when: ['ApplicationJob', 'ActiveJob::Base'] },
      { re: /\bagenda\.define\(\s*['"]([^'"]+)['"]/g, name: (m) => m[1] },
      { re: /\.add_job\(\s*(\w+)/g, name: (m) => m[1], detail: () => 'APScheduler' },
      { re: /@\w+\.scheduled_job\([^)]*\)\s*(?:async\s+)?def\s+(\w+)/g, name: (m) => m[1], detail: () => 'APScheduler' },
      { re: /@(?:shared_task|\w+\.task)\b[^\n]*\n\s*(?:async\s+)?def\s+(\w+)/g, name: (m) => m[1], detail: () => 'Celery' }
    ]).filter((f) => !seen.has(f.name) && seen.add(f.name))
  },
  citation: (f) => citeByName('job', f.name)
}
