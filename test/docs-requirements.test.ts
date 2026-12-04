import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { composeDocumentation, DOC_DIRECTIVES, requirementOf } from '@vvpost/core/docs'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { loadFlows } from '@vvpost/core/flows/workspace'
import { pageCoverage } from '@vvpost/core/docs/coverage'
import { validateConnector, validateFlow } from '@vvpost/schemas'
import { lintWorkspace } from '../src/main/lint'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function workspace(files: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-req-'))
  dirs.push(dir)
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), typeof data === 'string' ? data : JSON.stringify(data, null, 2))
  }
  return dir
}

const BLOQUEIO = '---\ntipo: requisito\nid: req-bloqueio\nstatus: aceito\n---\n# Bloquear o login depois de 5 senhas erradas\n\nA sexta tentativa em 15 minutos devolve 429\ne não confere a senha.\n\n## Por quê\n\nForça bruta.\n'
const EXPORTA = '---\ntype: requirement\nid: req-exporta\n---\n# Exportar o extrato em CSV\n\nO extrato sai em CSV.\n'

const connector = (requirements?: string[]) => ({
  id: 'loja',
  name: 'Loja',
  version: '1.0.0',
  config: { baseUrl: 'http://localhost' },
  endpoints: [
    {
      id: 'login',
      name: 'Login',
      method: 'POST',
      path: '/login',
      scenarios: [{ id: 'bloqueia', name: 'Bloqueia', assertions: [{ target: 'status', operator: 'equals', expected: 429 }], ...(requirements && { requirements }) }]
    }
  ]
})

const flow = { id: 'extrato', name: 'Extrato', nodes: [], cases: [{ id: 'csv', name: 'CSV', requirements: ['req-exportaa'] }] }

describe('requisito como objeto citável', () => {
  it('a página com tipo: requisito é o requisito: id, título, status e o primeiro parágrafo como enunciado', () => {
    expect(requirementOf('docs/req/bloqueio.md', BLOQUEIO)).toEqual({
      id: 'req-bloqueio',
      file: 'docs/req/bloqueio.md',
      line: 3,
      title: 'Bloquear o login depois de 5 senhas erradas',
      status: 'aceito',
      statement: 'A sexta tentativa em 15 minutos devolve 429 e não confere a senha.'
    })
    expect(requirementOf('docs/x.md', '---\ntipo: adr\nid: adr-1\n---\n# X\n')).toBeNull()
    expect(requirementOf('docs/x.md', '---\ntipo: requisito\n---\n# Sem id\n')).toBeNull()
  })

  it('o schema aceita requirements no cenário, no fluxo e no caso, e recusa id inválido', () => {
    expect(validateConnector(connector(['req-bloqueio'])).ok).toBe(true)
    expect(validateFlow({ ...flow, requirements: ['req-exporta'] }).ok).toBe(true)
    expect(validateConnector(connector(['com espaço'])).ok).toBe(false)
  })

  it('{{> req id}} monta o título, o enunciado e o que o prova; sem prova, diz; id que não existe é erro com o parecido', async () => {
    const dir = workspace({
      'docs/req/bloqueio.md': BLOQUEIO,
      'docs/req/exporta.md': EXPORTA,
      'connectors/loja.connector.vvpost.json': connector(['req-bloqueio']),
      'flows/extrato.flow.vvpost.json': { ...flow, requirements: ['req-bloqueio'] }
    })
    const ws = await loadWorkspace(dir)
    const composed = await composeDocumentation(ws, await loadFlows(dir), {
      projectName: 'Loja',
      source: '# Segurança\n\n{{> req req-bloqueio}}\n\n{{> req req-exporta}}\n\n{{> req req-bloquei}}\n',
      config: { toc: false }
    })
    expect(composed.markdown).toContain('> **Bloquear o login depois de 5 senhas erradas** (`req-bloqueio`, aceito)')
    expect(composed.markdown).toContain('> A sexta tentativa em 15 minutos devolve 429 e não confere a senha.')
    expect(composed.markdown).toContain('> Provado por: `loja/login/bloqueia`, `extrato`.')
    expect(composed.markdown).toContain('> _Nenhum cenário ou fluxo prova este requisito ainda._')
    expect(composed.diagnostics.map((d) => `${d.severity} ${d.line} ${d.message}`)).toEqual([expect.stringMatching(/^error 7 requisito "req-bloquei" não existe.*quis dizer "req-bloqueio"/)])
    expect(composed.includes).toEqual(expect.arrayContaining(['docs/req/bloqueio.md', 'docs/req/exporta.md']))
    expect(DOC_DIRECTIVES.some((d) => d.kind === 'req')).toBe(true)
  })

  it('o lint acusa o requisito sem prova, o id repetido e a citação de um id que não existe (página e teste)', async () => {
    const dir = workspace({
      'docs/req/bloqueio.md': BLOQUEIO,
      'docs/req/exporta.md': EXPORTA,
      'docs/req/outro.md': '---\ntipo: requisito\nid: req-exporta\n---\n# Repetido\n',
      'docs/seguranca.md': '# Segurança\n\n{{> req req-bloqueio}}\n\n{{> req req-sumiu}}\n\n```\n{{> req req-no-codigo}}\n```\n',
      'connectors/loja.connector.vvpost.json': connector(['req-bloqueio']),
      'flows/extrato.flow.vvpost.json': flow
    })
    const result = await lintWorkspace(dir)
    const found = result.findings.filter((f) => f.code.startsWith('doc-req-')).map((f) => `${f.code} ${f.severity} ${f.file}:${f.line ?? ''} ${f.label}`)
    expect(found.sort()).toEqual(
      [
        'doc-req-missing error docs/req/outro.md:3 req-exporta',
        'doc-req-missing error docs/seguranca.md:5 req-sumiu',
        'doc-req-missing error flows/extrato.flow.vvpost.json:10 extrato#csv',
        'doc-req-unproven warn docs/req/exporta.md:3 req-exporta'
      ].sort()
    )
    const typo = result.findings.find((f) => f.label === 'extrato#csv')!
    expect(typo.hint).toContain('"req-exporta"')
  })

  it('a medida conta a seção que cita um requisito provado, e a página do requisito provado, como provadas', () => {
    const catalog = { endpoints: new Map(), connectors: new Set<string>(), flows: new Set<string>(), facts: new Set<string>(), requirements: new Map([['req-bloqueio', true]]) }
    const page = pageCoverage('docs/seguranca.md', '## A\n\n{{> req req-bloqueio}}\n\n## B\n\n{{> req req-exporta}}\n', catalog)
    expect(page.sections.map((s) => `${s.title} ${s.trust}`)).toEqual(['A proven', 'B cited'])
    const own = pageCoverage('docs/req/bloqueio.md', '# Bloquear\n\nTexto.\n', catalog, undefined, { proven: true })
    expect(own.sections.map((s) => s.trust)).toEqual(['proven'])
  })
})
