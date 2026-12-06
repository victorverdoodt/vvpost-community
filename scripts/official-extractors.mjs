/**
 * Os extratores oficiais por ecossistema (official/<id> do victorverdoodt/vvpost-plugins): todos montados das fontes de
 * packages/extractors, cada um com os arquivos do seu ecossistema (packages/extractors/src/ecosystems.ts decide de quem
 * é cada arquivo). A detecção (os arquivos-marca) é a mesma de OFFICIAL_EXTRACTORS, em
 * packages/core/src/docs/facts/plugin-extractors.ts (test/official-extractors.test.ts confere).
 */
const CODE_KINDS = ['route', 'route-mount', 'call', 'path', 'table', 'migration', 'config', 'queue', 'publish', 'message', 'webhook', 'job', 'permission', 'role', 'auth', 'database', 'error', 'integration', 'schedule', 'route-access', 'message-schema']
const WHAT = 'rotas e chamadas HTTP, tabelas e migrations, configuração, filas e mensagens, jobs e agendamento, permissões e acesso por rota, integrações e códigos de erro'

const code = (ecosystem, name, title, frameworks, files, detect) => ({
  id: `vvpost-extractor-${ecosystem}`,
  name: `Extrator ${name}`,
  version: '2.1.0',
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
    version: '2.1.0',
    title: 'IaC: recursos e agendamento',
    description: 'Lê a infraestrutura como código para a documentação do backend: os recursos do Terraform e do CloudFormation/SAM (para o C4) e as agendas do EventBridge, Cloud Scheduler e CronJob do Kubernetes, com a expressão, o fuso e o alvo.',
    extractor: 'iac',
    kinds: ['infra', 'schedule'],
    files: ['**/*.{tf,template,yaml,yml}', '**/{template,serverless,samtemplate,stack,infra}*.json', '**/{cloudformation,cfn,cdk.out}/*.json', '**/*.cfn.json'],
    detect: ['*.tf', 'template.yaml', 'template.yml', 'serverless.yml', 'Chart.yaml', 'kustomization.yaml']
  },
  {
    id: 'vvpost-extractor-contratos',
    name: 'Extrator de contratos',
    version: '2.1.0',
    title: 'Contratos: SQL, Prisma, gRPC, GraphQL e .env.example',
    description: 'Lê o que não é de uma linguagem para a documentação do backend: as tabelas e migrations em SQL, o schema do Prisma, os serviços gRPC do .proto, as operações do schema GraphQL e as variáveis do .env.example.',
    extractor: 'contratos',
    kinds: ['table', 'migration', 'config', 'database', 'route', 'operation'],
    files: ['**/*.{sql,prisma,proto,graphql,graphqls,gql}', '**/.env.example'],
    detect: ['*.sql', '*.prisma', '*.proto', '*.graphql', '*.graphqls', '.env.example']
  }
]
