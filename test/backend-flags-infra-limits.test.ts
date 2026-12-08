import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { flagsSource } from '@vvpost/extractors/flags'
import { kubernetesSource } from '@vvpost/extractors/kubernetes'
import { limitsSource, routeLimitsIn } from '@vvpost/extractors/limits'
import { routeAccessInText } from '@vvpost/extractors/access'
import { flagsDrift, flagsModel, renderFlagsMarkdown } from '@vvpost/core/docs/facts/flags'
import { limitsModel, renderLimitsMarkdown } from '@vvpost/core/docs/facts/limits'
import { infraFromFact } from '@vvpost/core/docs/facts/infra'
import { withInfra } from '@vvpost/core/docs/c4-levels'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { composeDocumentation } from '@vvpost/core/docs'
import { loadFlows } from '@vvpost/core/flows/workspace'
import { lintWorkspace } from '../src/main/lint'

const base = mkdtempSync(join(tmpdir(), 'vvpost-gaps-'))
afterAll(() => rmSync(base, { recursive: true, force: true }))

function repo(files: Record<string, string>): string {
  const root = mkdtempSync(join(base, 'repo-'))
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, f)), { recursive: true })
    writeFileSync(join(root, f), text)
  }
  mkdirSync(join(root, '.git'))
  return root
}

const facts = (src: { facts: (f: string, t: string) => { kind: string; name: string; detail?: string }[] }, file: string, text: string) => src.facts(file, text).map((f) => [f.kind, f.name, f.detail])

describe('feature flags', () => {
  it('a seção de flags da configuração, o IFeatureManager, os SDKs e a variável de ambiente', () => {
    // O Une Vie (07/12): Funcionalidades:X lido pelo GetValue<bool>.
    expect(facts(flagsSource, 'src/Marcadores.cs', 'public static bool Ligado(IConfiguration cfg) => cfg.GetValue<bool>("Funcionalidades:Marcadores");')).toEqual([['flag', 'Marcadores', 'configuração Funcionalidades:Marcadores']])
    const fm = 'public class Home(IFeatureManager features) {\n  [FeatureGate("Beta")]\n  public async Task X() { if (await features.IsEnabledAsync("NovoCheckout")) {} }\n}'
    expect(facts(flagsSource, 'src/Home.cs', fm)).toEqual([
      ['flag', 'Beta', 'FeatureManagement · [FeatureGate]'],
      ['flag', 'NovoCheckout', 'FeatureManagement']
    ])
    expect(facts(flagsSource, 'web/flags.ts', "import { OpenFeature } from '@openfeature/server-sdk'\nconst on = await client.getBooleanValue('novo-carrinho', false)\nif (process.env.FEATURE_PIX) {}")).toEqual([
      ['flag', 'novo-carrinho', 'OpenFeature'],
      ['flag', 'FEATURE_PIX', 'variável de ambiente']
    ])
    expect(facts(flagsSource, 'web/ld.ts', "import * as ld from '@launchdarkly/node-server-sdk'\nconst v = await ldClient.variation('banner-natal', ctx, false)")).toEqual([['flag', 'banner-natal', 'LaunchDarkly']])
    // isEnabled sem SDK no arquivo não é flag (é um método qualquer).
    expect(facts(flagsSource, 'web/x.ts', "if (botao.isEnabled('salvar')) {}")).toEqual([])
  })

  it('o valor por ambiente: appsettings, application.yml, .env e o environment do compose', () => {
    expect(facts(flagsSource, 'api/appsettings.Production.json', '{ "FeatureManagement": { "Beta": false, "NovoCheckout": { "EnabledFor": [{ "Name": "Percentage" }] } }, "Smtp": { "Host": "x" } }')).toEqual([
      ['flag-value', 'Beta@Production', 'desligada'],
      ['flag-value', 'NovoCheckout@Production', 'condicional']
    ])
    expect(facts(flagsSource, 'svc/src/main/resources/application-prod.yml', 'features:\n  pix: true\n  boleto:\n    enabled: false\nspring:\n  x: 1\n')).toEqual([
      ['flag-value', 'pix@prod', 'ligada'],
      ['flag-value', 'boleto@prod', 'desligada']
    ])
    expect(facts(flagsSource, '.env.staging', 'FEATURE_PIX=true\nDB_SENHA=segredo\n')).toEqual([['flag-value', 'FEATURE_PIX@staging', 'ligada']])
    expect(facts(flagsSource, 'docker-compose.yml', 'services:\n  api:\n    environment:\n      Funcionalidades__Atividade: "true"\n      Senha: "x"\n')).toEqual([['flag-value', 'Atividade@compose', 'ligada']])
  })

  it('{{> flags}} junta a leitura e os ambientes; a flag só na configuração vira code-flag-unread', () => {
    const all = [
      ...flagsSource.facts('src/Home.cs', 'class H(IFeatureManager f) { async Task X() => await f.IsEnabledAsync("Beta"); }'),
      ...flagsSource.facts('src/appsettings.json', '{ "FeatureManagement": { "Beta": true, "Velha": true } }'),
      ...flagsSource.facts('src/appsettings.Production.json', '{ "FeatureManagement": { "Beta": false } }')
    ]
    const model = flagsModel(all)
    const md = renderFlagsMarkdown(model)
    expect(md).toContain('| Flag | Lida por | padrão | Production | Onde |')
    expect(md).toContain('| `Beta` | FeatureManagement | ligada | desligada | `src/Home.cs:1` |')
    expect(md).toContain('| `Velha` | só a configuração | ligada | — |')
    expect(flagsDrift(model, (f) => f).map((d) => [d.code, d.label])).toEqual([['code-flag-unread', 'Velha']])
  })
})

describe('Kubernetes e Helm', () => {
  const MANIFEST = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
  labels:
    app: api
spec:
  template:
    spec:
      containers:
        - name: api
          image: ghcr.io/acme/api:1.4
          env:
            - name: CACHE_ADDR
              value: "redis:6379"
          envFrom:
            - configMapRef:
                name: api-config
---
apiVersion: v1
kind: Service
metadata:
  name: api
spec:
  selector:
    app: api
---
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: publico
spec:
  rules:
    - http:
        paths:
          - backend:
              service:
                name: api
---
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: redis
spec:
  template:
    spec:
      containers:
        - name: redis
          image: redis:7-alpine
---
apiVersion: v1
kind: ConfigMap
metadata:
  name: api-config
---
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: leitor
`

  it('cada objeto vira infra pelo Tipo/nome, com a imagem e as referências', () => {
    const got = kubernetesSource.facts('k8s/api.yaml', MANIFEST)
    expect(got.map((f) => [f.name, f.detail])).toEqual([
      ['Deployment/api', 'k8s:Deployment · ghcr.io/acme/api:1.4'],
      ['Service/api', 'k8s:Service'],
      ['Ingress/publico', 'k8s:Ingress'],
      ['StatefulSet/redis', 'k8s:StatefulSet · redis:7-alpine'],
      ['ConfigMap/api-config', 'k8s:ConfigMap']
    ])
    expect(got[0]!.attributes!['refs']).toEqual(['ConfigMap/api-config', 'Service/redis'])
    expect(got[2]!.attributes!['refs']).toEqual(['Service/api'])
  })

  it('o C4 desenha o workload, o banco pela imagem e o Ingress, passando pelo Service', () => {
    const infra = kubernetesSource.facts('k8s/api.yaml', MANIFEST).map((f) => ({ ...infraFromFact(f), file: f.file }))
    const cs = withInfra([], infra)
    expect(cs.map((c) => [c.name, c.kind, c.tech, c.dependsOn])).toEqual([
      ['api', 'app', 'Kubernetes', []],
      ['publico', 'app', 'Ingress', ['api']],
      ['redis', 'database', 'Redis', []]
    ])
  })

  it('o chart do Helm: o nome do template pelo chart ou pelos values, e o Chart.yaml', () => {
    const tpl = 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: {{ include "loja.fullname" . }}-worker\n---\napiVersion: v1\nkind: Service\nmetadata:\n  name: {{ .Values.cartService.name }}\n---\napiVersion: v1\nkind: Service\nmetadata:\n  name: {{ .Values.db.redis.name }}\n'
    expect(kubernetesSource.facts('charts/loja/templates/worker.yaml', tpl).map((f) => f.name)).toEqual(['Deployment/loja-worker', 'Service/cartservice'])
    expect(kubernetesSource.facts('charts/loja/Chart.yaml', 'apiVersion: v2\nname: loja\nversion: 1.2.0\ndependencies:\n  - name: postgresql\n    version: 12.x\n').map((f) => [f.name, f.detail, f.attributes!['refs']])).toEqual([
      ['Chart/loja', 'helm:Chart · 1.2.0', ['Chart/postgresql']]
    ])
  })
})

describe('cache e limites', () => {
  // O Une Vie (07/12): a política pela constante noutra classe, a partição no arquivo do endpoint e o cache do CEP.
  const PROGRAM = `builder.Services.AddRateLimiter(o =>
{
    o.AddPolicy(ContasEndpoints.LimiteAnonimo, http => RateLimitPartition.GetFixedWindowLimiter(
        http.Connection.RemoteIpAddress?.ToString() ?? "?",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = cfg.GetValue("Limites:ContasPorMinuto", 20), Window = TimeSpan.FromMinutes(1) }));
    o.AddPolicy(CepEndpoints.Limite, http => CepEndpoints.Particao(http, cfg));
    o.AddFixedWindowLimiter("relatorios", x => { x.PermitLimit = 5; x.Window = TimeSpan.FromSeconds(10); });
});`
  const CONTAS = `public static class ContasEndpoints
{
    public const string LimiteAnonimo = "contas";
    public static void MapContas(this WebApplication app)
    {
        app.MapPost("/contas/login", Entrar).AllowAnonymous().RequireRateLimiting(LimiteAnonimo);
    }
}`
  const CEP = `public class ViaCep(HttpClient http, IMemoryCache cache) : IConsultaCep
{
    public async Task Buscar(string cep)
    {
        cache.Set($"cep:{cep}", endereco, endereco is null ? TimeSpan.FromDays(1) : TimeSpan.FromDays(7));
    }
}
public static class CepEndpoints
{
    public const string Limite = "cep";
    public static void MapCep(this WebApplication app)
    {
        app.MapGet("/meta/cep/{cep}", Buscar).RequireAuthorization().RequireRateLimiting(Limite).CacheOutput("Curta");
    }
    public static RateLimitPartition<string> Particao(HttpContext http, IConfiguration cfg) =>
        RateLimitPartition.GetFixedWindowLimiter("x", _ => new FixedWindowRateLimiterOptions { PermitLimit = cfg.GetValue("Limites:CepPorMinuto", 30), Window = TimeSpan.FromMinutes(1) });
}`

  it('as políticas, a constante com o id e as chaves de cache com o tempo de vida', () => {
    expect(facts(limitsSource, 'src/Program.cs', PROGRAM)).toEqual([
      ['rate-limit-ref', 'ContasEndpoints.LimiteAnonimo', 'janela fixa · 20 (Limites:ContasPorMinuto) req por 1 min'],
      ['rate-limit-ref', 'CepEndpoints.Limite', 'política'],
      ['rate-limit', 'relatorios', 'janela fixa · 5 req por 10 s']
    ])
    const cep = limitsSource.facts('src/Cep.cs', CEP)
    expect(cep.map((f) => [f.kind, f.name, f.detail, f.id])).toEqual([
      ['cache', 'cep:{}', 'IMemoryCache · 1 d ou 7 d', undefined],
      ['rate-limit', 'cep', 'janela fixa · 30 (Limites:CepPorMinuto) req por 1 min', 'CepEndpoints.Limite']
    ])
    expect(facts(limitsSource, 'web/app.ts', "import rateLimit from 'express-rate-limit'\nconst loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 5 })\nawait redis.set(`sessao:${id}`, v, 'EX', 3600)")).toEqual([
      ['cache', 'sessao:{}', 'Redis · 3600 s'],
      ['rate-limit', 'loginLimiter', 'express-rate-limit · 5 req por 15 min']
    ])
    expect(facts(limitsSource, 'svc/Produtos.java', '@Cacheable(value = "produtos")\npublic List<Produto> todos() { return null; }\n@RateLimiter(name = "pagamento")\npublic void pagar() {}')).toEqual([
      ['cache', 'produtos', 'Spring Cache'],
      ['rate-limit', 'pagamento', 'Resilience4j']
    ])
  })

  it('a rota guarda o limite e o cache que pede; o {{> limits}} liga as políticas às rotas', () => {
    expect(routeLimitsIn('.RequireRateLimiting(Limite).CacheOutput("Curta")')).toEqual({ limits: ['Limite'], caches: ['Curta'] })
    expect(routeLimitsIn("router.post('/login', loginLimiter, entrar)")).toEqual({ limits: ['loginLimiter'], caches: [] })
    const routes = [...routeAccessInText('src/Contas.cs', CONTAS), ...routeAccessInText('src/Cep.cs', CEP)]
    expect(routes.map((r) => [r.full, r.limits, r.caches])).toEqual([
      ['/contas/login', ['LimiteAnonimo'], undefined],
      ['/meta/cep/{}', ['Limite'], ['Curta']]
    ])
    const all = [...limitsSource.facts('src/Program.cs', PROGRAM), ...limitsSource.facts('src/Contas.cs', CONTAS), ...limitsSource.facts('src/Cep.cs', CEP)]
    const model = limitsModel(all, routes)
    const md = renderLimitsMarkdown(model)
    expect(md).toContain('| `contas` | janela fixa · 20 (Limites:ContasPorMinuto) req por 1 min | `POST /contas/login` | `src/Program.cs:3` |')
    expect(md).toContain('| `cep` | janela fixa · 30 (Limites:CepPorMinuto) req por 1 min | `GET /meta/cep/{}` | `src/Cep.cs:10` |')
    expect(md).toContain('| `relatorios` | janela fixa · 5 req por 10 s | — |')
    expect(md).toContain('| `cep:{}` | IMemoryCache · 1 d ou 7 d | — | `src/Cep.cs:5` |')
    expect(md).toContain('| `Curta` | — | `GET /meta/cep/{}` | — |')
    expect(model.filter((r) => r.kind === 'rate-limit').map((r) => r.name)).toEqual(['cep', 'contas', 'relatorios'])
  })
})

describe('na documentação e no lint', () => {
  it('{{> flags}}, {{> limits}} e {{> c4 containers}} com o Kubernetes; a flag velha no lint', async () => {
    const root = repo({
      'api/Api.csproj': '<Project Sdk="Microsoft.NET.Sdk.Web" />',
      'api/Home.cs': 'public class H(IFeatureManager f) { async Task X() => await f.IsEnabledAsync("Beta"); }\n',
      'api/appsettings.json': '{ "FeatureManagement": { "Beta": true, "Velha": false } }',
      'api/Cep.cs': 'public class ViaCep(IMemoryCache cache) { void X(string cep) => cache.Set($"cep:{cep}", 1, TimeSpan.FromHours(2)); }\n',
      'k8s/api.yaml': 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: api\nspec:\n  template:\n    spec:\n      containers:\n        - name: api\n          image: acme/api:1\n',
      'vvpost/docs/projeto.md': '# Projeto\n\n{{> flags}}\n\n{{> limits}}\n'
    })
    const dir = join(root, 'vvpost')
    const ws = await loadWorkspace(dir)
    const doc = await composeDocumentation(ws, await loadFlows(dir), { projectName: 'Loja', source: '# Loja\n\n{{> flags}}\n\n{{> limits cache}}\n\n{{> c4 containers}}\n', config: { toc: false } })
    expect(doc.diagnostics.filter((d) => d.severity === 'error')).toEqual([])
    expect(doc.markdown).toContain('| `Beta` | FeatureManagement | ligada | `api/Home.cs:1` |')
    expect(doc.markdown).toContain('| `cep:{}` | IMemoryCache · 2 h | — | `api/Cep.cs:1` |')
    expect(doc.markdown).toMatch(/Container\(\w+, "api", "[^"]*Kubernetes/)
    const lint = await lintWorkspace(dir)
    expect(lint.findings.filter((f) => f.code === 'code-flag-unread').map((f) => f.message)).toEqual(['flag Velha configurada (padrão: desligada) e o código não a lê'])
  })
})
