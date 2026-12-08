import { resolve } from 'node:path'
import { codeGitProblem } from '@vvpost/core/docs/codemap'
import { isUrl } from '../importers/source'
import { syncSpecSources, type SpecSyncEndpoint, type SpecSyncReport } from '../importers/spec-sync'
import type { Io } from './index'
import { t } from '../i18n'

export interface SyncValues {
  connector?: string[]
  link?: string
  check?: boolean
  'dry-run'?: boolean
  prune?: boolean
  'keep-edits'?: boolean
  'fail-on'?: string
  json?: string
  code?: boolean
  done?: boolean
  since?: string
  command?: string
  create?: string
}

const statusText = (): Record<SpecSyncEndpoint['status'], string> => ({
  new: t('novo'),
  updated: t('mudou na spec'),
  conflict: t('conflito'),
  edited: t('editado aqui'),
  linked: t('vinculado'),
  removed: t('saiu da spec')
})

/**
 * vvpost sync (docs/openapi-sync.md): a spec OpenAPI do código como fonte do contrato. Sem opção,
 * aplica; --check só confere e sai com 1 se houver drift (ou, com --fail-on breaking, só se algo
 * quebrar), para o CI; --link vincula um conector feito à mão a uma spec.
 */
export async function syncCommand(dir: string, io: Io, values: SyncValues): Promise<number> {
  if (values.done) return markDone(dir, io)
  if (values.create !== undefined) return createSync(dir, io, values.create)
  if (values.code || values.since !== undefined) return codeSync(dir, io, values)
  const failOn = values['fail-on'] ?? 'drift'
  if (failOn !== 'drift' && failOn !== 'breaking') {
    io.stderr(`vvpost: ${t('--fail-on {value}: use drift ou breaking', { value: failOn })}\n`)
    return 2
  }
  const connectors = (values.connector ?? []).flatMap((v) => v.split(',')).map((v) => v.trim()).filter(Boolean)
  if (values.link !== undefined && connectors.length !== 1) {
    io.stderr(`vvpost: ${t('--link pede o conector a vincular: vvpost sync --link <arquivo | URL> --connector <id>')}\n`)
    return 2
  }
  if (values.command !== undefined && values.link === undefined) {
    io.stderr(`vvpost: ${t('--command vai com --link: vvpost sync --link <spec> --connector <id> --command "<comando que gera a spec>"')}\n`)
    return 2
  }
  if (values.link !== undefined && values.check) {
    io.stderr(`vvpost: ${t('--link grava o vínculo; para só ver o plano, use --dry-run')}\n`)
    return 2
  }
  const apply = !values.check && !values['dry-run']
  // Sem opção: o passo só (docs/openapi-sync.md#um-passo-só): regenera a spec pelo comando do projeto e troca o
  // campo renomeado nos fluxos, exemplos e páginas antes de aplicar a spec.
  if (apply && values.link === undefined) {
    const failed = await regenerate(dir, io, connectors)
    if (failed) return 2
  }
  const report = await syncSpecSources(dir, {
    ...(values.link !== undefined
      ? { link: { connector: connectors[0]!, location: isUrl(values.link) ? values.link : resolve(io.cwd, values.link), ...(values.command && { command: values.command }) } }
      : connectors.length && { connectors }),
    prune: values.prune === true,
    keepEdits: values['keep-edits'] === true,
    apply
  })
  const failed = values.check && report.results.some((r) => (failOn === 'drift' ? r.drift : r.breaking))
  // Sem opção nenhuma, o sync também lê o diff do código (docs/documentation.md#sync-pelo-diff): troca nas páginas o
  // nome que mudou e lista o que sobrou. O --check segue só a spec, para o CI de quem já usa.
  const plain = apply && values.link === undefined && !connectors.length
  const fromCode = plain && !codeGitProblem(dir) ? await (await import('@vvpost/core/docs/diff-sync')).diffSync(dir) : undefined
  // Sem spec vinculada, o sync pelo diff basta: não é erro.
  const specless = !!fromCode && !report.results.length
  const code = specless ? 0 : !report.ok ? 2 : failed ? 1 : 0
  const mask = fromCode ? await maskerFor(dir) : (s: string) => s
  if (values.json === '-') {
    io.stdout(`${mask(JSON.stringify(fromCode ? { ...report, code: fromCode } : report, null, 2))}\n`)
    return code
  }
  if (!specless) {
    for (const e of report.errors) io.stderr(`vvpost: ${e.message}\n`)
    io.stdout(text(report, apply, !!values.check))
  }
  if (fromCode) io.stdout(mask((await import('@vvpost/core/docs/diff-sync')).diffSyncText(fromCode)))
  return code
}

/** Roda o source.command das specs e troca os campos renomeados; true quando um comando falhou. */
async function regenerate(dir: string, io: Io, connectors: string[]): Promise<boolean> {
  const { regenerateSpecs } = await import('../importers/spec-command')
  let regen
  try {
    regen = await regenerateSpecs(dir, { ...(connectors.length && { connectors }), ...(io.signal && { signal: io.signal }) })
  } catch (err) {
    io.stderr(`vvpost: ${(err as Error).message}\n`)
    return true
  }
  for (const r of regen.ran) {
    if (r.ok) io.stdout(`${t('Spec regenerada: {command}', { command: r.command })}\n`)
    else io.stderr(`vvpost: ${t('o comando que regenera a spec falhou: {command}', { command: r.command })}\n${r.output ?? ''}\n`)
  }
  if (regen.ran.some((r) => !r.ok)) return true
  if (!regen.renames.length) return false
  const ops = regen.renames.map((r) => ({ op: 'replaceReferences', from: r.from, to: r.to, optional: true }))
  const reply = await inProcessTool(dir, 'edit_project', { ops })
  if (reply.isError || reply.payload?.['ok'] === false) {
    io.stderr(`vvpost: ${t('a troca do campo renomeado foi recusada: {message}', { message: String(reply.payload?.['error'] ?? JSON.stringify(reply.payload?.['errors'] ?? reply.text)) })}\n`)
    return true
  }
  // Só o que trocou algo: a spec já regenerada é comparada com a do commit, e a troca feita antes não volta.
  if (Number(reply.payload?.['replaced'] ?? 0) > 0) {
    for (const r of regen.renames) io.stdout(`${t('Campo renomeado na spec: {from} → {to} ({schemas})', { from: r.from, to: r.to, schemas: r.schemas.join(', ') })}\n`)
  }
  return false
}

/** Uma ferramenta do MCP no mesmo processo (como o vvpost call): a mesma validação, trilha e revisão do agente. */
async function inProcessTool(dir: string, name: string, args: Record<string, unknown>, codeRepo?: string): Promise<{ isError: boolean; text: string; payload?: Record<string, unknown> }> {
  const [{ createMcpServer }, { createAuthEngine }] = await Promise.all([import('../mcp/server'), import('@vvpost/core/connectors/auth')])
  const server = createMcpServer({ workspaceDir: dir, http: { send: async () => ({ ok: false }), cancel: () => {} } as never, auth: createAuthEngine(), trackExternalEdits: false, surface: 'stdio', ...(codeRepo && { codeRepo }) })
  const reply = (await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })) as {
    result?: { content?: { text?: string }[]; structuredContent?: unknown; isError?: boolean }
    error?: { message: string }
  } | null
  const text = reply?.result?.content?.map((c) => c.text ?? '').join('\n') ?? reply?.error?.message ?? ''
  let payload: Record<string, unknown> | undefined
  try {
    payload = (reply?.result?.structuredContent ?? JSON.parse(text)) as Record<string, unknown>
  } catch {
    payload = undefined
  }
  return { isError: !reply?.result || !!reply.result.isError, text, ...(payload && { payload }) }
}


/**
 * vvpost sync --create <conector>: o sync_code { create } do MCP no mesmo processo (code-first.ts), com o repositório do
 * código para subir a API. Imprime o que criou e o que sobrou.
 */
async function createSync(dir: string, io: Io, connector: string): Promise<number> {
  const problem = codeGitProblem(dir)
  if (problem) {
    io.stderr(`vvpost: ${problem}\n`)
    return 2
  }
  const { codeRepoRoot } = await import('@vvpost/core/docs')
  const repo = await codeRepoRoot(dir)
  const r = await inProcessTool(dir, 'sync_code', { create: connector }, repo ?? undefined)
  const mask = await maskerFor(dir)
  if (r.isError || !r.payload) {
    io.stderr(`vvpost: ${mask(r.payload?.['error'] ? String(r.payload['error']) : r.text)}\n`)
    return 2
  }
  const created = r.payload['created'] as { connector: string; endpoints: string[]; page: string; probe?: { skipped?: string } } | undefined
  const lines: string[] = []
  if (created) {
    lines.push(t('Conector {id}: endpoints do código ({n})', { id: created.connector, n: created.endpoints.length }))
    for (const e of created.endpoints) lines.push(`  ${e}`)
    if (created.probe?.skipped) lines.push(t('Sem sondar a API: {why}', { why: created.probe.skipped }))
    lines.push(t('Página: {file}', { file: created.page }))
  }
  const pending = (r.payload['pending'] as { kind: string; name?: string; action: string }[] | undefined) ?? []
  if (pending.length) {
    lines.push(t('Pendente ({n}):', { n: pending.length }))
    for (const p of pending) lines.push(`- ${p.kind}${p.name ? ` ${p.name}` : ''}: ${p.action}`)
  }
  io.stdout(mask(`${lines.join('\n')}\n`))
  return 0
}

/**
 * vvpost sync --code: só o diff do código desde o último sync concluído (ou --since <ref>). Aplica o mecânico e lista o
 * que sobrou; --dry-run só lista; --check sai com 1 se sobrou algo.
 */
async function codeSync(dir: string, io: Io, values: SyncValues): Promise<number> {
  const { diffSync, diffSyncText } = await import('@vvpost/core/docs/diff-sync')
  const problem = codeGitProblem(dir)
  if (problem) {
    io.stderr(`vvpost: ${problem}\n`)
    return 2
  }
  let result
  try {
    result = await diffSync(dir, { apply: !values.check && !values['dry-run'], ...(values.since !== undefined && { base: values.since }) })
  } catch (err) {
    io.stderr(`vvpost: ${(err as Error).message}\n`)
    return 2
  }
  // As linhas das páginas citadas vão para o terminal: um segredo do projeto escrito numa página sai mascarado.
  const mask = await maskerFor(dir)
  if (values.json === '-') io.stdout(`${mask(JSON.stringify(result, null, 2))}\n`)
  else io.stdout(mask(diffSyncText(result)))
  return values.check && result.pending.length ? 1 : 0
}

async function maskerFor(dir: string): Promise<(text: string) => string> {
  const [{ createSecretSanitizer }, { loadWorkspace }] = await Promise.all([import('@vvpost/core/sanitizer'), import('@vvpost/core/connectors/workspace')])
  const sanitizer = createSecretSanitizer()
  try {
    sanitizer.addWorkspace(await loadWorkspace(dir))
  } catch {
    // workspace que não carrega: sem os valores dele, como o resto do sync
  }
  return (text) => sanitizer.text(text)
}

/** vvpost sync --done: a documentação está em dia; a próxima comparação parte do commit de agora. */
async function markDone(dir: string, io: Io): Promise<number> {
  const { markDocsSynced, DOCS_BASE_FILE } = await import('@vvpost/core/docs/diff-sync')
  const head = await markDocsSynced(dir)
  if (!head) {
    io.stderr(`vvpost: ${t('--done precisa de um repositório Git com ao menos um commit')}\n`)
    return 2
  }
  io.stdout(`${t('Sync concluído: a próxima comparação parte de {commit} ({file})', { commit: head.slice(0, 7), file: DOCS_BASE_FILE })}\n`)
  return 0
}

function text(report: SpecSyncReport, apply: boolean, check: boolean): string {
  const lines: string[] = []
  const STATUS_TEXT = statusText()
  const label = { schema: 'schema', breaks: t('quebra'), only: t('só no VVPost') }
  const pad = Math.max(13, ...[...Object.values(STATUS_TEXT), ...Object.values(label)].map((l) => l.length + 1))
  for (const r of report.results) {
    lines.push(`${r.connector} ← ${r.location}${r.version ? ` (${r.version})` : ''}`)
    for (const e of r.errors) lines.push(`  ${t('erro')}  ${e.file}: ${e.message}`)
    for (const e of r.endpoints) {
      const fields = e.fields?.length ? `: ${e.fields.join(', ')}` : ''
      const what =
        e.status === 'removed'
          ? e.applied
            ? ` ${t('(apagado)')}`
            : ` ${t('(fica; --prune apaga)')}`
          : e.status === 'new'
            ? ''
            : e.applied
              ? ` ${t('(a spec ganha)')}`
              : ` ${t('(fica a versão do projeto)')}`
      const deps = e.dependents?.length ? ` · ${t('depende dele: {list}', { list: e.dependents.join(', ') })}` : ''
      lines.push(`  ${STATUS_TEXT[e.status].padEnd(pad)} ${`${e.method} ${e.path}`.padEnd(28)} ${e.key}${fields}${what}${deps}`)
    }
    for (const s of r.schemas) {
      const state = s.status === 'new' ? STATUS_TEXT.new : s.status === 'updated' ? STATUS_TEXT.updated : s.applied ? t('editado aqui; a spec ganha') : t('editado aqui; fica')
      lines.push(`  ${label.schema.padEnd(pad)} ${s.name} (${state})`)
    }
    for (const b of r.breaks) lines.push(`  ${label.breaks.padEnd(pad)} ${b.file}: ${b.message}`)
    if (r.onlyInProject.length) lines.push(`  ${label.only.padEnd(pad)} ${r.onlyInProject.join(', ')} ${t('(o sync não mexe)')}`)
    if (r.errors.length) continue
    if (!r.drift && !r.changes.length) lines.push(`  ${t('Em dia com a spec')}`)
    else if (apply) {
      const saved = t('{n} arquivo gravado', { n: r.changes.length, plural: '{n} arquivos gravados' })
      lines.push(`  ${saved}${r.drift && r.endpoints.some((e) => !e.applied) ? `; ${t('o que ficou acima segue diferente da spec')}` : ''}`)
    }
    else {
      const diffs = r.endpoints.filter((e) => e.status !== 'linked' || e.fields?.length).length + r.schemas.length
      lines.push(
        `  ${
          check
            ? t('Drift: {n} diferença com a spec; vvpost sync aplica', { n: diffs, plural: 'Drift: {n} diferenças com a spec; vvpost sync aplica' })
            : t('Mudaria {n} arquivo; vvpost sync aplica', { n: r.changes.length, plural: 'Mudaria {n} arquivos; vvpost sync aplica' })
        }`
      )
    }
  }
  return `${lines.join('\n')}\n`
}
