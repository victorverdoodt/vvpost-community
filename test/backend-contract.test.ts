import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { loadContract, mergeContract } from '@vvpost/core/docs/facts/contract'
import { contractText, parseContractText } from '@vvpost/core/docs/facts/contract-format'
import { syncContract } from '@vvpost/core/docs/facts/contract-sync'
import type { BackendContract } from '@vvpost/schemas'
import { workspaceFacts, factsDrift, renderFactsMarkdown } from '@vvpost/core/docs/facts/docs'
import { workspaceCoverage } from '@vvpost/core/docs/facts/workspace-coverage'
import { factKey, type RepoFacts } from '@vvpost/core/docs/facts/read'
import { registerFactSource, type BackendFact } from '@vvpost/core/docs/backend-facts'
import { composeDocumentation } from '@vvpost/core/docs'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { loadFlows } from '@vvpost/core/flows/workspace'
import { buildLintDocument } from '@vvpost/core/lint/document'
import { main, type Io } from '../src/main/cli/index'

const base = mkdtempSync(join(tmpdir(), 'vvpost-contract-'))
afterAll(() => rmSync(base, { recursive: true, force: true }))

const repo = (facts: BackendFact[]): RepoFacts => ({ facts, byName: new Map(facts.map((f) => [factKey(f), f])), files: 1 })
/** O contrato como ele fica no disco: contrato.obk, no Open Backend. */
const obk = (c: BackendContract, ..._json: unknown[]) => contractText('contrato.obk', c)
const contract = (objects: unknown, extra: Record<string, unknown> = {}) => loadContract([{ file: 'vvpost/vvpost.backend.json', text: JSON.stringify({ objects, ...extra }, null, 2) }])

const VIACEP: BackendFact = { kind: 'integration', name: 'ViaCep', file: 'src/Cep.cs', line: 1, detail: 'HttpClient · viacep.com.br' }
const LIMPEZA: BackendFact = { kind: 'schedule', name: 'LimpezaAnexos', file: 'src/Limpeza.cs', line: 3, detail: 'PT1H → LimpezaAnexos' }

describe('fusão do contrato com o código', () => {
  it('sem contrato, o modelo é o do código', () => {
    const code = repo([VIACEP])
    const { facts, drift } = mergeContract(code, loadContract([]))
    expect(facts).toBe(code)
    expect(drift).toEqual([])
  })

  it('o contrato vence campo a campo, o código preenche o resto, e o declarado à mão entra junto', () => {
    const c = contract({
      integration: { ViaCep: { summary: 'Endereço pelo CEP', attributes: { base: ['https://viacep.com.br'] } } },
      schedule: { 'relatorio-noturno': { summary: 'Criada no console da AWS', attributes: { expression: 'cron(0 3 * * ? *)', timezone: 'America/Sao_Paulo', target: 'job:RelatorioDiario' } } }
    })
    const { facts, drift } = mergeContract(repo([VIACEP, LIMPEZA]), c)
    expect(drift).toEqual([])
    const cep = facts.byName.get('integration:ViaCep')!
    expect(cep).toMatchObject({ file: 'src/Cep.cs', summary: 'Endereço pelo CEP', origin: 'declared', detail: 'HttpClient · https://viacep.com.br', attributes: { technology: 'HttpClient', base: ['https://viacep.com.br'] } })
    const noturno = facts.byName.get('schedule:relatorio-noturno')!
    expect(noturno).toMatchObject({ file: 'vvpost/vvpost.backend.json', origin: 'declared', detail: 'cron(0 3 * * ? *) · America/Sao_Paulo → RelatorioDiario' })
    expect(noturno.line).toBeGreaterThan(1)
    expect(facts.byName.get('schedule:LimpezaAnexos')).toBe(LIMPEZA)
  })

  it('o objeto gravado do código: o que sumiu é backend-stale, o atributo que mudou é backend-drift; ignore tira do modelo', () => {
    const c = contract({
      integration: {
        ViaCep: { attributes: { technology: 'HttpClient', base: ['viacep.com.br/ws'] }, source: [{ file: 'src/Cep.cs', line: 1 }], origin: 'extracted' },
        Correios: { attributes: { technology: 'HttpClient' }, source: [{ file: 'src/Correios.cs', line: 4 }], origin: 'extracted' }
      },
      schedule: { LimpezaAnexos: { ignore: true } }
    })
    const { facts, drift } = mergeContract(repo([VIACEP, LIMPEZA]), c)
    expect(drift.map((d) => `${d.code} ${d.label}`).sort()).toEqual(['backend-drift integration:ViaCep', 'backend-stale integration:Correios'])
    expect(drift.find((d) => d.code === 'backend-drift')!.message).toContain('base no contrato é ["viacep.com.br/ws"], no código ["viacep.com.br"]')
    expect(facts.byName.get('integration:Correios')).toMatchObject({ stale: true })
    expect(facts.byName.has('schedule:LimpezaAnexos')).toBe(false)
  })

  it('sem extrator que leia o tipo, o objeto extraído não é dado como sumido (nem no lint, nem no sync)', () => {
    const objects = { integration: { Correios: { attributes: { technology: 'HttpClient' }, source: [{ file: 'src/Correios.cs', line: 4 }], origin: 'extracted' } } }
    const lido = mergeContract(repo([]), contract(objects), undefined, (kind, file) => kind === 'integration' && file.endsWith('.cs'))
    expect(lido.drift.map((d) => d.code)).toEqual(['backend-stale'])
    const semExtrator = mergeContract(repo([]), contract(objects), undefined, (kind, file) => kind === 'integration' && file.endsWith('.js'))
    expect(semExtrator.drift).toEqual([])
    expect(semExtrator.facts.byName.get('integration:Correios')).toMatchObject({ file: 'vvpost/vvpost.backend.json', origin: 'extracted' })
    const files = [{ file: 'contrato.obk', contract: { objects } as BackendContract }]
    expect(syncContract(files, [], {}).changes.map((c) => c.change)).toEqual(['stale'])
    expect(syncContract(files, [], { reads: (kind) => kind === 'table' }).changes).toEqual([])
  })

  it('strict avisa o que o código tem e o contrato não declara; arquivo inválido, repetido e attributes errados viram backend-invalid', () => {
    const strict = mergeContract(repo([VIACEP, LIMPEZA]), contract({ integration: { ViaCep: {} } }, { strict: true }))
    expect(strict.drift.map((d) => `${d.code} ${d.label}`)).toEqual(['backend-undeclared schedule:LimpezaAnexos'])
    const bad = loadContract([
      { file: 'a.backend.json', text: '{ "objects": ' },
      { file: 'b.backend.json', text: JSON.stringify({ objects: { schedule: { X: { attributes: { expression: 5 } } } } }) },
      { file: 'c.backend.json', text: JSON.stringify({ objects: { schedule: { X: {} } } }) },
      { file: 'd.backend.json', text: JSON.stringify({ objetos: {} }) }
    ])
    expect(bad.problems.map((p) => `${p.file} ${p.message}`)).toEqual([
      expect.stringMatching(/^a\.backend\.json JSON inválido/),
      'b.backend.json schedule:X: expression precisa ser texto',
      expect.stringMatching(/^c\.backend\.json schedule:X já está em b\.backend\.json:\d+$/),
      expect.stringMatching(/^d\.backend\.json \/: .*objetos/)
    ])
    expect(mergeContract(repo([]), bad).drift.every((d) => d.code === 'backend-invalid')).toBe(true)
  })
})

describe('integrações e agendamento pelo contrato', () => {
  it('{{> jobs}} e {{> integrations}} trazem o declarado à mão junto do código', async () => {
    const root = mkdtempSync(join(base, 'jobs-'))
    write(root, {
      'src/Relatorio.cs': 'public class RelatorioDiario : IJob\n{\n    public Task Execute(IJobExecutionContext c) => Task.CompletedTask;\n}\n',
      'src/Cep.cs': 'public class ViaCep(HttpClient http) : IConsultaCep\n{\n    Task X() => http.GetAsync("https://viacep.com.br/ws/1/json/");\n}\n',
      'vvpost/contrato.obk': obk({
        objects: {
          schedule: { 'relatorio-noturno': { summary: 'Criada no console da AWS', attributes: { expression: 'cron(0 3 * * ? *)', timezone: 'America/Sao_Paulo', target: 'job:RelatorioDiario' } } },
          integration: { Gotenberg: { summary: 'PDF dos relatórios', attributes: { technology: 'HttpClient', base: ['Pdf:Gotenberg'] } } }
        }
      })
    })
    mkdirSync(join(root, '.git'))
    const dir = join(root, 'vvpost')
    const ws = await loadWorkspace(dir)
    const doc = await composeDocumentation(ws, await loadFlows(dir), { projectName: 'Clínica', source: '# Projeto\n\n{{> integrations}}\n\n{{> jobs}}\n', config: { toc: false } })
    expect(doc.diagnostics.filter((d) => d.severity === 'error')).toEqual([])
    expect(doc.markdown).toMatch(/\| `RelatorioDiario` \|.*`cron\(0 3 \* \* \? \*\)` \(todo dia às 03:00\) \| America\/Sao_Paulo \| `relatorio-noturno`/)
    expect(doc.markdown).toContain('| `ViaCep` | HttpClient | `viacep.com.br` |')
    expect(doc.markdown).toContain('| `Gotenberg` | HttpClient | `Pdf:Gotenberg` |')
  })
})

// O outbox em tabela da Porto: o padrão que a mensageria embutida não conhece entra pelo contrato, sem mudar o núcleo.
const OUTBOX_KIND = {
  title: 'Outbox',
  description: 'Mensagem gravada numa tabela na mesma transação e publicada depois por um relay.',
  attributes: {
    type: 'object',
    required: ['table', 'channel'],
    additionalProperties: false,
    properties: { table: { type: 'string' }, channel: { type: 'string' }, relay: { type: 'string' }, producer: { type: 'string' } }
  }
}

function write(root: string, files: Record<string, string>) {
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, f)), { recursive: true })
    writeFileSync(join(root, f), text)
  }
}

describe('extensível: um tipo novo (o outbox em tabela) sem mexer no núcleo', () => {
  it('declarado no contrato: esquema próprio, ligações com tabela e fila, citação, {{> facts}}, lint e cobertura', async () => {
    const root = mkdtempSync(join(base, 'outbox-'))
    write(root, {
      'src/Pedidos/OutboxMessage.cs': 'public class OutboxMessage { }\n',
      'src/Infra/Db.cs': 'public class Db : DbContext\n{\n    void M(ModelBuilder b) => b.Entity<OutboxMessage>().ToTable("OutboxMessages");\n}\n',
      'src/Pedidos/Publicador.cs': 'public class Publicador\n{\n    Task X(IBus bus) => bus.Publish<PedidoCriado>(new());\n}\n',
      'vvpost/contrato.obk': obk(
        {
          kinds: { outbox: OUTBOX_KIND },
          objects: {
            outbox: {
              'pedidos-outbox': {
                summary: 'Pedido criado sai pelo outbox',
                attributes: { table: 'OutboxMessages', channel: 'pedidos', relay: 'RelayOutbox' },
                links: [
                  { rel: 'table', to: 'table:OutboxMessages' },
                  { rel: 'message', to: 'message:PedidoCriado' }
                ]
              },
              'estoque-outbox': { attributes: { table: 'OutboxEstoque', channel: 'estoque', relay: 3 }, links: [{ rel: 'table', to: 'table:OutboxEstoque' }] }
            }
          }
        },
        null,
        2
      ),
      'vvpost/docs/projeto.md': '# Projeto\n\nO pedido criado sai por `outbox:pedidos-outbox`.\n\n{{> facts outbox}}\n'
    })
    mkdirSync(join(root, '.git'))
    const dir = join(root, 'vvpost')
    const ws = await loadWorkspace(dir)
    const facts = await workspaceFacts(ws)
    expect(facts.kinds).toContain('outbox')
    expect(facts.byName.get('outbox:pedidos-outbox')).toMatchObject({ origin: 'declared', detail: 'table: OutboxMessages · channel: pedidos · relay: RelayOutbox' })

    // Citação conferida: o que existe passa, o que não existe é doc-fact-missing, como os tipos embutidos.
    expect(factsDrift('docs/x.md', 'Sai por `outbox:pedidos-outbox` e `outbox:faturas-outbox`.', facts).map((d) => `${d.code} ${d.label}`)).toEqual(['doc-fact-missing outbox:faturas-outbox'])
    expect(renderFactsMarkdown(facts, 'outbox')).toContain('| Outbox | Detalhe | Onde |')
    expect(renderFactsMarkdown(facts, 'outbox')).toContain('| `pedidos-outbox` | Pedido criado sai pelo outbox · table: OutboxMessages')

    // Lint: o attributes fora do esquema do tipo e a ligação com a tabela que não existe.
    const lint = ((await buildLintDocument(ws, await loadFlows(dir))).data as { drift: { code: string; label?: string; message: string; file: string }[] }).drift.filter((d) => d.code.startsWith('backend-'))
    expect(lint.map((d) => `${d.code} ${d.file}`).sort()).toEqual(['backend-invalid contrato.obk', 'backend-link-missing contrato.obk'])
    expect(lint.find((d) => d.code === 'backend-invalid')!.message).toContain('outbox:estoque-outbox: attributes/relay')
    expect(lint.find((d) => d.code === 'backend-link-missing')!.message).toContain('table:OutboxEstoque')

    // Montagem e cobertura: o tipo novo é citado e contado como os outros.
    const doc = await composeDocumentation(ws, await loadFlows(dir), { projectName: 'Porto', source: '# Projeto\n\nO pedido sai por `outbox:pedidos-outbox`.\n\n{{> facts outbox}}\n', config: { toc: false } })
    expect(doc.markdown).toContain('`pedidos-outbox`')
    const cov = await workspaceCoverage(ws)
    expect(cov.kinds.find((k) => k.kind === 'outbox')).toMatchObject({ total: 2, cited: 2 })
  })

  it('trazido por um plugin: a fonte de fatos com o tipo e o esquema, citável e conferida sem contrato', async () => {
    const off = registerFactSource({
      id: 'plugin-outbox',
      kinds: ['outbox'],
      kindSchemas: { outbox: OUTBOX_KIND },
      matches: (f) => f.endsWith('.cs'),
      facts: (file, text) =>
        [...text.matchAll(/\[Outbox\("([\w-]+)",\s*Tabela\s*=\s*"(\w+)"\)\]/g)].map((m) => ({
          kind: 'outbox',
          name: m[1]!,
          file,
          line: text.slice(0, m.index).split('\n').length,
          attributes: { table: m[2]!, channel: m[1]! },
          links: [{ rel: 'table', to: `table:${m[2]}` }]
        }))
    })
    try {
      const root = mkdtempSync(join(base, 'plugin-'))
      write(root, {
        'src/Pedidos.cs': '[Outbox("pedidos", Tabela = "OutboxMessages")]\npublic class PedidoCriado { }\n',
        'src/Db.cs': 'public class Db : DbContext\n{\n    void M(ModelBuilder b) => b.Entity<OutboxMessage>().ToTable("OutboxMessages");\n}\n',
        'vvpost/docs/projeto.md': '# Projeto\n\nVer `outbox:pedidos`.\n'
      })
      mkdirSync(join(root, '.git'))
      const ws = await loadWorkspace(join(root, 'vvpost'))
      const facts = await workspaceFacts(ws)
      expect(facts.titles?.['outbox']).toBe('Outbox')
      expect(factsDrift('docs/projeto.md', 'Ver `outbox:pedidos`.', facts)).toEqual([])
      expect(renderFactsMarkdown(facts, 'outbox')).toContain('| Outbox | Detalhe | Onde |')
      const cov = await workspaceCoverage(ws)
      expect(cov.kinds.find((k) => k.kind === 'outbox')).toMatchObject({ total: 1, cited: 1 })
    } finally {
      off()
    }
  })
})

describe('vvpost backend init | sync', () => {
  const run = async (argv: string[], cwd: string) => {
    let out = ''
    let err = ''
    const io = { cwd, env: { VVPOST_LOCALE: 'pt-BR' }, stdout: (s: string) => (out += s), stderr: (s: string) => (err += s), isTTY: false } as unknown as Io
    const code = await main(argv, io)
    return { code, out, err }
  }

  it('init grava o que o código tem; sync preserva o escrito, atualiza, renomeia e acrescenta; --check é o gate', async () => {
    const root = mkdtempSync(join(base, 'cli-'))
    write(root, {
      'src/Cep.cs': 'public class ViaCep(HttpClient http) : IConsultaCep\n{\n    Task X() => http.GetAsync("https://viacep.com.br/ws/1/json/");\n}\n',
      'src/Limpeza.cs': 'public class LimpezaAnexos : BackgroundService\n{\n  async Task X() { using var t = new PeriodicTimer(TimeSpan.FromHours(1)); }\n}\n',
      'vvpost/docs/projeto.md': '# Projeto\n'
    })
    mkdirSync(join(root, '.git'))
    const ws = join(root, 'vvpost')
    const read = () => parseContractText('contrato.obk', readFileSync(join(ws, 'contrato.obk'), 'utf8')) as any

    expect((await run(['backend', 'sync', '--workspace', ws], root)).code).toBe(2)
    const init = await run(['backend', 'init', '--workspace', ws, '--kind', 'integration,schedule'], root)
    expect(init.code).toBe(0)
    expect(read()).toMatchObject({
      objects: {
        integration: { ViaCep: { attributes: { technology: 'HttpClient', base: ['viacep.com.br'] }, source: [{ file: 'src/Cep.cs', line: 1 }], origin: 'extracted' } },
        schedule: { LimpezaAnexos: { attributes: { expression: 'PT1H', target: 'LimpezaAnexos' }, origin: 'extracted' } }
      }
    })
    expect((await run(['backend', 'init', '--workspace', ws], root)).code).toBe(2)
    expect((await run(['backend', 'sync', '--workspace', ws, '--check'], root)).code).toBe(0)

    // A pessoa escreve o resumo; o código troca o host, renomeia a classe e ganha um cliente novo.
    const edited = read()
    edited.objects.integration.ViaCep.summary = 'Endereço pelo CEP'
    writeFileSync(join(ws, 'contrato.obk'), obk(edited))
    write(root, {
      'src/Cep.cs': 'public class ConsultaViaCep(HttpClient http) : IConsultaCep\n{\n    Task X() => http.GetAsync("https://cep.exemplo.com.br/ws/1/json/");\n}\n',
      'src/Limpeza.cs': 'public class LimpezaAnexos : BackgroundService\n{\n  async Task X() { using var t = new PeriodicTimer(TimeSpan.FromMinutes(30)); }\n}\n',
      'src/Pdf.cs': 'public class Gotenberg(HttpClient http, IConfiguration cfg)\n{\n    string Url => cfg["Pdf:Gotenberg"];\n}\n'
    })
    const check = await run(['backend', 'sync', '--workspace', ws, '--check'], root)
    expect(check.code).toBe(1)
    expect(check.out).toContain('renomeado')
    expect((await run(['backend', 'sync', '--workspace', ws], root)).code).toBe(0)
    const after = read()
    expect(after.objects.integration.ViaCep).toBeUndefined()
    expect(after.objects.integration.ConsultaViaCep).toMatchObject({ summary: 'Endereço pelo CEP', attributes: { base: ['cep.exemplo.com.br'] }, origin: 'extracted' })
    expect(after.objects.integration.Gotenberg).toMatchObject({ attributes: { base: ['Pdf:Gotenberg'] }, origin: 'extracted' })
    expect(after.objects.schedule.LimpezaAnexos.attributes.expression).toBe('PT30M')
    expect((await run(['backend', 'sync', '--workspace', ws, '--check'], root)).code).toBe(0)

    // O que sumiu do código sem substituto fica no contrato e é apontado.
    write(root, { 'src/Pdf.cs': 'public class Nada { }\n' })
    const stale = await run(['backend', 'sync', '--workspace', ws, '--check', '--json', '-'], root)
    expect(stale.code).toBe(1)
    expect(JSON.parse(stale.out).changes).toEqual([{ change: 'stale', kind: 'integration', name: 'Gotenberg', file: 'contrato.obk' }])
  })
  it('init --kind route grava as rotas, e o sync de um contrato com rotas não as dá por sumidas', async () => {
    const root = mkdtempSync(join(base, 'rotas-'))
    write(root, {
      'src/app.js': "const express = require('express')\nconst app = express()\napp.get('/saude', (req, res) => res.send('ok'))\n",
      'vvpost/docs/projeto.md': '# Projeto\n'
    })
    mkdirSync(join(root, '.git'))
    const ws = join(root, 'vvpost')
    const init = await run(['backend', 'init', '--workspace', ws, '--kind', 'route'], root)
    expect(init.code).toBe(0)
    const contract = parseContractText('contrato.obk', readFileSync(join(ws, 'contrato.obk'), 'utf8')) as any
    expect(Object.keys(contract.objects.route)).toEqual(['GET /saude'])
    const check = await run(['backend', 'sync', '--workspace', ws, '--check', '--json', '-'], root)
    expect(JSON.parse(check.out).changes).toEqual([])
    expect(check.code).toBe(0)
  })

  it('migrate importa o vvpost.backend.json de antes para o contrato.obk sem perda; export devolve o JSON', async () => {
    const root = mkdtempSync(join(base, 'migrate-'))
    const antigo: BackendContract = {
      $schema: 'https://vvpost.dev/schemas/v1/backend.json',
      strict: true,
      kinds: { outbox: { title: 'Outbox', attributes: { type: 'object' } } },
      objects: {
        integration: {
          ViaCep: { summary: 'Endereço pelo CEP', attributes: { technology: 'HttpClient', base: ['viacep.com.br'] }, source: [{ file: 'src/Cep.cs', line: 1 }], origin: 'extracted', tags: ['cep', 'externo'] },
          ClienteSms: { description: 'Envia o código\nem duas linhas', status: 'deprecated', owner: 'time-pagamentos', links: [{ rel: 'usa', to: 'config:Sms:Token' }], origin: 'declared' }
        },
        outbox: { 'pedidos-outbox': { attributes: { table: 'OutboxMessages', relay: 3 }, ignore: true } }
      }
    }
    write(root, { 'vvpost/vvpost.backend.json': JSON.stringify(antigo, null, 2), 'vvpost/docs/projeto.md': '# Projeto\n' })
    mkdirSync(join(root, '.git'))
    const ws = join(root, 'vvpost')

    // Antes de migrar: o JSON não é lido, e o lint e o sync mandam importar.
    const lint = ((await buildLintDocument(await loadWorkspace(ws), await loadFlows(ws))).data as { drift: { code: string; file: string; hint?: string }[] }).drift.filter((d) => d.code.startsWith('backend-'))
    expect(lint).toEqual([expect.objectContaining({ code: 'backend-invalid', file: 'vvpost.backend.json', hint: expect.stringContaining('vvpost backend migrate') })])
    const sync = await run(['backend', 'sync', '--workspace', ws], root)
    expect(sync.code).toBe(2)
    expect(sync.err).toContain('vvpost backend migrate')
    expect((await run(['backend', 'init', '--workspace', ws], root)).code).toBe(2)

    const migrate = await run(['backend', 'migrate', '--workspace', ws], root)
    expect(migrate.code, migrate.err).toBe(0)
    expect(migrate.out).toContain('vvpost.backend.json → contrato.obk')
    expect(existsSync(join(ws, 'vvpost.backend.json'))).toBe(false)
    const texto = readFileSync(join(ws, 'contrato.obk'), 'utf8')
    expect(texto.split('\n')[0]).toBe('openbackend 0 contrato strict=true')
    expect(texto).toContain('integration ClienteSms')
    const { $schema: _s, ...semSchema } = antigo
    expect(parseContractText('contrato.obk', texto)).toEqual(semSchema)

    // Migrado: o lint fica limpo e o export devolve o mesmo JSON (com o $schema, para outra ferramenta).
    const depois = ((await buildLintDocument(await loadWorkspace(ws), await loadFlows(ws))).data as { drift: { code: string }[] }).drift.filter((d) => d.code === 'backend-invalid')
    expect(depois).toEqual([])
    const exp = await run(['backend', 'export', '--workspace', ws], root)
    expect(exp.code).toBe(0)
    expect(JSON.parse(exp.out)).toEqual(antigo)
    expect((await run(['backend', 'migrate', '--workspace', ws], root)).out).toContain('nada a migrar')
  })
})
