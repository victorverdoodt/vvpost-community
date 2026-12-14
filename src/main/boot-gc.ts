import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import type { WebContents } from 'electron'

/** Espera depois do load da janela: as chamadas do renderer no boot (histórico, busca, plugins) já passaram. */
const BOOT_GC_DELAY_MS = 1500

/**
 * Uma coleta completa do V8 no main process quando o boot termina.
 *
 * O boot carrega dezenas de módulos e monta índices; o lixo disso fica no heap, e o espaço jovem cresce
 * e continua reservado (~10 MB do heap de ~25 MB do main num app parado). O memory reducer do V8 só
 * devolve isso depois de vários segundos sem alocação, e às vezes nunca, se o app segue com timers.
 * Uma coleta "last-resort" devolve as páginas ao SO: no Linux o main caiu de 59 para 47 MB de memória
 * privada. Custa uns 10 a 20 ms, uma vez, com o app já pintado. VVPOST_BOOT_GC=0 desliga.
 */
export function compactAfterBoot(renderer: WebContents): void {
  if (process.env['VVPOST_BOOT_GC'] === '0') return
  renderer.once('did-finish-load', () => {
    setTimeout(collectAll, BOOT_GC_DELAY_MS).unref()
  })
}

function collectAll(): void {
  try {
    // O gc() só existe com --expose-gc; num contexto novo ele aparece sem expor nada ao código do app.
    setFlagsFromString('--expose-gc')
    const gc = runInNewContext('gc') as (options?: object) => void
    gc({ type: 'major', execution: 'sync', flavor: 'last-resort' })
  } catch {
    // Sem a coleta, o V8 devolve a memória sozinho mais tarde.
  }
}
