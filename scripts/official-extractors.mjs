/**
 * Os extratores oficiais por ecossistema (official/<id> do victorverdoodt/vvpost-plugins): o que cada um lê e de quais
 * fontes do núcleo ele vem. A detecção (os arquivos-marca) é a mesma de OFFICIAL_EXTRACTORS, em
 * packages/core/src/docs/facts/plugin-extractors.ts (test/official-extractors.test.ts confere).
 */
const INTEGRATIONS = { file: 'integrations.ts', export: 'integrationsSource' }
const SCHEDULES = { file: 'schedules.ts', export: 'schedulesSource' }

export const OFFICIAL_EXTRACTOR_PACKAGES = [
  {
    id: 'vvpost-extractor-dotnet',
    name: 'Extrator .NET',
    version: '1.0.0',
    title: '.NET: integrações e agendamento',
    description: 'Lê o código .NET (C#) para a documentação do backend: clientes HTTP tipados e nomeados, SDKs (S3, SMTP, push, pagamento, IA) e o agendamento (PeriodicTimer, TimerTrigger, Hangfire, Quartz).',
    extractor: 'dotnet',
    kinds: ['integration', 'schedule'],
    files: ['**/*.cs'],
    match: /\.cs$/i,
    detect: ['*.csproj', '*.sln', '*.slnx', '*.fsproj'],
    sources: [INTEGRATIONS, SCHEDULES]
  },
  {
    id: 'vvpost-extractor-node',
    name: 'Extrator Node.js',
    version: '1.0.0',
    title: 'Node.js: integrações e agendamento',
    description: 'Lê o código Node.js (TypeScript e JavaScript) para a documentação do backend: axios.create com a base, SDKs (S3, e-mail, push, pagamento, IA) e o agendamento (node-cron).',
    extractor: 'node',
    kinds: ['integration', 'schedule'],
    files: ['**/*.{ts,tsx,js,jsx,mjs,cjs}'],
    match: /\.(ts|tsx|js|jsx|mjs|cjs)$/i,
    detect: ['package.json'],
    sources: [INTEGRATIONS, SCHEDULES]
  },
  {
    id: 'vvpost-extractor-python',
    name: 'Extrator Python',
    version: '1.0.0',
    title: 'Python: integrações e agendamento',
    description: 'Lê o código Python para a documentação do backend: httpx.Client com a base, SDKs (S3, e-mail, push, pagamento, IA) e o agendamento (Celery beat, timer_trigger do Azure Functions).',
    extractor: 'python',
    kinds: ['integration', 'schedule'],
    files: ['**/*.py'],
    match: /\.py$/i,
    detect: ['pyproject.toml', 'requirements.txt', 'setup.py', 'Pipfile'],
    sources: [INTEGRATIONS, SCHEDULES]
  },
  {
    id: 'vvpost-extractor-java',
    name: 'Extrator Java',
    version: '1.0.0',
    title: 'Java: integrações e agendamento',
    description: 'Lê o código Java e Kotlin para a documentação do backend: @FeignClient com a base, SDKs (S3, e-mail, push, pagamento, IA) e o agendamento (Quartz).',
    extractor: 'java',
    kinds: ['integration', 'schedule'],
    files: ['**/*.{java,kt}'],
    match: /\.(java|kt)$/i,
    detect: ['pom.xml', 'build.gradle', 'build.gradle.kts'],
    sources: [INTEGRATIONS, SCHEDULES]
  },
  {
    id: 'vvpost-extractor-iac',
    name: 'Extrator IaC',
    version: '1.0.0',
    title: 'IaC: agendamento',
    description: 'Lê a infraestrutura como código para a documentação do backend: agendas do EventBridge (Scheduler e regras), SAM, Cloud Scheduler e CronJob do Kubernetes, com a expressão, o fuso e o alvo.',
    extractor: 'iac',
    kinds: ['schedule'],
    files: ['**/*.tf', '**/*.{yaml,yml,json,template}'],
    match: /\.(tf|ya?ml|json|template)$/i,
    detect: ['*.tf', 'template.yaml', 'template.yml', 'serverless.yml', 'Chart.yaml', 'kustomization.yaml'],
    sources: [SCHEDULES]
  }
]
