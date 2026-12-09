#!/usr/bin/env node
// @ts-check
/**
 * `npm run check:changed`: a verificação rápida do que mudou, para quem está no meio do trabalho (pessoa ou agente).
 * Lê os arquivos alterados desde a base (o merge-base com origin/main, ou --base <ref>), mais os do working tree e os
 * novos, e roda só o que eles afetam, nesta ordem:
 *
 *   1. formato: espaço no fim da linha, marcador de conflito e linha em branco no fim (git diff --check; os arquivos
 *      novos pelo mesmo critério). O repositório não tem formatador: o estilo é o do código vizinho.
 *   2. lint: as guardas que leem o código em vez de importá-lo (tradução da interface, fronteira do motor, tokens do
 *      design system) quando a área delas mudou, e o `docs:check` quando a documentação mudou (precisa do build).
 *   3. tipos: só os projetos do tsc que contêm arquivos alterados (node, web, core), em paralelo.
 *   4. testes: `vitest related` com os arquivos alterados (os testes que os importam, direto ou não) e os testes que
 *      mudaram. Mudou dependência, tsconfig ou a configuração do Vitest: a suíte inteira.
 *
 *   node scripts/check-changed.mjs [--base <ref>] [--dry-run] [--json]
 *
 * Sai com 0 quando tudo passa, 1 quando algo falha e 2 quando não dá para ler o Git. Não substitui o CI: o build, o
 * E2E e o benchmark ficam para `npm run typecheck && npm test && npm run build`.
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Mudou um destes: a suíte inteira e todos os projetos do tsc. */
const EVERYTHING = /^(package\.json|package-lock\.json|vitest\.config\.mts|tsconfig(\.\w+)?\.json|packages\/core\/tsconfig\.json|test\/setup-[\w-]+\.ts)$/

/**
 * As guardas que leem o código pelo disco (o `vitest related` não as acha pelos imports): a área que cada uma vigia.
 * Quem cria uma guarda assim acrescenta a linha aqui.
 */
export const GUARDS = [
  { test: 'test/i18n.test.ts', when: /^(src\/renderer\/src\/|src\/main\/|packages\/core\/src\/|scripts\/i18n-scan\.mjs$)/ },
  { test: 'test/core-boundary.test.ts', when: /^packages\/core\// },
  { test: 'test/design-tokens.test.ts', when: /^src\/renderer\// }
]

/** A documentação gerada (npm run docs) e a fonte dela. */
const DOCS = /^(vvpost\/|docs\/|[A-Z_]+(\.pt-BR)?\.md$)/

const CODE = /\.(ts|tsx|mts|cts|js|mjs|cjs|jsx)$/

/**
 * O que rodar para os arquivos alterados (caminhos relativos à raiz, com /). Puro: o teste confere o plano.
 * @param {string[]} files
 * @param {{ hasBuild?: boolean }} [o]
 */
export function plan(files, o = {}) {
  const everything = files.some((f) => EVERYTHING.test(f))
  const code = files.filter((f) => CODE.test(f) || f === 'package.json')
  /** @type {Set<'node' | 'web' | 'core'>} */
  const projects = new Set()
  for (const f of code) {
    if (everything) break
    if (/^src\/renderer\//.test(f)) {
      // O tsconfig.node também confere módulos sem DOM do renderer: os dois, para não deixar escapar.
      projects.add('web').add('node')
    } else if (/^src\/(shared|preload)\//.test(f)) projects.add('web').add('node')
    else if (/^packages\/(core|schemas)\//.test(f)) projects.add('core').add('node')
    else projects.add('node')
  }
  if (everything) ['node', 'web', 'core'].forEach((p) => projects.add(/** @type {'node' | 'web' | 'core'} */ (p)))
  const guards = GUARDS.filter((g) => files.some((f) => g.when.test(f))).map((g) => g.test)
  const tests = everything ? 'all' : code.length ? [...new Set([...code.filter((f) => f !== 'package.json'), ...guards])] : guards
  const docs = files.some((f) => DOCS.test(f))
  return {
    files,
    format: files.length > 0,
    docs: docs ? (o.hasBuild ? 'run' : 'no-build') : 'skip',
    types: ['node', 'web', 'core'].filter((p) => projects.has(/** @type {'node' | 'web' | 'core'} */ (p))),
    tests,
    guards
  }
}

/** @param {string[]} args */
const git = (...args) => {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' })
  return { ok: r.status === 0, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() }
}

/** A base: --base, ou o merge-base com origin/main (ou main), ou só o working tree quando não há nenhum. */
function baseRef(/** @type {string | undefined} */ asked) {
  if (asked) {
    const r = git('merge-base', 'HEAD', asked)
    if (!r.ok) throw new Error(`--base ${asked}: ${r.err}`)
    return r.out
  }
  for (const ref of ['origin/main', 'main']) {
    const r = git('merge-base', 'HEAD', ref)
    if (r.ok && r.out) return r.out
  }
  return 'HEAD'
}

/** Os arquivos alterados desde a base, os do working tree e os novos, sem os apagados. */
export function changedFiles(/** @type {string} */ base) {
  const lists = [git('diff', '--name-only', '--diff-filter=ACMR', base), git('ls-files', '--others', '--exclude-standard')]
  const bad = lists.find((l) => !l.ok)
  if (bad) throw new Error(bad.err)
  return [...new Set(lists.flatMap((l) => l.out.split('\n')).filter(Boolean))].filter((f) => existsSync(join(root, f))).sort()
}

/** Formato dos arquivos novos (sem base no Git): o mesmo do git diff --check. */
function untrackedFormat(/** @type {string[]} */ files) {
  const problems = []
  for (const f of files) {
    let text
    try {
      text = readFileSync(join(root, f), 'utf8')
    } catch {
      continue
    }
    if (text.includes('\0')) continue
    text.split('\n').forEach((line, i) => {
      if (/[ \t]+\r?$/.test(line)) problems.push(`${f}:${i + 1}: trailing whitespace.`)
      if (/^(<{7}|>{7}|={7})( |$)/.test(line)) problems.push(`${f}:${i + 1}: leftover conflict marker`)
    })
    if (/\n\s*\n$/.test(text)) problems.push(`${f}: new blank line at EOF.`)
  }
  return problems
}

/**
 * @param {string} cmd
 * @param {string[]} args
 * @returns {Promise<{ code: number, output: string, ms: number }>}
 */
function run(cmd, args) {
  const started = Date.now()
  return new Promise((resolvePromise) => {
    const child = spawn(cmd, args, { cwd: root, env: { ...process.env, FORCE_COLOR: '0' }, windowsHide: true })
    let output = ''
    child.stdout.on('data', (c) => (output += c))
    child.stderr.on('data', (c) => (output += c))
    child.on('close', (code) => resolvePromise({ code: code ?? 1, output, ms: Date.now() - started }))
    child.on('error', (err) => resolvePromise({ code: 1, output: err.message, ms: Date.now() - started }))
  })
}

const node = process.execPath
const TSC = join(root, 'node_modules', 'typescript', 'bin', 'tsc')
const VITEST = join(root, 'node_modules', 'vitest', 'vitest.mjs')
const TSCONFIG = { node: 'tsconfig.node.json', web: 'tsconfig.web.json', core: 'packages/core/tsconfig.json' }

/** A saída de um passo que falhou, sem o ruído: as últimas linhas. */
const tail = (/** @type {string} */ text, n = 60) => text.trim().split('\n').slice(-n).join('\n')

async function main() {
  const argv = process.argv.slice(2)
  const baseIdx = argv.indexOf('--base')
  const json = argv.includes('--json')
  const dryRun = argv.includes('--dry-run')
  let base
  let files
  try {
    base = baseRef(baseIdx >= 0 ? argv[baseIdx + 1] : undefined)
    files = changedFiles(base)
  } catch (err) {
    console.error(`check:changed: ${/** @type {Error} */ (err).message}`)
    process.exit(2)
  }
  const p = plan(files, { hasBuild: existsSync(join(root, 'out', 'main', 'cli.js')) })
  /** @type {{ step: string, ok: boolean, skipped?: string, ms?: number, detail?: string }[]} */
  const steps = []
  const say = (/** @type {string} */ line) => !json && process.stdout.write(`${line}\n`)
  say(`check:changed: ${files.length} arquivo(s) desde ${base === 'HEAD' ? 'HEAD' : base.slice(0, 10)}`)
  if (dryRun) {
    if (json) process.stdout.write(`${JSON.stringify({ base, ...p }, null, 2)}\n`)
    else say(JSON.stringify({ format: p.format, docs: p.docs, types: p.types, tests: p.tests }, null, 2))
    return 0
  }
  if (!files.length) {
    say('nada mudou')
    if (json) process.stdout.write(`${JSON.stringify({ base, ok: true, files, steps })}\n`)
    return 0
  }
  /** @param {{ step: string, ok: boolean, skipped?: string, ms?: number, detail?: string }} s */
  const record = (s) => {
    steps.push(s)
    say(`${s.skipped ? '-' : s.ok ? '✓' : '✗'} ${s.step}${s.ms !== undefined ? ` (${(s.ms / 1000).toFixed(1)} s)` : ''}${s.skipped ? `: ${s.skipped}` : ''}`)
    if (!s.ok && s.detail) say(s.detail.replace(/^/gm, '    '))
  }

  // 1. Formato.
  const started = Date.now()
  const tracked = git('diff', '--check', base)
  const untracked = git('ls-files', '--others', '--exclude-standard').out.split('\n').filter(Boolean)
  const formatProblems = [...(tracked.ok ? [] : tracked.out.split('\n').filter((l) => /^\S+:\d+:/.test(l))), ...untrackedFormat(untracked)]
  record({ step: 'formato', ok: formatProblems.length === 0, ms: Date.now() - started, ...(formatProblems.length && { detail: formatProblems.slice(0, 40).join('\n') }) })

  // 2. Lint: a documentação gerada (as guardas rodam junto dos testes, no mesmo Vitest).
  if (p.docs === 'run') {
    const r = await run(node, [join(root, 'scripts', 'docs.mjs'), '--check'])
    record({ step: 'docs:check', ok: r.code === 0, ms: r.ms, ...(r.code !== 0 && { detail: tail(r.output) }) })
  } else if (p.docs === 'no-build') record({ step: 'docs:check', ok: true, skipped: 'a documentação mudou, mas falta o build (npm run build e depois npm run docs:check)' })

  // 3. Tipos: os projetos afetados, em paralelo.
  if (p.types.length) {
    const results = await Promise.all(
      p.types.map(async (project) => ({ project, r: await run(node, [TSC, '-p', TSCONFIG[/** @type {'node' | 'web' | 'core'} */ (project)], '--noEmit']) }))
    )
    for (const { project, r } of results) record({ step: `tipos (${project})`, ok: r.code === 0, ms: r.ms, ...(r.code !== 0 && { detail: tail(r.output) }) })
  } else record({ step: 'tipos', ok: true, skipped: 'nenhum arquivo de código mudou' })

  // 4. Testes (com as guardas de lint).
  if (p.tests === 'all') {
    const r = await run(node, [VITEST, 'run'])
    record({ step: 'testes (suíte inteira: dependência ou configuração mudou)', ok: r.code === 0, ms: r.ms, ...(r.code !== 0 && { detail: tail(r.output) }) })
  } else if (p.tests.length) {
    const r = await run(node, [VITEST, 'related', '--run', '--passWithNoTests', ...p.tests])
    const counted = /^\s*Tests\s+(.+)$/m.exec(r.output.replace(/\x1b\[[0-9;]*m/g, ''))
    record({ step: `testes afetados${counted ? `: ${(counted[1] ?? '').trim()}` : ''}`, ok: r.code === 0, ms: r.ms, ...(r.code !== 0 && { detail: tail(r.output) }) })
  } else record({ step: 'testes', ok: true, skipped: 'nenhum arquivo de código mudou' })

  const ok = steps.every((s) => s.ok)
  if (json) process.stdout.write(`${JSON.stringify({ base, ok, files, types: p.types, tests: p.tests, steps })}\n`)
  else say(ok ? 'ok' : 'falhou')
  return ok ? 0 : 1
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().then((code) => process.exit(code))
}
