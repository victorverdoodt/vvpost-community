import { t } from '../i18n'

// The local Compose instance owns the worker. A workspace connector may point to another server.
export async function builderBusy(port: number, request = fetch): Promise<boolean> {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(t('Porta local inválida.'))
  const read = async (path: string) => {
    const response = await request('http://127.0.0.1:' + port + path, {
      redirect: 'error', signal: AbortSignal.timeout(5000)
    })
    if (!response.ok) throw new Error(t('Não foi possível consultar o VVBuilder local.'))
    return response.json()
  }
  const [jobs, tasks] = await Promise.all([
    read('/api/jobs/page?size=1&status=running,queued'), read('/api/queue')
  ])
  if (!jobs || typeof jobs !== 'object' || !('total' in jobs) || typeof jobs.total !== 'number' || !Number.isSafeInteger(jobs.total) || jobs.total < 0 || !Array.isArray(tasks)) {
    throw new Error(t('Resposta inesperada do VVBuilder local.'))
  }
  return jobs.total > 0 || tasks.length > 0
}
