import { validateBackendContract } from '@vvpost/schemas'
import type { LoadedWorkspace } from '@vvpost/core/connectors/workspace'
import type { BackendApplyResult, BackendContractView, BackendOverview } from '@shared/ipc'
import { t } from './i18n'

/**
 * A aba Backend da Documentação (contrato do backend, etapa 6): a cobertura do backend pela documentação e o contrato
 * (`contrato.obk` e `backend/*.obk`) com o que o código mudou desde o último sync. O app chama o mesmo
 * `vvpost backend` do terminal e do MCP, no processo, com a saída em JSON: o que a aba mostra e grava é o que o CLI
 * mostraria e gravaria. Os extratores dos plugins já estão registrados pelo app (refreshPluginExtractors).
 */

/** Quantos fatos não citados de cada tipo vão para a tela. */
const UNCOVERED_SHOWN = 200
/** Quantos objetos do contrato de cada tipo vão para a tela. */
const OBJECTS_SHOWN = 500

/** `vvpost backend <argv>` no mesmo processo, com a saída em JSON. */
async function runBackend(dir: string, argv: string[]): Promise<{ code: number; json: Record<string, unknown>; warnings: string[] }> {
  const { backendCommand } = await import('./cli/backend')
  let out = ''
  let err = ''
  const code = await backendCommand([...argv, '--workspace', dir, '--json', '-'], {
    stdout: (s) => void (out += s),
    stderr: (s) => void (err += s),
    env: { ...process.env, VVPOST_NO_PLUGINS: '1', VVPOST_PROJECT: '' },
    cwd: dir,
    isTTY: false,
    appDir: ''
  })
  let json: Record<string, unknown> = {}
  try {
    json = out.trim() ? (JSON.parse(out) as Record<string, unknown>) : {}
  } catch {
    json = {}
  }
  const warnings = err
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  return { code, json, warnings }
}

/** O contrato lido arquivo a arquivo, com os objetos por tipo. null: o projeto não tem contrato. */
export async function readContractView(dir: string): Promise<BackendContractView | null> {
  const [{ contractFiles, legacyContractFiles }, { parseContractText }] = await Promise.all([
    import('@vvpost/core/docs/facts/docs'),
    import('@vvpost/core/docs/facts/contract-format')
  ])
  const files = await contractFiles(dir)
  const legacy = (await legacyContractFiles(dir)).map((f) => f.rel)
  if (!files.length) return legacy.length ? { files: [], legacy, issues: [], kinds: [] } : null
  const issues: { file: string; message: string }[] = []
  const kinds = new Map<string, BackendContractView['kinds'][number]>()
  for (const f of files) {
    let data: unknown
    try {
      data = parseContractText(f.rel, f.text)
    } catch (err) {
      issues.push({ file: f.rel, message: (err as Error).message })
      continue
    }
    const result = validateBackendContract(data)
    if (!result.ok) {
      issues.push({ file: f.rel, message: result.issues.map((i) => `${i.path || '/'} ${i.message}`).join('; ') })
      continue
    }
    for (const [kind, list] of Object.entries(result.value.objects ?? {})) {
      const entry = kinds.get(kind) ?? { kind, total: 0, extracted: 0, declared: 0, ignored: 0, objects: [] }
      kinds.set(kind, entry)
      for (const [name, o] of Object.entries(list)) {
        const origin = o.origin ?? 'declared'
        entry.total++
        if (o.ignore) entry.ignored++
        else if (origin === 'extracted') entry.extracted++
        else entry.declared++
        if (entry.objects.length >= OBJECTS_SHOWN) continue
        const at = o.source?.[0]
        entry.objects.push({
          name,
          origin,
          file: f.rel,
          ...(o.summary && { summary: o.summary }),
          ...(o.ignore && { ignore: true }),
          ...(o.status && { status: o.status }),
          ...(o.tags?.includes('asyncapi') && { asyncapi: true }),
          ...(at && { source: { file: at.file, ...(at.line !== undefined && { line: at.line }) } })
        })
      }
    }
  }
  return {
    files: files.map((f) => f.rel),
    legacy,
    issues,
    kinds: [...kinds.values()].sort((a, b) => b.total - a.total || a.kind.localeCompare(b.kind))
  }
}

/** A cobertura, o contrato e o que o `vvpost backend sync` mudaria agora (sem gravar). */
export async function backendOverview(dir: string, ws: LoadedWorkspace): Promise<BackendOverview> {
  const [{ workspaceCoverage }, { referencedWorkspaces }] = await Promise.all([
    import('@vvpost/core/docs/facts/workspace-coverage'),
    import('./workspace/references')
  ])
  const references = await referencedWorkspaces(dir).catch(() => [])
  const coverage = await workspaceCoverage(ws, { limit: UNCOVERED_SHOWN, references })
  const contract = await readContractView(dir)
  let sync: BackendOverview['sync'] = null
  if (contract && contract.files.length && !contract.issues.length) {
    const r = await runBackend(dir, ['sync', '--check'])
    if (r.code === 0 || r.code === 1) {
      const changes = Array.isArray(r.json['changes']) ? (r.json['changes'] as NonNullable<BackendOverview['sync']>['changes']) : []
      sync = { changes, warnings: r.warnings }
    } else sync = { changes: [], warnings: r.warnings, error: r.warnings.join(' ') || t('o vvpost backend sync falhou') }
  }
  return { coverage, contract, sync }
}

/**
 * `init` (o contrato.obk com o que o código tem hoje) ou `sync` (o extraído em dia; o escrito à mão fica). `migrate`
 * passa o vvpost.backend.json de antes para .obk. Grava e devolve o que mudou.
 */
export async function backendApply(dir: string, action: 'init' | 'sync' | 'migrate'): Promise<BackendApplyResult> {
  if (!['init', 'sync', 'migrate'].includes(action)) throw new Error(t('ação do contrato inválida: {action}', { action: String(action) }))
  const r = await runBackend(dir, [action])
  if (r.code !== 0) throw new Error(r.warnings.map((w) => w.replace(/^vvpost backend \w+: /, '')).join(' ') || t('o vvpost backend {action} falhou', { action }))
  const changes = Array.isArray(r.json['changes']) ? (r.json['changes'] as BackendApplyResult['changes']) : []
  const objects = typeof r.json['objects'] === 'number' ? r.json['objects'] : undefined
  const migrated = Array.isArray(r.json['migrated']) ? (r.json['migrated'] as { from: string; to: string }[]).map((m) => `${m.from} → ${m.to}`) : []
  return {
    action,
    changes,
    ...(objects !== undefined && { objects }),
    ...(migrated.length && { migrated }),
    warnings: r.warnings.filter((w) => !/^vvpost backend/.test(w))
  }
}
