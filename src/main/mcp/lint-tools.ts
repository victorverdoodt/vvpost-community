import type { LintFinding, LintSeverity } from '@vvpost/core/lint'
import { ToolError, type McpTool, type ToolContext } from './tools'

/**
 * O lint para o agente (docs/lint.md): `lint_project` devolve os achados com `code` e `hint`, e cada
 * escrita devolve os achados que ela trouxe (lintAfterWrite), comparando com a última leitura.
 */

const MAX_FINDINGS = 200
const AFTER_WRITE_FINDINGS = 5
const LEVELS: readonly LintSeverity[] = ['error', 'warn', 'info', 'hint']

/** Os achados da última leitura de cada pasta, para a escrita seguinte dizer só o que é novo. */
const lastSeen = new Map<string, Set<string>>()
// O caminho de um achado é a posição nas listas ($.drift[3], $.connectors[2].endpoints[0]), que anda quando outro item
// entra antes: a migration nova empurrava o drift, e o conector renomeado (avisaja → zapnotifica) mudava de lugar na
// ordem e trazia como novos os achados de todos os outros. Sem a posição, o achado que já existia não volta como novo.
export const keyOf = (f: Pick<LintFinding, 'code' | 'file' | 'path' | 'message'>) => `${f.code}\0${f.file}\0${f.path.replace(/\[\d+\]/g, '[]')}\0${f.message}`

/** A chave de cada achado, com a vez em que ela aparece: dois achados iguais em itens diferentes contam como dois. */
export function keysOf(findings: readonly Pick<LintFinding, 'code' | 'file' | 'path' | 'message'>[]): string[] {
  const seen = new Map<string, number>()
  return findings.map((f) => {
    const key = keyOf(f)
    const n = (seen.get(key) ?? 0) + 1
    seen.set(key, n)
    return `${key}\0${n}`
  })
}

function forAgent(f: LintFinding, ctx: ToolContext) {
  return {
    code: f.code,
    severity: f.severity,
    file: f.file,
    ...(f.line !== undefined && { line: f.line }),
    ...(f.label && { where: ctx.sanitizer.text(f.label) }),
    message: ctx.sanitizer.text(f.message),
    ...(f.hint && { hint: f.hint }),
    ...(f.format !== 'vvpost' && { source: 'openapi' })
  }
}

const lintProject: McpTool = {
  name: 'lint_project',
  title: 'Conferir as regras de estilo e os erros comuns do projeto',
  description:
    'Roda o lint do projeto: o ruleset do time em .vvpost/ruleset.yaml (formato do Spectral, regras por JSONPath) ou o vvpost:recommended ' +
    '(descrição de conector e endpoint, resposta de exemplo com schema, cenário com asserção de status, caminho em kebab-case, segredo sem isSecret, ' +
    'página de docs/ sem endpoint citado, diagrama C4 que divergiu do catálogo e citação a endpoint ou conector removido) e, se o ruleset pedir, as regras de OpenAPI na spec exportada. Cada achado vem com code, arquivo, linha e hint ' +
    'de como corrigir. Complementa o vvpost validate (estrutura); o lint é estilo e completude.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      severity: { enum: LEVELS, description: 'Só achados deste nível para cima (padrão: hint, todos).' },
      file: { type: 'string', description: 'Só achados deste arquivo (relativo ao projeto) ou dos arquivos que começam com ele.' },
      code: { type: 'string', description: 'Só achados desta regra.' },
      limit: { type: 'integer', minimum: 1, maximum: MAX_FINDINGS, description: `Padrão: 50, até ${MAX_FINDINGS}.` }
    }
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  async call(args, ctx) {
    const [{ lintWorkspace }, { RulesetError }] = await Promise.all([import('../lint'), import('@vvpost/core/lint')])
    let result
    try {
      result = await lintWorkspace(ctx.workspaceDir)
    } catch (err) {
      if (err instanceof RulesetError) throw new ToolError(err.message, { code: 'INVALID_RULESET', hint: 'corrija o .vvpost/ruleset.yaml (docs/lint.md) e chame de novo' })
      throw err
    }
    lastSeen.set(ctx.workspaceDir, new Set(keysOf(result.findings)))
    const level = LEVELS.indexOf((args['severity'] as LintSeverity | undefined) ?? 'hint')
    const file = args['file'] as string | undefined
    const code = args['code'] as string | undefined
    const limit = (args['limit'] as number | undefined) ?? 50
    const matching = result.findings.filter(
      (f) => LEVELS.indexOf(f.severity) <= level && (!file || f.file === file || f.file.startsWith(file)) && (!code || f.code === code)
    )
    return {
      ruleset: result.ruleset ?? 'vvpost:recommended',
      summary: result.summary,
      total: matching.length,
      findings: matching.slice(0, limit).map((f) => forAgent(f, ctx)),
      ...(matching.length > limit && { truncated: true }),
      ...(result.issues.length && { rulesetIssues: result.issues })
    }
  }
}

/**
 * Antes da primeira escrita numa pasta: lê os achados como estão, para a escrita dizer só o que ela
 * trouxe. Sem isso, a primeira resposta trazia achados antigos (endpoint sem descrição) como se fossem dela.
 */
export async function lintBaseline(ctx: ToolContext): Promise<void> {
  if (lastSeen.has(ctx.workspaceDir)) return
  try {
    const result = await (await import('../lint')).lintWorkspace(ctx.workspaceDir)
    lastSeen.set(ctx.workspaceDir, new Set(keysOf(result.findings)))
  } catch {
    // Lint quebrado não atrapalha a escrita: a resposta dela mostra os primeiros achados, como antes.
  }
}

/** Um rename leva junto os achados antigos (o conector transnorte que virou nortelog não traz achado "novo"). */
export function carryLintRenames(dir: string, pairs: readonly { from: string; to: string }[]): void {
  const seen = lastSeen.get(dir)
  if (!seen || !pairs.length) return
  for (const key of [...seen]) {
    const moved = pairs.reduce((k, p) => k.split(p.from).join(p.to), key)
    if (moved !== key) seen.add(moved)
  }
}

/** Nomes que o rename trocou no catálogo e ainda estão no código (o codeCommand troca): o sync os acusa até lá. */
const pendingInCode = new Map<string, Set<string>>()

/** Depois de um rename com o código ainda por trocar: o achado doc-code-pending desses nomes não é novo do rename. */
export function expectCodeRenames(dir: string, names: readonly string[]): void {
  if (!names.length) return
  const set = pendingInCode.get(dir) ?? new Set<string>()
  for (const n of names) set.add(n)
  pendingInCode.set(dir, set)
}

/**
 * Depois de uma escrita: os achados de erro e aviso que não estavam na última leitura (sem leitura
 * antes, os primeiros cinco), e a contagem. Lint quebrado não derruba a escrita.
 */
export async function lintAfterWrite(ctx: ToolContext): Promise<Record<string, unknown> | undefined> {
  let result
  try {
    result = await (await import('../lint')).lintWorkspace(ctx.workspaceDir)
  } catch {
    return undefined
  }
  const before = lastSeen.get(ctx.workspaceDir)
  const keys = keysOf(result.findings)
  lastSeen.set(ctx.workspaceDir, new Set(keys))
  const keyAt = new Map(result.findings.map((f, i) => [f, keys[i]!]))
  const relevant = result.findings.filter((f) => f.severity === 'error' || f.severity === 'warn')
  const waiting = pendingInCode.get(ctx.workspaceDir)
  const fromRename = (f: (typeof relevant)[number]) => f.code === 'doc-code-pending' && !!waiting && [...waiting].some((n) => `${f.label ?? ''} ${f.message}`.includes(n))
  const fresh = (before ? relevant.filter((f) => !before.has(keyAt.get(f)!)) : relevant).filter((f) => !fromRename(f))
  // Sem achado novo, a contagem é do que já existia: com o nome "summary", o agente lia "error 129" como erro dele (saleor,
  // benchmark de 07/12).
  if (!fresh.length) return { lint: before ? { existing: result.summary } : { summary: result.summary } }
  return {
    lint: {
      [before ? 'existing' : 'summary']: result.summary,
      [before ? 'new' : 'findings']: fresh.slice(0, AFTER_WRITE_FINDINGS).map((f) => forAgent(f, ctx)),
      ...(fresh.length > AFTER_WRITE_FINDINGS && { more: fresh.length - AFTER_WRITE_FINDINGS }),
      hint: 'achados do lint (estilo e completude, não bloqueiam): corrija junto com a mudança quando fizer sentido; lint_project lista todos'
    }
  }
}

export const LINT_TOOLS: readonly McpTool[] = [lintProject]
