import type { VvpostApi } from './ipc'

/**
 * Paridade entre o CLI e o app (decisão do Victor, 07/12: o core é um só, sem comportamentos distintos). Todo comando do
 * `vvpost` tem o caminho na interface (os métodos da ponte que a tela chama) ou o porquê de ficar no terminal. O
 * `test/cli-app-paridade.test.ts` falha quando um comando novo do CLI não entra aqui, quando um método some da ponte e
 * quando nenhuma tela o chama. A paridade com o MCP fica em `CLI_MCP_PARITY` (src/main/mcp/cli-tool.ts).
 */
export const CLI_APP_PARITY: Record<string, { app: readonly (keyof VvpostApi)[] } | { terminal: string }> = {
  run: { app: ['runScenarios', 'runFlow'] },
  report: { app: ['exportRunReport'] },
  list: { app: ['getConnectorCatalog'] },
  projects: { app: ['switchProject'] },
  'projects new': { app: ['createWorkspaceProject'] },
  git: { app: ['projectGit'] },
  migrate: { app: ['migrateProject', 'migrateProjectObk'] },
  doctor: { app: ['checkReadiness'] },
  validate: { app: ['getConnectorRegistry', 'lintWorkspace'] },
  lint: { app: ['lintWorkspace'] },
  export: { app: ['previewExport', 'saveExport', 'saveArchiveExport'] },
  import: { app: ['previewPostmanImport', 'previewUrlImport', 'previewArchiveImport', 'previewSpecReimport'] },
  docs: { app: ['generateDocs'] },
  'docs init': { app: ['saveDocsProject'] },
  'docs templates': { app: ['applyDocsTemplate'] },
  // Os tipos dos plugins entram no menu de modelos do editor ("Dos plugins"): o modelo é a página com o type: do tipo.
  'docs types': { app: ['applyDocsTemplate'] },
  'docs agents': { app: ['connectCodeRepo'] },
  'docs skills': { app: ['connectCodeRepo'] },
  'docs export': { app: ['publishPrepare', 'publishApply'] },
  'docs coverage': { app: ['backendOverview'] },
  'docs asyncapi': { app: ['backendExportAsyncApi'] },
  'docs files': { app: ['docsFiles'] },
  'docs translated': { app: ['translateDocsFile'] },
  schema: { app: ['readSharedSchema', 'saveSharedSchema'] },
  sync: { app: ['previewSpecReimport', 'syncCode', 'markCodeSynced'] },
  call: { app: ['sendRequest'] },
  search: { app: ['searchDocs'] },
  certify: { app: ['certification', 'certify'] },
  db: { app: ['exportDatabaseQuery', 'refreshDatabaseSchema'] },
  backend: { app: ['backendOverview', 'backendApply', 'backendImportAsyncApi'] },
  guard: { app: ['installCommitHook'] },
  webhooks: { app: ['setWebhookServer', 'listWebhookEvents'] },
  mock: { app: ['setMockServer'] },
  connect: { app: ['connectCodeRepo'] },
  secrets: { app: ['saveSecrets', 'replaceSecret'] },
  'secrets gen': { app: ['generateSecret'] },
  'secrets engine-token': {
    terminal: 'o token do contêiner vai para o .env do VVBuilder na máquina; o app liga o Secret Engine com ele sem mostrá-lo'
  },
  login: { app: ['signIn'] },
  plugin: { terminal: 'keygen, sign, pack e verify são de quem publica plugin; instalar e confiar numa chave ficam na aba Extensões' },
  release: { terminal: 'confere o instalador baixado antes de instalar o app, quando ele ainda não roda na máquina' }
}
