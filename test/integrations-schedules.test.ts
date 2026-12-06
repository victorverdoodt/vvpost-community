import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { integrationConnector, integrationsDrift, integrationsModel, renderIntegrationsMarkdown } from '@vvpost/core/docs/facts/integrations'
import { integrationsSource } from '@vvpost/extractors/integrations'
import { jobsModel, readableSchedule, renderJobsMarkdown } from '@vvpost/core/docs/facts/schedules'
import { schedulesSource } from '@vvpost/extractors/schedules'
import { jobsSource } from '@vvpost/extractors/jobs'
import { c4Containers } from '@vvpost/core/docs/c4-levels'
import { composeDocumentation } from '@vvpost/core/docs'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { loadFlows } from '@vvpost/core/flows/workspace'
import { backendCoverage } from '@vvpost/core/docs/facts/coverage'

const base = mkdtempSync(join(tmpdir(), 'vvpost-integ-'))
afterAll(() => rmSync(base, { recursive: true, force: true }))

const facts = (file: string, text: string) => integrationsSource.facts(file, text).map((f) => [f.name, f.detail])

// O Une Vie como está (04/12): quatro clientes tipados, SMTP pelo MailKit, S3 e a visão pela Anthropic.
const CEP = `public class ViaCep(HttpClient http, IMemoryCache cache) : IConsultaCep
{
    public async Task<EnderecoCep?> Buscar(string cep, CancellationToken ct)
    {
        using var resposta = await http.GetAsync($"https://viacep.com.br/ws/{cep}/json/", ct);
        return null;
    }
}`
const PDF = `public class Gotenberg(HttpClient http, IConfiguration cfg) : IConversorPdf
{
    public async Task<byte[]> Html(string html, CancellationToken ct)
    {
        var url = cfg["Pdf:Gotenberg"] ?? throw new InvalidOperationException("Configure Pdf:Gotenberg");
        using var r = await http.PostAsync($"{url.TrimEnd('/')}/forms/chromium/convert/html", null, ct);
        return [];
    }
}`
const PUSH = `public class ServicoPush(HttpClient http, IConfiguration cfg, CredencialFcm fcm) : IEnviadorPush
{
    async Task Expo() => await http.PostAsJsonAsync("https://exp.host/--/api/v2/push/send", 1);
    string Url => $"https://fcm.googleapis.com/v1/projects/{fcm.Projeto}/messages:send";
    string Escopo = "https://www.googleapis.com/auth/firebase.messaging";
}`
const SMTP = `/// <summary>O SmtpClient do .NET não faz AUTH PLAIN.</summary>
public class SmtpEnviador(IConfiguration cfg) : IEnviadorEmail
{
    public async Task Enviar()
    {
        var host = cfg["Smtp:Host"];
        var porta = cfg.GetValue("Smtp:Porta", 587);
        using var smtp = new MailKit.Net.Smtp.SmtpClient();
    }
}`
const S3 = `public class Armazenamento
{
    readonly AmazonS3Client s3;
    public Armazenamento(IConfiguration cfg)
    {
        var url = cfg["Storage:Url"];
        s3 = new AmazonS3Client(new BasicAWSCredentials(cfg["Storage:AccessKey"], "x"), new AmazonS3Config { ServiceURL = url });
    }
}`
const IA = `public partial class VisaoRefeicao
{
    async Task<string> Anthropic(string url, CancellationToken ct)
    {
        var client = new AnthropicClient { ApiKey = Chave!, HttpClient = http };
        return "";
    }
}`
const PROGRAM = `builder.Services.AddHttpClient<IEnviadorPush, ServicoPush>();
builder.Services.AddHttpClient<IConsultaCep, ViaCep>(c => c.Timeout = TimeSpan.FromSeconds(3));
builder.Services.AddHttpClient("correios", c => c.BaseAddress = new Uri(cfg["Correios:Url"]!));
builder.Services.AddRefitClient<IFrete>().ConfigureHttpClient(c => c.BaseAddress = new Uri("https://api.frete.com.br"));`

describe('integrações externas', () => {
  it('cliente tipado com a base da config ou do host, e os SDKs, sem o host do escopo OAuth', () => {
    expect(facts('src/Infra/Cep.cs', CEP)).toEqual([['ViaCep', 'HttpClient · viacep.com.br']])
    expect(facts('src/Infra/Pdf.cs', PDF)).toEqual([['Gotenberg', 'HttpClient · Pdf:Gotenberg']])
    expect(facts('src/Push.cs', PUSH)).toEqual([['ServicoPush', 'HttpClient · exp.host, fcm.googleapis.com']])
    expect(facts('src/Infra/Fila.cs', SMTP)).toEqual([['smtp', 'SMTP · Smtp:Host']])
    expect(facts('src/Infra/Armazenamento.cs', S3)).toEqual([['s3', 'AWS S3 · Storage:Url']])
    expect(facts('src/Infra/VisaoAnthropic.cs', IA)).toEqual([['anthropic', 'Anthropic (IA)']])
    // O registro só vira fato com a base nele (o tipado sem base é a própria classe, lida no arquivo dela).
    expect(facts('src/Program.cs', PROGRAM)).toEqual([
      ['correios', 'HttpClient · Correios:Url'],
      ['IFrete', 'Refit · api.frete.com.br']
    ])
  })

  it('Feign, axios e httpx; o SDK pelo pacote em TypeScript e Python', () => {
    expect(facts('src/Correio.java', '@FeignClient(name = "correio", url = "${correio.url}")\npublic interface CorreioClient {}')).toEqual([['correio', 'Feign · correio.url']])
    expect(facts('src/api.ts', "export const cep = axios.create({ baseURL: process.env.CEP_URL, timeout: 3000 })\nconst s3 = new S3Client({})")).toEqual([
      ['cep', 'axios · CEP_URL'],
      ['s3', 'AWS S3 · CEP_URL']
    ])
    expect(facts('app/ia.py', 'client = httpx.Client(base_url=os.environ["IA_URL"])\nopenai_client = openai.OpenAI()\n')).toEqual([
      ['client', 'httpx · IA_URL'],
      ['openai', 'OpenAI (IA) · IA_URL']
    ])
  })

  it('liga ao conector pelo host ou pelo nome; a HTTP sem conector vira code-integration-uncataloged', () => {
    const connectors = [
      { id: 'viacep', name: 'ViaCEP', baseUrl: '{{cepUrl}}' },
      { id: 'pdf', name: 'Gerador de PDF', baseUrl: 'https://gotenberg.interno:3000' },
      { id: 'frete', name: 'Frete', baseUrl: 'https://api.frete.com.br/v1' }
    ]
    expect(integrationConnector({ name: 'ViaCep', bases: ['viacep.com.br'] }, connectors)).toBe('viacep')
    expect(integrationConnector({ name: 'Gotenberg', bases: ['Pdf:Gotenberg'] }, connectors)).toBe('pdf')
    expect(integrationConnector({ name: 'IFrete', bases: ['api.frete.com.br'] }, connectors)).toBe('frete')
    expect(integrationConnector({ name: 'smtp', bases: ['Smtp:Host'] }, connectors)).toBeUndefined()
    const all = [...integrationsSource.facts('a/Cep.cs', CEP), ...integrationsSource.facts('a/Push.cs', PUSH), ...integrationsSource.facts('a/Fila.cs', SMTP)]
    const model = integrationsModel(all, connectors)
    expect(model.map((i) => [i.name, i.connector ?? null])).toEqual([
      ['ServicoPush', null],
      ['smtp', null],
      ['ViaCep', 'viacep']
    ])
    // O SMTP não tem contrato HTTP a catalogar; o push, sim.
    expect(integrationsDrift(model, (f) => f).map((d) => [d.code, d.label])).toEqual([['code-integration-uncataloged', 'ServicoPush']])
    expect(renderIntegrationsMarkdown(model)).toContain('| `ViaCep` | HttpClient | `viacep.com.br` | `viacep` | `a/Cep.cs:1` |')
  })

  it('o C4 de contêineres desenha a integração sem conector como sistema externo', () => {
    const integ = [...integrationsSource.facts('src/Fila.cs', SMTP), ...integrationsSource.facts('src/Armazenamento.cs', S3)]
    const code = c4Containers({
      projectName: 'Clínica',
      containers: [{ name: 'api', kind: 'app', tech: '.NET', dir: '', dependsOn: [] }],
      routes: [],
      calls: [],
      facts: integ,
      catalog: [],
      connectors: [],
      own: new Set(),
      databases: [],
      flows: []
    } as Parameters<typeof c4Containers>[0])
    expect(code).toContain('System_Ext(i0, "AWS S3", "Storage:Url")')
    expect(code).toContain('System_Ext(i1, "SMTP", "Smtp:Host")')
    expect(code).toContain('Rel(k0, i1, "Usa", "smtp")')
  })
})

describe('agendamento', () => {
  const sched = (file: string, text: string) => schedulesSource.facts(file, text).map((f) => [f.name, f.detail])

  it('o PeriodicTimer do BackgroundService e o cron do código, com o alvo', () => {
    const lembretes = 'public class LembretesTarefas(TimeProvider tempo) : BackgroundService\n{\n  protected override async Task ExecuteAsync(CancellationToken ct)\n  {\n    using var timer = new PeriodicTimer(TimeSpan.FromMinutes(5), tempo);\n  }\n}'
    expect(sched('src/Lembretes.cs', lembretes)).toEqual([['LembretesTarefas', 'PT5M → LembretesTarefas']])
    expect(sched('src/Funcoes.cs', '[Function("Limpeza")]\npublic void Run([TimerTrigger("0 0 3 * * *")] TimerInfo t) {}')).toEqual([['Limpeza', '0 0 3 * * *']])
    expect(sched('src/Jobs.cs', 'RecurringJob.AddOrUpdate<Relatorio>("relatorio", x => x.Gerar(), Cron.Daily(6), new RecurringJobOptions { TimeZone = TimeZoneInfo.FindSystemTimeZoneById("America/Sao_Paulo") });')).toEqual([
      ['relatorio', 'Cron.Daily(6) · America/Sao_Paulo → Relatorio']
    ])
    expect(sched('src/cron.ts', "cron.schedule('*/10 * * * *', limparSessoes, { timezone: 'America/Sao_Paulo' })")).toEqual([['limparSessoes', '*/10 * * * * · America/Sao_Paulo → limparSessoes']])
    expect(sched('app/celery.py', "app.conf.beat_schedule = {\n  'limpar-anexos': {'task': 'anexos.tasks.limpar', 'schedule': crontab(minute=0, hour=3)},\n}")).toEqual([['limpar-anexos', 'crontab(minute=0, hour=3) → limpar']])
  })

  it('o horário da IaC: EventBridge Scheduler e regra, Cloud Scheduler, SAM e CronJob', () => {
    const tf = `resource "aws_scheduler_schedule" "limpeza_anexos" {
  schedule_expression          = "cron(0 3 * * ? *)"
  schedule_expression_timezone = "America/Sao_Paulo"
  target {
    arn      = aws_lambda_function.limpeza_anexos.arn
    role_arn = aws_iam_role.agenda.arn
  }
}
resource "aws_cloudwatch_event_rule" "relatorio" {
  schedule_expression = "rate(1 hour)"
}
resource "aws_cloudwatch_event_target" "relatorio" {
  rule = aws_cloudwatch_event_rule.relatorio.name
  arn  = aws_lambda_function.relatorio.arn
}
resource "google_cloud_scheduler_job" "backup" {
  schedule  = "0 2 * * *"
  time_zone = "America/Sao_Paulo"
  http_target {
    uri = "https://api.exemplo.dev/backup"
  }
}`
    expect(sched('infra/main.tf', tf)).toEqual([
      ['aws_scheduler_schedule.limpeza_anexos', 'cron(0 3 * * ? *) · America/Sao_Paulo → aws_lambda_function.limpeza_anexos'],
      ['aws_cloudwatch_event_rule.relatorio', 'rate(1 hour) · UTC → aws_lambda_function.relatorio'],
      ['google_cloud_scheduler_job.backup', '0 2 * * * · America/Sao_Paulo → https://api.exemplo.dev/backup']
    ])
    const sam = `AWSTemplateFormatVersion: '2010-09-09'
Resources:
  LimpezaFunction:
    Type: AWS::Serverless::Function
    Properties:
      Handler: limpeza.handler
      Events:
        Noturno:
          Type: ScheduleV2
          Properties:
            ScheduleExpression: cron(0 3 * * ? *)
            ScheduleExpressionTimezone: America/Sao_Paulo
  Agenda:
    Type: AWS::Events::Rule
    Properties:
      ScheduleExpression: rate(15 minutes)
      Targets:
        - Arn: !GetAtt LimpezaFunction.Arn
          Id: limpeza
`
    expect(sched('template.yaml', sam)).toEqual([
      ['LimpezaFunction.Noturno', 'cron(0 3 * * ? *) · America/Sao_Paulo → LimpezaFunction'],
      ['Agenda', 'rate(15 minutes) · UTC → LimpezaFunction']
    ])
    const k8s = 'apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: x\n---\napiVersion: batch/v1\nkind: CronJob\nmetadata:\n  name: relatorio-diario\nspec:\n  schedule: "0 6 * * *"\n  timeZone: America/Sao_Paulo\n  jobTemplate:\n    spec:\n      template:\n        spec:\n          containers:\n            - name: relatorio\n              image: clinica/api:1.2\n'
    expect(sched('deploy/k8s/relatorio.yaml', k8s)).toEqual([['relatorio-diario', '0 6 * * * · America/Sao_Paulo → relatorio-diario (clinica/api:1.2)']])
  })

  it('{{> jobs}} junta a agenda ao job pelo nome ou pelo alvo, com o horário legível e o fuso', () => {
    const all = [
      ...jobsSource.facts('src/Limpeza.cs', 'public class LimpezaAnexos : BackgroundService\n{\n  async Task X() { using var t = new PeriodicTimer(TimeSpan.FromHours(1)); }\n}'),
      ...schedulesSource.facts('src/Limpeza.cs', 'public class LimpezaAnexos : BackgroundService\n{\n  async Task X() { using var t = new PeriodicTimer(TimeSpan.FromHours(1)); }\n}'),
      ...jobsSource.facts('src/Relatorio.cs', 'public class RelatorioDiario : IJob\n{\n  public Task Execute(IJobExecutionContext c) => Task.CompletedTask;\n}'),
      ...schedulesSource.facts('deploy/relatorio.yaml', 'kind: CronJob\nmetadata:\n  name: relatorio-diario\nspec:\n  schedule: "0 6 * * *"\n'),
      ...schedulesSource.facts('infra/main.tf', 'resource "aws_cloudwatch_event_rule" "backup" {\n  schedule_expression = "rate(1 day)"\n}\n')
    ]
    const rows = jobsModel(all)
    expect(rows.map((r) => [r.job?.name ?? null, r.schedules.map((s) => s.expr)])).toEqual([
      [null, ['rate(1 day)']],
      ['LimpezaAnexos', ['PT1H']],
      ['RelatorioDiario', ['0 6 * * *']]
    ])
    const md = renderJobsMarkdown(rows)
    expect(md).toContain('| `LimpezaAnexos` | BackgroundService | `PT1H` (a cada 1 h) | — | código | `src/Limpeza.cs:1` |')
    expect(md).toContain('| `RelatorioDiario` | Quartz | `0 6 * * *` (todo dia às 06:00) | — | `relatorio-diario` (`deploy/relatorio.yaml:1`) |')
    expect(renderJobsMarkdown(rows, 'en')).toContain('`rate(1 day)` (every 1 day) | UTC |')
  })

  it('horário legível dos formatos comuns', () => {
    expect(readableSchedule('PT15M')).toBe('a cada 15 min')
    expect(readableSchedule('rate(5 minutes)')).toBe('a cada 5 min')
    expect(readableSchedule('cron(0 3 * * ? *)')).toBe('todo dia às 03:00')
    expect(readableSchedule('0 30 2 * * ?')).toBe('todo dia às 02:30')
    expect(readableSchedule('*/10 * * * *', true)).toBe('every 10 min')
    expect(readableSchedule('0 9 * * 1-5')).toBeUndefined()
  })
})

describe('na documentação e na cobertura', () => {
  it('{{> integrations}} e {{> jobs}} montam do código e contam como citação', async () => {
    const root = mkdtempSync(join(base, 'repo-'))
    for (const [f, text] of Object.entries({
      'src/Cep.cs': CEP,
      'src/Fila.cs': SMTP,
      'src/Limpeza.cs': 'public class LimpezaAnexos : BackgroundService\n{\n  async Task X() { using var t = new PeriodicTimer(TimeSpan.FromHours(1)); }\n}',
      'vvpost/docs/projeto.md': '# Projeto\n\n## Integrações\n\n{{> integrations}}\n\n## Jobs\n\n{{> jobs}}\n'
    })) {
      mkdirSync(dirname(join(root, f)), { recursive: true })
      writeFileSync(join(root, f), text)
    }
    mkdirSync(join(root, '.git'))
    const dir = join(root, 'vvpost')
    const ws = await loadWorkspace(dir)
    const doc = await composeDocumentation(ws, await loadFlows(dir), { projectName: 'Clínica', source: '# Projeto\n\n{{> integrations}}\n\n{{> jobs}}\n', config: { toc: false } })
    expect(doc.diagnostics.filter((d) => d.severity === 'error')).toEqual([])
    expect(doc.markdown).toContain('| `ViaCep` | HttpClient | `viacep.com.br` |')
    expect(doc.markdown).toContain('`PT1H` (a cada 1 h)')
    const all = [...integrationsSource.facts('src/Cep.cs', CEP), ...integrationsSource.facts('src/Fila.cs', SMTP)]
    const cov = backendCoverage({ facts: all, pages: [{ file: 'docs/projeto.md', text: '{{> integrations}}' }], endpoints: [], catalogText: '', kinds: ['integration'] })
    expect(cov.total.cited).toBe(2)
  })
})

describe('cliente nomeado', () => {
  it('AddHttpClient("x") conta mesmo sem a base no registro (o destino vem de quem chama ou de dados)', () => {
    const di = 'public static class DependencyInjection\n{\n    public static void Add(IServiceCollection services)\n    {\n        services.AddHttpClient("enrichment");\n        services.AddHttpClient("sso");\n    }\n}\n'
    expect(facts('src/Infra/DependencyInjection.cs', di)).toEqual([
      ['enrichment', 'HttpClient'],
      ['sso', 'HttpClient']
    ])
  })
})
