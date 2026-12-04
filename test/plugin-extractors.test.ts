import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { PluginManager } from '@vvpost/core/plugins'
import { registerPluginExtractors, suggestExtractors } from '@vvpost/core/docs/facts/plugin-extractors'
import { factsDrift, renderFactsMarkdown, workspaceFacts } from '@vvpost/core/docs/facts/docs'
import { workspaceCoverage } from '@vvpost/core/docs/facts/workspace-coverage'
import { readBackendFacts } from '@vvpost/core/docs/facts/read'
import { validatePluginManifest } from '@vvpost/schemas'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'

const base = mkdtempSync(join(tmpdir(), 'vvpost-extractors-'))
const EMPTY_OFFICIAL = join(base, 'official')
mkdirSync(EMPTY_OFFICIAL)
afterAll(() => rmSync(base, { recursive: true, force: true }))

function write(root: string, files: Record<string, string>) {
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, f)), { recursive: true })
    writeFileSync(join(root, f), text)
  }
}

const OUTBOX_SCHEMA = { title: 'Outbox', attributes: { type: 'object', required: ['table'], properties: { table: { type: 'string' }, event: { type: 'string' } } } }

/** Um plugin na pasta do usuário, com o manifesto conferido pelo schema. */
function plugin(userDir: string, id: string, extractors: unknown[], main = 'module.exports = {}') {
  const manifest = { id, name: id, version: '1.0.0', main: 'index.js', apiVersion: 1, contributes: { extractors } }
  const check = validatePluginManifest(manifest)
  expect(check.ok, JSON.stringify(!check.ok && check.issues)).toBe(true)
  write(join(userDir, id), { 'vvpost-plugin.json': JSON.stringify(manifest), 'index.js': main })
}

function repo(files: Record<string, string>) {
  const root = mkdtempSync(join(base, 'repo-'))
  write(root, { ...files, 'vvpost/docs/projeto.md': '# Projeto\n\nO pedido sai por `outbox:PedidoCriado`.\n\n{{> facts outbox}}\n' })
  mkdirSync(join(root, '.git'))
  return root
}

const CODE = {
  'src/Pedidos.cs': 'public class Pedidos\n{\n    Task Criar(Db db) => db.Outbox.Add(new OutboxMessage("PedidoCriado"));\n}\n',
  'src/Estoque.cs': 'public class Estoque\n{\n    Task Baixar(Db db) => db.Outbox.Add(new OutboxMessage("EstoqueBaixado"));\n}\n'
}

describe('extratores de plugin (contributes.extractors)', () => {
  it('padrões: rodam no VVPost, com atributos, ligações e o tipo novo do plugin', async () => {
    const userData = mkdtempSync(join(base, 'ud-'))
    plugin(join(userData, 'plugins'), 'acme-outbox', [
      {
        id: 'outbox',
        title: 'Outbox em tabela',
        kinds: ['outbox'],
        files: '**/*.cs',
        detect: { files: ['*.csproj'] },
        kindSchemas: { outbox: OUTBOX_SCHEMA },
        patterns: [{ kind: 'outbox', regex: 'new OutboxMessage\\("(\\w+)"\\)', attributes: { table: 'OutboxMessages', event: '$1' }, links: [{ rel: 'message', to: 'message:$1' }] }]
      }
    ])
    const manager = new PluginManager({ officialDir: EMPTY_OFFICIAL, userDir: join(userData, 'plugins'), stateFile: join(userData, 'plugins.json') })
    try {
      expect(registerPluginExtractors(await manager.extractors())).toEqual([])
      const ws = await loadWorkspace(join(repo(CODE), 'vvpost'))
      const facts = await workspaceFacts(ws)
      expect(facts.byName.get('outbox:PedidoCriado')).toMatchObject({ file: 'src/Pedidos.cs', line: 3, attributes: { table: 'OutboxMessages', event: 'PedidoCriado' }, links: [{ rel: 'message', to: 'message:PedidoCriado' }] })
      expect(facts.titles?.['outbox']).toBe('Outbox')
      expect(factsDrift('docs/x.md', '`outbox:PedidoCriado` e `outbox:Nada`', facts).map((d) => d.label)).toEqual(['outbox:Nada'])
      expect(renderFactsMarkdown(facts, 'outbox')).toContain('| `EstoqueBaixado` | table: OutboxMessages · event: EstoqueBaixado |')
      expect((await workspaceCoverage(ws)).kinds.find((k) => k.kind === 'outbox')).toMatchObject({ total: 2, cited: 2 })
    } finally {
      registerPluginExtractors([])
      await manager.shutdown()
    }
  })

  it('código: extractors[id].extract no processo do plugin, em lote, com cache e conferência do que volta', async () => {
    const userData = mkdtempSync(join(base, 'ud-'))
    plugin(
      join(userData, 'plugins'),
      'acme-outbox-code',
      [{ id: 'outbox', kinds: ['outbox'], files: ['**/*.cs'], kindSchemas: { outbox: OUTBOX_SCHEMA } }],
      `module.exports = { extractors: { outbox: { extract(ctx) {
  const objects = []
  for (const f of ctx.files) {
    const m = /OutboxMessage\\("(\\w+)"\\)/.exec(f.text)
    if (m) objects.push({ kind: 'outbox', name: m[1], file: f.path, line: f.text.slice(0, m.index).split('\\n').length, attributes: { table: 'OutboxMessages' } })
  }
  // O que não é do extrator fica de fora: outro tipo, arquivo fora do lote.
  objects.push({ kind: 'table', name: 'Intrusa', file: ctx.files[0].path, line: 1 }, { kind: 'outbox', name: 'Fora', file: 'outro/Arquivo.cs', line: 1 })
  return { objects }
} } } }`
    )
    const manager = new PluginManager({ officialDir: EMPTY_OFFICIAL, userDir: join(userData, 'plugins'), stateFile: join(userData, 'plugins.json') })
    try {
      registerPluginExtractors(await manager.extractors())
      const root = repo(CODE)
      const ws = await loadWorkspace(join(root, 'vvpost'))
      const facts = await workspaceFacts(ws)
      expect(facts.facts.filter((f) => f.kind === 'outbox').map((f) => `${f.name} ${f.file}:${f.line}`).sort()).toEqual(['EstoqueBaixado src/Estoque.cs:3', 'PedidoCriado src/Pedidos.cs:3'])
      expect(facts.byName.has('table:Intrusa')).toBe(false)
      expect(facts.byName.has('outbox:Fora')).toBe(false)
      // A segunda leitura vem do cache: com o processo do plugin parado, os fatos continuam lá.
      await manager.shutdown()
      const again = await readBackendFacts(root, { skipDirs: [join(root, 'vvpost')] })
      expect(again.facts.filter((f) => f.kind === 'outbox')).toHaveLength(2)
    } finally {
      registerPluginExtractors([])
      await manager.shutdown()
    }
  })

  it('a sugestão de instalação pelo tipo de projeto', () => {
    const files = ['src/Api/Api.csproj', 'web/package.json', 'node_modules/x/package.json', 'infra/main.tf', 'README.md']
    expect(suggestExtractors(files, new Set()).map((s) => `${s.id} ${s.because}`)).toEqual([
      'vvpost-extractor-dotnet src/Api/Api.csproj',
      'vvpost-extractor-node web/package.json',
      'vvpost-extractor-iac infra/main.tf'
    ])
    expect(suggestExtractors(files, new Set(['vvpost-extractor-dotnet', 'vvpost-extractor-node'])).map((s) => s.command)).toEqual(['vvpost plugin install vvpost-extractor-iac'])
  })
})
