import { readFile } from 'node:fs/promises'
import { app } from 'electron'
import type { ResourceUsage } from '@shared/ipc'
import { parseSmapsRollup } from './smaps'

/**
 * Memória do app somando todos os processos do Electron.
 *
 * A métrica muda por plataforma para evitar contar a mesma página várias vezes:
 * somar o working set (RSS) conta de novo, em cada processo, as bibliotecas do
 * Chromium compartilhadas entre eles, e infla o total em ~2x no Linux.
 * - Linux: memória privada, Pss_Anon + Pss_Shmem de /proc/<pid>/smaps_rollup (a parte
 *   proporcional da memória anônima e da compartilhada do Chromium). Fica de fora o Pss_File,
 *   as páginas do próprio binário do Electron e das bibliotecas, que o kernel pode descartar e
 *   reler do disco (~120 MB num app parado). É o número comparável ao private bytes do Windows e
 *   o que a meta de 150 MB mede (decisão do Victor, 08/12); o PSS inteiro segue em `pssMB`.
 * - Windows: private bytes, o mesmo número da coluna "Memória" do Gerenciador de Tarefas.
 * - macOS: working set (o Electron não expõe nada melhor).
 */
export async function getResourceUsage(): Promise<ResourceUsage> {
  const metrics = app.getAppMetrics()
  const perProcess = await Promise.all(metrics.map((m) => processMemoryKB(m.pid, m.memory)))

  const byProcessType: Record<string, number> = {}
  let totalKB = 0
  let pssKB = 0
  metrics.forEach((metric, i) => {
    const { kb, pss } = perProcess[i] ?? { kb: 0, pss: 0 }
    totalKB += kb
    pssKB += pss ?? kb
    byProcessType[metric.type] = round((byProcessType[metric.type] ?? 0) + kb / 1024)
  })

  return {
    totalMemoryMB: round(totalKB / 1024),
    metric: memoryMetric,
    ...(memoryMetric === 'private' && { pssMB: round(pssKB / 1024) }),
    byProcessType,
    engine: 'ready'
  }
}

const memoryMetric: ResourceUsage['metric'] =
  process.platform === 'linux' ? 'private' : process.platform === 'win32' ? 'privateBytes' : 'workingSet'

async function processMemoryKB(pid: number, memory: Electron.MemoryInfo): Promise<{ kb: number; pss?: number }> {
  if (memoryMetric === 'private') {
    try {
      const parsed = parseSmapsRollup(await readFile(`/proc/${pid}/smaps_rollup`, 'utf8'))
      if (parsed) return parsed
    } catch {
      // Processo encerrou entre getAppMetrics() e a leitura: cai no working set.
    }
  }
  if (memoryMetric === 'privateBytes' && memory.privateBytes !== undefined) return { kb: memory.privateBytes }
  return { kb: memory.workingSetSize }
}

function round(value: number): number {
  return Math.round(value * 10) / 10
}
