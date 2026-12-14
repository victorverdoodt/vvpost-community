import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { parse } from 'yaml'
import { afterEach, describe, expect, it } from 'vitest'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { composeDocumentation } from '@vvpost/core/docs'
import { factsInText } from '@vvpost/core/docs/backend-facts'
import { accessModel, renderAccessMarkdown, compileMarkers } from '@vvpost/core/docs/facts/access'
import { routeAccessInText } from '@vvpost/extractors/access'
import { messagingModel } from '@vvpost/core/docs/facts/channels'
import { messageSchemaInText } from '@vvpost/extractors/message-schemas'
import { workspaceFacts } from '@vvpost/core/docs/facts/docs'
import { workspaceCoverage } from '@vvpost/core/docs/facts/workspace-coverage'
import { loadFlows } from '@vvpost/core/flows/workspace'
import { lintWorkspace } from '../src/main/lint'
import { main, type Io } from '../src/main/cli/index'
import { prepareSources } from '../src/main/importers'
import { convertAsyncApi, isAsyncApi } from '../src/main/importers/asyncapi'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-mensageria-'))
  dirs.push(dir)
  for (const [path, text] of Object.entries({ '.git/HEAD': 'ref: refs/heads/main\n', ...files })) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  return dir
}

function io(cwd: string): Io & { out: string[]; err: string[] } {
  const out: string[] = []
  const err: string[] = []
  return { cwd, env: {}, stdout: (s: string) => void out.push(s), stderr: (s: string) => void err.push(s), out, err } as unknown as Io & { out: string[]; err: string[] }
}

const facts = (file: string, text: string, kind?: string) => factsInText(file, text).filter((f) => !kind || f.kind === kind)

/** A fila do Une Vie: o consumidor com a constante do nome e quem enfileira por ela. */
const FILA = `public record Email(string Para, string Assunto, string? Html = null);
public class TrabalhoEmail(IEnviador e) : ITrabalho {
  public const string Nome = "email";
  public string Tipo => Nome;
}`
const CONTAS = `static class Contas {
  static void Convidar(Db db) {
    db.Enfileirar(TrabalhoEmail.Nome, Marca.Atual(cfg).Em(new Email(user.Email!, "Convite")));
  }
}`

describe('mensageria: o lado de quem publica', () => {
  it('produtor pela constante do consumidor, MassTransit, Kafka, SQS, EventBridge, eventos de domínio e webhooks', () => {
    expect(facts('src/Contas.cs', CONTAS).map((f) => [f.kind, f.name, f.detail])).toEqual([
      ['publish', 'TrabalhoEmail', 'fila, mensagem Email'],
      ['message', 'Email', 'publicada em TrabalhoEmail']
    ])
    const masstransit = `class Pedidos(IPublishEndpoint _publishEndpoint) {
  async Task Criar() { await _publishEndpoint.Publish(new PedidoCriado(1, 10m)); }
}
class Baixa : IConsumer<PedidoCriado> { public Task Consume(ConsumeContext<PedidoCriado> c) => Task.CompletedTask; }`
    const mt = facts('src/Pedidos.cs', masstransit)
    expect(mt).toContainEqual(expect.objectContaining({ kind: 'publish', name: 'PedidoCriado', detail: 'barramento, mensagem PedidoCriado' }))
    expect(mt).toContainEqual(expect.objectContaining({ kind: 'queue', name: 'PedidoCriado', detail: 'consumida por Baixa' }))
    expect(mt).toContainEqual(expect.objectContaining({ kind: 'message', name: 'PedidoCriado' }))

    const node = `await producer.send({ topic: 'pedidos', messages: [{ value: JSON.stringify(p) }] })
await sqs.send(new SendMessageCommand({ QueueUrl: process.env.FILA_RELATORIOS_URL, MessageBody: '{}' }))
await eb.send(new PutEventsCommand({ Entries: [{ Source: 'loja', DetailType: 'pedido.pago', Detail: '{}' }] }))
await webhooks.dispatch('pedido.criado', pedido)
// await producer.send({ topic: 'comentado' })`
    expect(facts('src/app.ts', node, 'publish').map((f) => [f.name, f.detail])).toEqual([
      ['pedidos', 'Kafka'],
      ['FILA_RELATORIOS_URL', 'SQS'],
      ['pedido.pago', 'EventBridge']
    ])
    expect(facts('src/app.ts', node, 'webhook').map((f) => f.name)).toEqual(['pedido.criado'])

    const dominio = `class Pedido { void Pagar() { AddDomainEvent(new PedidoPago(Id)); } }
class Notificar : INotificationHandler<PedidoPago> { }`
    expect(facts('src/Pedido.cs', dominio, 'message').map((f) => [f.name, f.detail])).toEqual([['PedidoPago', 'evento de domínio']])
  })

  it('outbox em tabela: a gravação publica no outbox com o tipo do evento, e o worker que lê e despacha o consome', () => {
    const ef = `public class Pedidos(Db db) {
  public async Task Criar(Pedido p) {
    db.Pedidos.Add(p);
    db.OutboxMessages.Add(new OutboxMessage { Id = Guid.NewGuid(), Type = nameof(PedidoCriado), Payload = JsonSerializer.Serialize(new PedidoCriado(p.Id)) });
    await db.SaveChangesAsync();
  }
  public void Pagar(Pedido p) => db.OutboxMessages.Add(OutboxMessage.De(new PedidoPago(p.Id, p.Total)));
}`
    expect(facts('src/Pedidos.cs', ef).filter((f) => f.kind !== 'table').map((f) => [f.kind, f.name, f.detail])).toEqual([
      ['publish', 'OutboxMessages', 'outbox, mensagem PedidoCriado'],
      ['message', 'PedidoCriado', 'publicada em OutboxMessages'],
      ['message', 'PedidoPago', 'publicada em OutboxMessages']
    ])
    const worker = `public class DespachanteOutbox(IServiceScopeFactory f, IPublishEndpoint bus) : BackgroundService {
  protected override async Task ExecuteAsync(CancellationToken ct) {
    var pendentes = await db.Set<OutboxMessage>().Where(m => m.EnviadoEm == null).Take(50).ToListAsync(ct);
    foreach (var m in pendentes) await bus.Publish(Desserializar(m), ct);
  }
}`
    expect(facts('src/Infra/DespachanteOutbox.cs', worker, 'queue').map((f) => [f.name, f.id, f.detail])).toEqual([['OutboxMessage', 'DespachanteOutbox', 'consumida por DespachanteOutbox, despacha o outbox']])

    const java = `class PedidoService {
  void criar(Pedido p) { outboxRepository.save(new OutboxEvent("Pedido", p.getId(), "PedidoCriado", json(p))); }
}
class OutboxRelay {
  @Scheduled(fixedDelay = 500)
  void enviar() { for (var e : outboxRepository.findTop100ByEnviadoFalse()) kafkaTemplate.send("pedidos", e.getPayload()); }
}`
    expect(facts('src/Pedido.java', java).filter((f) => /outbox/i.test(f.name) || f.kind === 'message').map((f) => [f.kind, f.name, f.detail])).toEqual([
      ['queue', 'outboxRepository', 'consumida por OutboxRelay, despacha o outbox'],
      ['publish', 'outboxRepository', 'outbox, mensagem PedidoCriado'],
      ['message', 'PedidoCriado', 'publicada em outboxRepository']
    ])
    expect(facts('src/pedidos.ts', `await prisma.$transaction(async (tx) => {
  await tx.pedido.create({ data: p })
  await tx.outboxEvent.create({ data: { type: 'pedido.criado', payload: p } })
})`, 'publish').map((f) => [f.name, f.detail])).toEqual([['outboxEvent', 'outbox, mensagem pedido.criado']])
    expect(facts('app/pedidos.py', `def criar(p):
    OutboxMessage.objects.create(event_type="pedido.criado", payload=p)
`, 'publish').map((f) => [f.name, f.detail])).toEqual([['OutboxMessage', 'outbox, mensagem pedido.criado']])
    expect(facts('src/Repo.cs', `await conn.ExecuteAsync("INSERT INTO outbox_messages (id, type, payload) VALUES (@id, 'pedido.criado', @p)", x);`, 'publish').map((f) => [f.name, f.detail])).toEqual([['outbox_messages', 'outbox, mensagem pedido.criado']])
    // O argumento é a variável: o tipo vem da declaração dela; e o INSERT em pedaços concatenados (modular-monolith-with-ddd).
    const variavel = `void Pagar(Pedido p) {\n  var evento = new PedidoPago(p.Id);\n  _outbox.Add(evento);\n}\nvoid Cancelar(Pedido p) {\n  var msg = new OutboxMessage { Type = nameof(PedidoCancelado), Data = p.Id };\n  outboxStore.Save(msg);\n}`
    expect(facts('src/Fluxo.cs', variavel, 'message').map((f) => [f.name, f.detail])).toEqual([
      ['PedidoPago', 'publicada em outbox'],
      ['PedidoCancelado', 'publicada em outboxStore']
    ])
    const concatenado = `const string sql = "INSERT INTO [payments].[OutboxMessages] " +\n  "([Id], [Type], [Data]) VALUES " +\n  "(@Id, 'pagamento.recebido', @Data)";`
    expect(facts('src/SqlOutbox.cs', concatenado, 'publish').map((f) => [f.name, f.detail])).toEqual([['OutboxMessages', 'outbox, mensagem pagamento.recebido']])
    // Configurar o outbox (MassTransit, um serviço próprio) não grava nada.
    expect(facts('src/Program.cs', `services.AddMassTransit(x => x.AddEntityFrameworkOutbox<Db>(o => o.UsePostgres()));\n_outboxPublisher.Publish(evento);`, 'publish')).toEqual([])

    const cap = `public class Pedidos(ICapPublisher capBus) {
  public Task Criar() => capBus.PublishAsync("pedido.criado", new PedidoCriado(1));
}
public class Baixa : ICapSubscribe { [CapSubscribe("pedido.criado")] public void Tratar(PedidoCriado p) { } }`
    expect(facts('src/Cap.cs', cap).filter((f) => f.kind !== 'table').map((f) => [f.kind, f.name, f.detail])).toEqual(
      expect.arrayContaining([
        ['publish', 'pedido.criado', 'CAP, mensagem PedidoCriado'],
        ['queue', 'pedido.criado', undefined]
      ])
    )
  })

  it('o outbox vira um canal no {{> eventos}} e no AsyncAPI, sem acusar o outbox sem consumidor', async () => {
    const dir = repo({
      'src/Pedidos.cs': `public class Pedidos(Db db) {\n  public void Criar(Pedido p) {\n    db.OutboxMessages.Add(new OutboxMessage { Type = nameof(PedidoCriado) });\n  }\n}`,
      'src/DespachanteOutbox.cs': `public class DespachanteOutbox(IPublishEndpoint bus) : BackgroundService {\n  async Task Rodar() {\n    var m = await db.Set<OutboxMessage>().Where(x => x.EnviadoEm == null).ToListAsync();\n    await bus.Publish(m);\n  }\n}`,
      'src/Fila.cs': FILA,
      'vvpost/docs/projeto.md': '# Projeto\n\n{{> eventos}}\n'
    })
    const ws = await loadWorkspace(join(dir, 'vvpost'))
    const model = messagingModel((await workspaceFacts(ws)).facts)
    expect(model.channels.find((c) => c.name === 'OutboxMessage')).toMatchObject({
      messages: ['PedidoCriado'],
      producers: [{ by: 'outbox', file: 'src/Pedidos.cs', line: 3 }],
      consumers: [{ by: 'DespachanteOutbox', file: 'src/DespachanteOutbox.cs', line: 3 }]
    })
    expect(model.channels.some((c) => c.name === 'OutboxMessages')).toBe(false)
    const composed = await composeDocumentation(ws, await loadFlows(ws.dir), { projectName: 'P', source: '# P\n\n{{> eventos}}\n' })
    expect(composed.markdown).toContain('| `OutboxMessage` | `PedidoCriado` | outbox, `src/Pedidos.cs:3` | `DespachanteOutbox` `src/DespachanteOutbox.cs:3` | — |')
    const lint = await lintWorkspace(join(dir, 'vvpost'))
    expect(lint.findings.filter((f) => /^code-(queue|publish)/.test(f.code) && /outbox/i.test(f.message))).toEqual([])
  })

  it('a declaração da mensagem dá os campos (record posicional, propriedades, interface)', () => {
    expect(messageSchemaInText('a.cs', FILA, 'Email')?.fields).toEqual([
      { name: 'Para', type: 'string' },
      { name: 'Assunto', type: 'string' },
      { name: 'Html', type: 'string', optional: true }
    ])
    expect(messageSchemaInText('a.cs', 'public class Push { public Guid UsuarioId { get; set; } public string? Titulo { get; init; } }', 'Push')?.fields).toEqual([
      { name: 'UsuarioId', type: 'Guid' },
      { name: 'Titulo', type: 'string', optional: true }
    ])
    expect(messageSchemaInText('a.ts', 'export interface PedidoCriado {\n  id: number\n  itens?: Item[]\n  total(): number\n}', 'PedidoCriado')?.fields).toEqual([
      { name: 'id', type: 'number' },
      { name: 'itens', type: 'Item[]', optional: true }
    ])
  })

  it('liga o produtor, o consumidor e a fila da IaC; acusa a fila sem par', async () => {
    const dir = repo({
      'src/Infra/Fila.cs': FILA,
      'src/Contas.cs': CONTAS,
      'src/worker.ts': `channel.assertQueue('relatorios')\nchannel.consume('relatorios', gerar)\nchannel.sendToQueue('auditoria', Buffer.from('x'))`,
      'infra/main.tf': `resource "aws_sqs_queue" "email" {\n  name = "email-queue"\n}\nresource "aws_sqs_queue" "orfa" {\n  name = "orfa"\n}\n`,
      'vvpost/docs/projeto.md': '# Projeto\n\n{{> eventos}}\n'
    })
    const ws = await loadWorkspace(join(dir, 'vvpost'))
    const model = messagingModel((await workspaceFacts(ws)).facts)
    const email = model.channels.find((c) => c.name === 'email')!
    expect(email).toMatchObject({ messages: ['Email'], consumers: [{ by: 'TrabalhoEmail' }], producers: [{ by: 'fila', file: 'src/Contas.cs' }], infra: [{ by: 'aws_sqs_queue.email' }] })

    const composed = await composeDocumentation(ws, await loadFlows(ws.dir), { projectName: 'P', source: '# P\n\n{{> eventos}}\n' })
    expect(composed.diagnostics.filter((d) => d.severity === 'error')).toEqual([])
    expect(composed.markdown).toContain('| `email` | `Email` | fila, `src/Contas.cs:3` | `TrabalhoEmail` `src/Infra/Fila.cs:2` | `aws_sqs_queue.email` |')
    expect(composed.markdown).toContain('| `Email` | `Para` string, `Assunto` string, `Html` string? | `src/Infra/Fila.cs:1` |')

    const lint = await lintWorkspace(join(dir, 'vvpost'))
    const codes = lint.findings.filter((f) => /^code-(queue|publish)/.test(f.code)).map((f) => `${f.code} ${f.message}`)
    expect(codes).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^code-queue-unpaired a fila relatorios tem consumidor/),
        expect.stringMatching(/^code-queue-unpaired a IaC cria a fila orfa/),
        expect.stringMatching(/^code-publish-unconsumed o código publica em auditoria/)
      ])
    )
    expect(codes.some((c) => c.includes(' email'))).toBe(false)

    const coverage = await workspaceCoverage(ws, { kinds: ['queue', 'publish', 'message'] })
    expect(coverage.total.cited).toBe(coverage.total.total)
  })

  it('vvpost docs asyncapi gera o AsyncAPI 3.0 e o import leva os canais do Kafka para o catálogo', async () => {
    const dir = repo({
      'src/Infra/Fila.cs': FILA,
      'src/Contas.cs': CONTAS,
      'vvpost/vvpost.docs.json': '{}'
    })
    const cli = io(dir)
    expect(await main(['docs', 'asyncapi', '--workspace', 'vvpost', '--title', 'Une Vie'], cli)).toBe(0)
    const doc = parse(cli.out.join('')) as Record<string, any>
    expect(doc['asyncapi']).toBe('3.0.0')
    expect(doc['channels']['email']).toEqual({ address: 'email', messages: { Email: { $ref: '#/components/messages/Email' } } })
    expect(doc['operations']['publicar-email']).toMatchObject({ action: 'send', 'x-vvpost-source': ['src/Contas.cs:3'] })
    expect(doc['operations']['consumir-email']).toMatchObject({ action: 'receive', summary: 'Consumida por TrabalhoEmail' })
    expect(doc['components']['schemas']['Email']).toMatchObject({ type: 'object', required: ['Para', 'Assunto'], properties: { Para: { type: 'string' } } })
    expect(isAsyncApi(doc)).toBe(true)

    // Com um servidor Kafka, os canais viram endpoints do adapter do plugin.
    doc['servers'] = { prod: { host: 'broker:9092', protocol: 'kafka' } }
    const imported = prepareSources([{ file: 'asyncapi.yaml', data: doc }])
    expect(imported.invalid).toEqual([])
    const [connector] = imported.result.connectors
    expect(connector).toMatchObject({ id: 'une-vie', config: { baseUrl: 'kafka://broker:9092' } })
    expect(connector!.endpoints!.map((e) => [e.id, e.method, e.path, e.plugin])).toEqual([
      ['produzir-email', 'POST', '/email', { adapter: 'kafka', config: { operation: 'produce', topic: 'email', value: { Para: 'texto', Assunto: 'texto', Html: 'texto' } } }],
      ['consumir-email', 'GET', '/email', { adapter: 'kafka', config: { operation: 'consume', topic: 'email' } }]
    ])
    expect(imported.result.sources).toEqual([{ file: 'asyncapi.yaml', kind: 'asyncapi', name: 'Une Vie (AsyncAPI 3.0.0)' }])
  })

  it('AsyncAPI 2.x: subscribe é o que a aplicação envia; canal fora do Kafka fica de fora com aviso', () => {
    const spec = {
      asyncapi: '2.6.0',
      info: { title: 'Loja', version: '2.0.0' },
      servers: { kafka: { url: 'kafka://k1:9092', protocol: 'kafka' }, mq: { url: 'amqp://r', protocol: 'amqp' } },
      channels: {
        pedidos: { servers: ['kafka'], subscribe: { summary: 'Pedido criado', message: { payload: { type: 'object', properties: { id: { type: 'integer', example: 7 } } } } } },
        pagamentos: { servers: ['kafka'], publish: { message: { $ref: '#/components/messages/Pago' } } },
        emails: { servers: ['mq'], subscribe: { message: { payload: { type: 'string' } } } }
      },
      components: { messages: { Pago: { payload: { type: 'object', properties: { valor: { type: 'number' } } } } } }
    }
    const out = convertAsyncApi('loja.yaml', spec)
    expect(out.errors).toEqual([])
    expect(out.connectors[0]!.endpoints!.map((e) => [e.name, e.description, e.plugin?.config])).toEqual([
      ['Produzir pedidos', 'Pedido criado', { operation: 'produce', topic: 'pedidos', value: { id: 7 } }],
      ['Consumir pagamentos', undefined, { operation: 'consume', topic: 'pagamentos' }]
    ])
    expect(out.connectors[0]!.config).toEqual({ baseUrl: 'kafka://k1:9092' })
    expect(out.warnings.map((w) => w.message)).toEqual([expect.stringContaining('emails (amqp)')])
  })
})

/** Uma API ASP.NET com grupos, papéis, políticas e o marcador do projeto. */
const PROGRAM = `builder.Services.AddAuthentication().AddJwtBearer(o => { o.Authority = builder.Configuration["Auth:Emissor"]; });
builder.Services.AddIdentityCore<Usuario>().AddBearerToken(IdentityConstants.BearerScheme, o => o.BearerTokenExpiration = TimeSpan.FromMinutes(15));
builder.Services.AddAuthorization(o => o.AddPolicy("Gestao", p => p.RequireRole("Administrador")));
var g = app.MapGroup("/contas");
var anonimo = g.MapGroup("").AllowAnonymous();
anonimo.MapPost("/login", Entrar);
var logado = g.MapGroup("").RequireAuthorization();
logado.MapGet("/eu", QuemSou);
app.MapGet("/painel", Painel).RequireAuthorization("Gestao");
app.MapGet("/pacientes/{id}/tarefas", Tarefas).RequireAuthorization().ExigePaciente(Secao.Tarefas);
app.MapGet("/aberta", Aberta);
app.MapGet("/health", Health);
`

describe('acesso por rota', () => {
  it('esquema de autenticação e papéis como fatos', () => {
    const f = facts('src/Program.cs', PROGRAM)
    expect(f.filter((x) => x.kind === 'auth').map((x) => [x.name, x.detail])).toEqual([
      ['Identity', 'ASP.NET Identity, validade 15 min'],
      ['BearerToken', 'token de portador do Identity, validade 15 min'],
      ['JwtBearer', 'JWT, emissor config:Auth:Emissor']
    ])
    expect(f.filter((x) => x.kind === 'role').map((x) => [x.name, x.detail])).toEqual([['Administrador', 'papel, pela política Gestao']])
  })

  it('o que cada rota exige: grupos do Minimal API, atributos do MVC, Spring, Express e FastAPI', () => {
    const markers = compileMarkers([{ regex: '\\.ExigePaciente\\(Secao\\.(\\w+)\\)', requires: 'secao:$1' }])
    const minimal = routeAccessInText('src/Program.cs', PROGRAM, markers).map((r) => [`${r.method} ${r.full}`, r.requires.map((q) => `${q.kind}:${q.names.join('|')}`).join(' '), !!r.anonymous, !!r.authenticated])
    expect(minimal).toEqual([
      ['POST /contas/login', '', true, false],
      ['GET /contas/eu', '', false, true],
      ['GET /painel', 'policy:Gestao', false, false],
      ['GET /pacientes/{}/tarefas', 'secao:Tarefas', false, true],
      ['GET /aberta', '', false, false],
      ['GET /health', '', false, false]
    ])
    const mvc = `[Authorize(Roles = "Medico,Enfermagem")]
public class PacientesController : ControllerBase {
  [HttpGet("pacientes")]
  public IActionResult Listar() => Ok();
  [AllowAnonymous]
  [HttpGet("pacientes/publico")]
  public IActionResult Publico() => Ok();
}`
    expect(routeAccessInText('src/PacientesController.cs', mvc).map((r) => [r.path, r.requires, !!r.anonymous])).toEqual([
      ['/pacientes', [{ kind: 'role', names: ['Medico', 'Enfermagem'] }], false],
      ['/pacientes/publico', [], true]
    ])
    const spring = `@RestController
public class Admin {
  @PreAuthorize("hasRole('ADMIN') and hasAuthority('relatorio.ver')")
  @GetMapping("/relatorios")
  public List<R> listar() { return null; }
}`
    expect(routeAccessInText('src/Admin.java', spring)[0]!.requires).toEqual([
      { kind: 'role', names: ['ADMIN'] },
      { kind: 'permission', names: ['relatorio.ver'] }
    ])
    const express = `router.use(requireAuth)
router.get('/pedidos', listar)
router.delete('/pedidos/:id', requireRole('admin'), apagar)`
    expect(routeAccessInText('src/rotas.js', express).map((r) => [r.path, r.requires, !!r.authenticated])).toEqual([
      ['/pedidos', [], true],
      ['/pedidos/{}', [{ kind: 'role', names: ['admin'] }], true]
    ])
    const fastapi = `@app.get("/me")\nasync def me(user = Depends(get_current_user)):\n    return user\n`
    expect(routeAccessInText('app/main.py', fastapi)[0]!.authenticated).toBe(true)
  })

  it('{{> acesso}} monta a matriz papel × rota, cita os esquemas e os papéis, e o lint acusa a rota aberta', async () => {
    const connector = {
      id: 'api',
      name: 'API',
      version: '1.0.0',
      config: { baseUrl: 'http://localhost:8080' },
      endpoints: [
        { id: 'health', name: 'Saúde', method: 'GET', path: '/health', requiresAuth: false },
        { id: 'login', name: 'Login', method: 'POST', path: '/contas/login', requiresAuth: true },
        { id: 'painel', name: 'Painel', method: 'GET', path: '/painel', requiresAuth: false }
      ]
    }
    const config = {
      facts: {
        access: [{ regex: '\\.ExigePaciente\\(Secao\\.(\\w+)\\)', requires: 'secao:$1' }],
        roles: { Medico: ['secao:*'], Paciente: ['secao:Tarefas'] }
      }
    }
    const dir = repo({
      'src/Program.cs': PROGRAM,
      'vvpost/vvpost.docs.json': JSON.stringify(config),
      'vvpost/connectors/api.connector.vvpost.json': JSON.stringify(connector),
      'vvpost/docs/projeto.md': '# API\n\n{{> acesso}}\n'
    })
    const ws = await loadWorkspace(join(dir, 'vvpost'))
    const composed = await composeDocumentation(ws, await loadFlows(ws.dir), { projectName: 'API', source: '# API\n\n{{> acesso}}\n' })
    expect(composed.diagnostics.filter((d) => d.severity === 'error')).toEqual([])
    const md = composed.markdown
    expect(md).toContain('| `JwtBearer` | JWT, emissor config:Auth:Emissor | `src/Program.cs:1` |')
    expect(md).toContain('| Rota | Exige | Medico | Paciente | Administrador |')
    expect(md).toContain('| `GET /painel` | policy:Gestao | — | — | ✓ |')
    expect(md).toContain('| `GET /pacientes/{}/tarefas` | secao:Tarefas | ✓ | ✓ | ? |')
    expect(md).toContain('| `POST /contas/login` | anônima | ✓ | ✓ | ✓ |')

    const lint = await lintWorkspace(join(dir, 'vvpost'))
    const access = lint.findings.filter((f) => /^code-route-(unprotected|auth-mismatch)/.test(f.code)).map((f) => `${f.code} ${f.message}`)
    expect(access).toEqual(
      expect.arrayContaining([
        'code-route-unprotected a rota GET /aberta não exige login nem política no código, e o catálogo não diz que ela é pública',
        expect.stringMatching(/^code-route-auth-mismatch o catálogo diz que api\/login exige credencial, mas a rota POST \/contas\/login é anônima/),
        expect.stringMatching(/^code-route-auth-mismatch o catálogo diz que api\/painel é público, mas a rota GET \/painel exige policy:Gestao/)
      ])
    )
    // /health é pública de propósito (requiresAuth: false no catálogo).
    expect(access.some((a) => a.includes('/health'))).toBe(false)
    expect(access).toHaveLength(3)

    // A matriz cita os esquemas, os papéis e a política que a rota exige (o fato permission do AddPolicy).
    const coverage = await workspaceCoverage(ws, { kinds: ['auth', 'role', 'permission'] })
    expect(coverage.total).toMatchObject({ total: 5, cited: 5 })
  })

  it('a matriz só com o código: o papel do [Authorize(Roles)] e a política ligada a ele', () => {
    const routes = routeAccessInText('src/Program.cs', PROGRAM)
    const model = accessModel(routes, facts('src/Program.cs', PROGRAM))
    expect(model.roles).toEqual(['Administrador'])
    expect(model.schemes.map((s) => s.name)).toEqual(['Identity', 'BearerToken', 'JwtBearer'])
    expect(renderAccessMarkdown(model, '/painel')).toBe('| Rota | Exige | Administrador |\n| --- | --- | :-: |\n| `GET /painel` | policy:Gestao | ✓ |')
  })

  it('MVC: o [Route] do controller prefixa a ação e a política por constante vira o nome da permissão', () => {
    const src = [
      'public static class PermissionNames {',
      '  public const string Roles_Delete = "Pages.Roles.Delete";',
      '}',
      '[ApiController]',
      '[Route("api/v1/[controller]")]',
      '[Authorize]',
      'public class RolesController : ControllerBase {',
      '  [HttpDelete("{id}")]',
      '  [Authorize(PermissionNames.Roles_Delete)]',
      '  public IActionResult Excluir(int id) => Ok();',
      '  [HttpGet("/saude")]',
      '  public IActionResult Saude() => Ok();',
      '  [HttpGet]',
      '  [Authorize(Roles = "Admin,Gestor")]',
      '  public IActionResult Listar() => Ok();',
      '  [HttpPost, Route("[action]")]',
      '  [Authorize(Policy = Politicas.Gestao)]',
      '  public IActionResult Importar() => Ok();',
      '}'
    ].join('\n')
    // AppService do ABP: [HttpGet] sem template nem [Route] segue a convenção, fora do código.
    expect(routeAccessInText('src/PedidoAppService.cs', 'public class PedidoAppService {\n  [HttpGet]\n  public Task Listar() => null;\n}')).toEqual([])
    const routes = routeAccessInText('src/RolesController.cs', src)
    expect(routes.map((r) => `${r.method} ${r.full}`)).toEqual(['DELETE /api/v1/roles/{}', 'GET /saude', 'GET /api/v1/roles', 'POST /api/v1/roles/importar'])
    // O [Authorize] da classe não vaza os atributos do primeiro método para os outros.
    expect(routes[1]!.requires).toEqual([])
    expect(routes[2]!.requires).toEqual([{ kind: 'role', names: ['Admin', 'Gestor'] }])
    expect(routes[3]!.requires).toEqual([{ kind: 'policy', names: ['Politicas.Gestao'] }])
    const model = accessModel(routes, [{ kind: 'permission', id: 'PermissionNames.Roles_Delete', name: 'Pages.Roles.Delete', file: 'src/RolesController.cs', line: 2 }])
    expect(model.routes.find((r) => r.method === 'DELETE')!.requires).toEqual([{ kind: 'policy', names: ['Pages.Roles.Delete'] }])
  })

  it('o vvpost.docs.json aceita facts.access e facts.roles pelo schema', () => {
    const schema = JSON.parse(readFileSync(join(__dirname, '..', 'packages/schemas/schemas/docs.json'), 'utf8'))
    expect(Object.keys(schema.properties.facts.properties)).toEqual(expect.arrayContaining(['access', 'roles']))
  })
})
