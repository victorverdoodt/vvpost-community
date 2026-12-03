import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { it } from 'vitest'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { loadFlows } from '@vvpost/core/flows/workspace'
import { mergeExtends, parseTranslation } from '@vvpost/core/docs'
import { pageCoverage, routeKey, sumCoverage, type CoverageCatalog } from '@vvpost/core/docs/coverage'
import { workspaceFacts } from '@vvpost/core/docs/facts/docs'

/**
 * Quanto da documentação de um workspace vem do projeto (citado ou herdado) e quanto é escrito à mão, e o estado de
 * confiança de cada seção. Medida interna: não aparece no app nem no MCP.
 *
 *   VVPOST_MEDIR=<pasta do workspace> [VVPOST_MEDIR_SAIDA=<arquivo.json>] npx vitest run -c bench/docs/vitest.config.mts
 */
it('mede a documentação', async () => {
  const dir = process.env['VVPOST_MEDIR']
  if (!dir) throw new Error('defina VVPOST_MEDIR com a pasta do workspace')
  const ws = await loadWorkspace(dir)
  const flows = await loadFlows(dir)
  const endpoints = new Map<string, boolean>()
  const routes = new Map<string, string>()
  for (const c of ws.connectors.values()) {
    const base = (c.config?.basePath as string | undefined) ?? ''
    for (const e of c.endpoints ?? []) {
      endpoints.set(`${c.id}/${e.id}`, (e.scenarios?.length ?? 0) > 0)
      for (const path of [e.path, `${base}${e.path}`]) routes.set(routeKey(e.method, path), `${c.id}/${e.id}`)
    }
  }
  const facts = await workspaceFacts(ws)
  const catalog: CoverageCatalog = {
    endpoints,
    connectors: new Set(ws.connectors.keys()),
    flows: new Set(flows.flows.map((f) => f.flow.id)),
    facts: new Set(facts.facts.map((f) => `${f.kind}:${f.name}`)),
    routes
  }
  const files: string[] = []
  const walk = async (d: string) => {
    for (const e of await readdir(d, { withFileTypes: true })) {
      const p = join(d, e.name)
      if (e.isDirectory()) await walk(p)
      else if (e.name.endsWith('.md') && !parseTranslation(e.name)) files.push(relative(dir, p).split(sep).join('/'))
    }
  }
  await walk(join(dir, 'docs'))
  files.sort()
  const pages = []
  for (const file of files) {
    const text = await readFile(join(dir, file), 'utf8')
    const merged = await mergeExtends(text, file, (rel) => readFile(join(dir, rel), 'utf8'))
    pages.push(pageCoverage(file, merged.text, catalog, (i) => merged.lines[i]?.file === file))
  }
  const total = sumCoverage(pages)
  const out = process.env['VVPOST_MEDIR_SAIDA']
  if (out) await writeFile(out, JSON.stringify(total, null, 2))
  const pct = (n: number) => `${(n * 100).toFixed(1)}%`
  console.log(
    [
      `páginas: ${pages.length}`,
      `linhas: ${total.lines.cited} citadas, ${total.lines.inherited} herdadas, ${total.lines.written} escritas à mão (do projeto: ${pct(total.fromProject)})`,
      `seções: ${total.sections.proven} provadas por cenário, ${total.sections.cited} citadas ou herdadas, ${total.sections.written} só escritas à mão`
    ].join('\n')
  )
})
