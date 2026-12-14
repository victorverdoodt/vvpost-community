/**
 * Os extratores oficiais por ecossistema (official/<id> do victorverdoodt/vvpost-plugins): todos montados das fontes de
 * packages/extractors, cada um com os arquivos do seu ecossistema (packages/extractors/src/ecosystems.ts decide de quem
 * é cada arquivo). A detecção (os arquivos-marca) é a mesma de OFFICIAL_EXTRACTORS, em
 * packages/core/src/docs/facts/plugin-extractors.ts (test/official-extractors.test.ts confere).
 */
const CODE_KINDS = ['route', 'route-mount', 'call', 'path', 'table', 'migration', 'config', 'queue', 'publish', 'message', 'webhook', 'job', 'permission', 'role', 'auth', 'database', 'error', 'integration', 'schedule', 'route-access', 'message-schema', 'flag', 'flag-value', 'cache', 'rate-limit', 'rate-limit-ref', 'metric', 'span', 'log-event', 'alert', 'state']
// A 2.4.0 passou de 30 tipos (o alert do VVCloud lido no código), e o VVPost até a 0.5.22 recusa o manifesto com mais
// de 30: quem está nele segue na 2.3.0, que o índice ainda oferece.
const ENGINES = '>=0.5.23'
const WHAT = 'rotas e chamadas HTTP, tabelas e migrations, configuração e feature flags, filas e mensagens, jobs e agendamento, permissões, acesso, cache e limites por rota, integrações, métricas e spans, códigos de erro e estados'

const code = (ecosystem, name, title, frameworks, files, detect) => ({
  id: `vvpost-extractor-${ecosystem}`,
  name: `Extrator ${name}`,
  version: '2.4.0',
  vvpost: ENGINES,
  title: `${name}: o backend lido do código`,
  description: `Lê o código ${title} para a documentação do backend: ${WHAT}${frameworks ? ` (${frameworks})` : ''}.`.slice(0, 300),
  extractor: ecosystem,
  kinds: CODE_KINDS,
  files,
  detect
})

export const OFFICIAL_EXTRACTOR_PACKAGES = [
  code('dotnet', '.NET', '.NET (C#, F#) e o appsettings.json', 'ASP.NET, EF Core, MassTransit, Hangfire, Quartz', ['**/*.{cs,fs,vb}', '**/appsettings*.json'], ['*.csproj', '*.sln', '*.slnx', '*.fsproj']),
  code('node', 'Node.js', 'Node.js (TypeScript e JavaScript)', 'Express, Fastify, NestJS, Prisma, TypeORM, node-cron', ['**/*.{ts,tsx,js,jsx,mjs,cjs}'], ['package.json']),
  code('python', 'Python', 'Python', 'FastAPI, Flask, Django, SQLAlchemy, Celery', ['**/*.py'], ['pyproject.toml', 'requirements.txt', 'setup.py', 'Pipfile']),
  code('java', 'Java', 'Java e Kotlin e o application.yml', 'Spring, JPA, Feign, Quartz', ['**/*.{java,kt,kts,scala}', '**/application*.{properties,yml,yaml}'], ['pom.xml', 'build.gradle', 'build.gradle.kts']),
  code('go', 'Go', 'Go', 'net/http, Gin, Echo, Chi', ['**/*.go'], ['go.mod']),
  code('ruby', 'Ruby', 'Ruby', 'Rails, ActiveRecord, Sidekiq', ['**/*.rb'], ['Gemfile']),
  code('php', 'PHP', 'PHP', 'Laravel, Symfony, Doctrine', ['**/*.php'], ['composer.json']),
  {
    id: 'vvpost-extractor-iac',
    name: 'Extrator IaC',
    version: '2.4.0',
    vvpost: ENGINES,
    title: 'IaC: recursos, agendamento e monitoramento',
    description: 'Lê a infraestrutura como código para a documentação do backend: Terraform, CloudFormation/SAM, Kubernetes e Helm (para o C4), as agendas, as flags por ambiente, os alertas do Prometheus, os dashboards do Grafana e os SLOs.',
    extractor: 'iac',
    kinds: ['infra', 'schedule', 'flag-value', 'alert', 'dashboard', 'slo'],
    files: ['**/*.{tf,template,yaml,yml}', '**/{template,serverless,samtemplate,stack,infra}*.json', '**/{cloudformation,cfn,cdk.out}/*.json', '**/*.cfn.json', '**/{dashboards,dashboard,grafana}/**/*.json', '**/*.dashboard.json'],
    detect: ['*.tf', 'template.yaml', 'template.yml', 'serverless.yml', 'Chart.yaml', 'kustomization.yaml']
  },
  {
    id: 'vvpost-extractor-contratos',
    name: 'Extrator de contratos',
    version: '2.4.0',
    vvpost: ENGINES,
    title: 'Contratos: SQL, Prisma, gRPC, GraphQL e .env',
    description: 'Lê o que não é de uma linguagem para a documentação do backend: as tabelas, migrations e enums em SQL, o schema do Prisma, os serviços gRPC do .proto, as operações do GraphQL, as variáveis do .env.example e as flags do .env de cada ambiente.',
    extractor: 'contratos',
    kinds: ['table', 'migration', 'config', 'database', 'route', 'operation', 'state', 'flag-value'],
    files: ['**/*.{sql,prisma,proto,graphql,graphqls,gql}', '**/.env.{example,sample,template,development,dev,production,prod,staging,homolog,hml,test,qa}'],
    detect: ['*.sql', '*.prisma', '*.proto', '*.graphql', '*.graphqls', '.env.example']
  }
]
