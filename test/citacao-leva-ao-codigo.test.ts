import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { composeDocumentation } from '@vvpost/core/docs'
import { contractText } from '@vvpost/core/docs/facts/contract-format'
import { workspaceFacts } from '@vvpost/core/docs/facts/docs'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { loadFlows } from '@vvpost/core/flows/workspace'
import { main } from '../src/main/cli/index'

// Regra do Victor (07/12): a página cita o código, nunca o contrato. O .obk guarda o @arquivo:linha de cada objeto que
// veio do código; o "Onde" das tabelas e o lugar do fato são esse arquivo e essa linha. O objeto que só o contrato
// declara (sem código) aparece sem caminho. Vale no repositório único e na documentação separada (code.root), no
// Markdown e no HTML (o PDF sai do mesmo HTML).
const base = mkdtempSync(join(tmpdir(), 'vvpost-citacao-'))
afterAll(() => rmSync(base, { recursive: true, force: true }))

function write(root: string, files: Record<string, string>) {
  for (const [p, t] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true })
    writeFileSync(join(root, p), t)
  }
}

const CONTRATO = contractText('contrato.obk', {
  objects: {
    // Veio do código, de um arquivo que nenhum extrator lê: só o contrato sabe dele, com o lugar no código.
    integration: { Correios: { summary: 'Frete', attributes: { technology: 'HttpClient', base: ['correios.com.br'] }, source: [{ file: 'legado/correios.pl', line: 4 }], origin: 'extracted' } },
    // A pista do Victor: o {{> events}} citava o contrato. A fila, quem publica e o webhook vêm do código pelo contrato.
    queue: { pedidos: { source: [{ file: 'legado/fila.pl', line: 7 }], origin: 'extracted' } },
    publish: { pedidos: { source: [{ file: 'legado/loja.pl', line: 21 }], origin: 'extracted' } },
    webhook: { 'pedido.pago': { source: [{ file: 'legado/loja.pl', line: 30 }], origin: 'extracted' } },
    // Declarado à mão, sem código nenhum.
    schedule: { 'relatorio-noturno': { summary: 'Criada no console da AWS', attributes: { expression: 'cron(0 3 * * ? *)', target: 'job:RelatorioDiario' } } }
  }
})

const PAGINA = '# Projeto\n\nO frete sai pelo `integration:Correios`.\n\n{{> integrations}}\n\n{{> jobs}}\n\n{{> facts integration}}\n\n{{> facts schedule}}\n\n{{> events}}\n'
const CONTRATO_RE = /\.obk|vvpost\.backend\.json/

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : [join(dir, n)]))
}

async function confere(ws: string) {
  const facts = await workspaceFacts({ dir: ws })
  expect(facts.byName.get('integration:Correios')).toMatchObject({ file: 'legado/correios.pl', line: 4 })

  const workspace = await loadWorkspace(ws)
  const doc = await composeDocumentation(workspace, await loadFlows(ws), { projectName: 'Loja', source: PAGINA, config: { toc: false } })
  expect(doc.markdown).toContain('`legado/correios.pl:4`')
  expect(doc.markdown).toContain('`relatorio-noturno`')
  for (const lugar of ['legado/fila.pl:7', 'legado/loja.pl:21', 'legado/loja.pl:30']) expect(doc.markdown).toContain(`\`${lugar}\``)
  expect(doc.markdown, 'uma citação renderizada aponta para o contrato').not.toMatch(CONTRATO_RE)

  let out = ''
  const io = { stdout: (s: string) => void (out += s), stderr: (s: string) => void (out += s), env: { LANG: 'pt_BR.UTF-8', VVPOST_NO_PLUGINS: '1' }, cwd: ws, isTTY: false, appDir: '' }
  const site = join(ws, '..', 'site-out')
  expect(await main(['docs', 'export', '--workspace', ws, '--out', site, '--no-plugins'], io as never), out).toBe(0)
  const html = files(site)
    .filter((f) => f.endsWith('.html'))
    .map((f) => readFileSync(f, 'utf8'))
    .join('\n')
  expect(html).toContain('legado/correios.pl:4')
  expect(html, 'uma citação no HTML aponta para o contrato').not.toMatch(CONTRATO_RE)
}

describe('a citação leva ao código, nunca ao contrato', () => {
  it('repositório único', async () => {
    const root = mkdtempSync(join(base, 'unico-'))
    write(root, {
      'legado/correios.pl': '#!/usr/bin/perl\n\n\nmy $url = "https://correios.com.br";\n',
      'vvpost/contrato.obk': CONTRATO,
      'vvpost/docs/projeto.md': PAGINA
    })
    mkdirSync(join(root, '.git'))
    await confere(join(root, 'vvpost'))
  })

  it('documentação num repositório separado do código (code.root)', async () => {
    const parent = mkdtempSync(join(base, 'separado-'))
    write(join(parent, 'loja-backend'), { 'legado/correios.pl': '#!/usr/bin/perl\n\n\nmy $url = "https://correios.com.br";\n' })
    mkdirSync(join(parent, 'loja-backend', '.git'))
    write(join(parent, 'loja-docs'), {
      'vvpost/vvpost.docs.json': JSON.stringify({ code: { root: '../../loja-backend' } }),
      'vvpost/contrato.obk': CONTRATO,
      'vvpost/docs/projeto.md': PAGINA
    })
    mkdirSync(join(parent, 'loja-docs', '.git'))
    await confere(join(parent, 'loja-docs', 'vvpost'))
  })
})
