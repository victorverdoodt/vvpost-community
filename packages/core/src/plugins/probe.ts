import type { PluginManifest } from '@vvpost/schemas'
import { PluginWorker, type Ready } from './host'
import { needsNetwork, staticNetworkRules } from '../sandbox/network-rules'
import { t } from '../i18n'

export interface ProbeResult {
  ok: boolean
  problems: string[]
  /** O que o processo do plugin exportou ao carregar (sem main, nada sobe e fica vazio). */
  exported: Record<'nodes' | 'adapters' | 'exporters' | 'publishers' | 'extractors', string[]>
}

/** O que o manifesto declara (nós, adapters, exportadores, publicadores e extratores) e o processo não exportou. */
export function missingExports(manifest: PluginManifest, ready: Pick<Ready, keyof ProbeResult['exported']>): string[] {
  const c = manifest.contributes
  const declared: [keyof ProbeResult['exported'], string, string[]][] = [
    ['nodes', t('o nó'), (c.nodes ?? []).map((n) => n.type)],
    ['adapters', t('o adapter'), (c.adapters ?? []).map((a) => a.protocol)],
    ['exporters', t('o exportador'), (c.exporters ?? []).map((e) => e.id)],
    ['publishers', t('o publicador'), (c.publishers ?? []).map((p) => p.id)],
    ['extractors', t('o extrator'), (c.extractors ?? []).map((x) => x.id)]
  ]
  return declared.flatMap(([kind, what, names]) => names.filter((n) => !ready[kind].includes(n)).map((n) => t('o manifesto declara {what} {name}, mas o plugin não o exporta', { what, name: n })))
}

/**
 * Carrega um plugin montado como o app carrega (processo isolado, permissões do Node, só a rede que declara) e
 * confere que ele exporta cada nó, adapter, exportador, publicador e extrator do manifesto. É a sonda da matriz de
 * compatibilidade: o mesmo plugin contra a release do VVPost e contra a próxima (a main).
 */
export async function probePlugin(dir: string, entry: string | undefined, manifest: PluginManifest, options: { timeoutMs?: number } = {}): Promise<ProbeResult> {
  const exported: ProbeResult['exported'] = { nodes: [], adapters: [], exporters: [], publishers: [], extractors: [] }
  if (!entry) return { ok: true, problems: [], exported }
  const network = manifest.permissions?.network ?? []
  const worker = new PluginWorker(manifest.id, entry, { idleMs: 60_000 }, { dir, network: staticNetworkRules(network), usesNetwork: needsNetwork(network) })
  const timeoutMs = options.timeoutMs ?? 30_000
  let timer: NodeJS.Timeout | undefined
  try {
    const ready = await Promise.race([
      worker.probe(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(t('o plugin não carregou em {seconds} s', { seconds: Math.round(timeoutMs / 1000) }))), timeoutMs)
      })
    ])
    Object.assign(exported, { nodes: ready.nodes, adapters: ready.adapters, exporters: ready.exporters, publishers: ready.publishers, extractors: ready.extractors })
    const problems = missingExports(manifest, ready)
    return { ok: problems.length === 0, problems, exported }
  } catch (err) {
    return { ok: false, problems: [t('o plugin não carregou: {message}', { message: worker.lastError ?? (err as Error).message })], exported }
  } finally {
    clearTimeout(timer)
    await worker.terminate()
  }
}
