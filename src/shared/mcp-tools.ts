/**
 * As ferramentas do servidor MCP como o módulo MCP & IA mostra (docs/mcp.md). Um teste confere
 * esta lista com a que o servidor anuncia em tools/list, para a tela não ficar para trás.
 */
export const MCP_TOOL_SUMMARIES: readonly [name: string, what: string][] = [
  ['list_projects', 'Projetos do workspace e o Compartilhado, para escolher onde as outras ferramentas trabalham'],
  ['create_project', 'Cria um projeto no workspace (idempotente)'],
  ['get_api_catalog', 'Conectores com a herança resolvida, endpoints, ambientes e fluxos'],
  ['execute_dry_run', 'Roda cenários ou um endpoint pela herança e pela auth, sem gravar nada'],
  ['execute_flow', 'Roda um fluxo do workspace e devolve cada nó, sem gravar nada'],
  ['validate_body', 'Confere um corpo com o bodySchema do endpoint'],
  ['install_agent_rules', 'Grava no AGENTS.md (e no CLAUDE.md, que o importa) a regra de manter o VVPost em dia'],
  ['check_readiness', 'O que impede o projeto de rodar, por ambiente e de uma vez: segredo sem valor, variável, URL, API fora do ar'],
  ['get_schema', 'O JSON Schema v1 de cada tipo de arquivo'],
  ['get_source', 'Um conector, ambiente, fluxo, doc ou seção de página como está no arquivo'],
  ['edit_project', 'Lote atômico de mudanças no projeto, com dryRun'],
  ['import_postman', 'Converte uma coleção do Postman em operações do projeto'],
  ['export_project', 'Pacote do VVPost, coleção do Postman, OpenAPI ou .vvpost.zip, sem nenhum valor de segredo'],
  ['import_bundle', 'Importa um pacote pelo mesmo plano da revisão do app, ou um .vvpost.zip como projeto novo'],
  ['import_openapi', 'Importa ou reimporta uma spec OpenAPI ou Swagger no catálogo'],
  ['sync_openapi', 'Sincroniza com a spec OpenAPI do código e relata o drift e o que quebra'],
  ['sync_code', 'Depois de mudar o código: troca nas páginas o nome que mudou e devolve só o que sobrou, pelo diff do Git'],
  ['import_collection', 'Importa Insomnia, Bruno, HAR ou WSDL pela mesma revisão'],
  ['generate_docs', 'Documentação rica em Markdown do projeto, conector, endpoint ou request'],
  ['get_docs_project', 'O documento do projeto, o modelo e as páginas em docs/'],
  ['save_docs_project', 'Grava o documento do projeto e o modelo (vvpost.docs.json)'],
  ['write_docs_page', 'Grava uma página .md, um diagrama .mmd ou um bloco vivo .html em docs/'],
  ['fix_diagrams', 'Corrige os diagramas de arquitetura que divergem do catálogo (elemento que falta, que sobrou, relações)'],
  ['save_docs_template', 'Salva um modelo de documentação do projeto'],
  ['search_docs', 'Busca por relevância nas seções das páginas e nos objetos do catálogo, com o mapa do que está ligado'],
  ['find_references', 'Onde um nome aparece: páginas, documento e campos de fluxos e conectores'],
  ['replace_references', 'Troca um nome em todo o projeto num lote: chaves e textos do catálogo e páginas'],
  ['export_docs', 'Grava a documentação em PDF (com o modelo, o logo e os diagramas), Markdown ou site HTML'],
  ['backend_contract', 'Contrato do backend em lote (init, sync, migrate) e o projeto em JSON passado para .obk, como o terminal'],
  ['vvpost_cli', 'O mesmo comando do terminal no processo do MCP, para o que não tem ferramenta própria (cobertura, validate, guard, docs files...)'],
  ['generate_data', 'Massa de um campo pelo schema: variações de borda marcadas válidas ou não'],
  ['lint_project', 'Regras de estilo e erros comuns do projeto (ruleset do time ou vvpost:recommended), com code e hint'],
  ['get_brand', 'Tokens da marca (cores, fontes, espaçamentos) numa linha por token, antes de mexer no frontend'],
  ['query_database', 'Consulta o banco de um conector com a senha do cofre: só leitura por padrão, escrita só com plano'],
  ['search_plugins', 'Busca plugins nas fontes ligadas do catálogo (Comunidade e índices privados); só a pessoa instala'],
  ['install_plugins', 'Instala uma lista de plugins (o VVBuilder e as CLIs de agente) com a confirmação da pessoa no app; fora dele, o comando'],
  ['list_webhook_events', 'Eventos recebidos pelo servidor de webhooks'],
  ['get_webhook_event', 'Um evento inteiro, sanitizado'],
  ['project_git', 'O Git de cada projeto e o conector Git do GitHub: status, init, list, create, clone, link e setup do workspace num formato'],
  ['enviar_arquivo', 'Recebe um arquivo em partes base64 (até 50 MiB), para o iniciar_projeto'],
  ['iniciar_projeto', 'Cria o projeto com Git e os arquivos de contexto em contexto/ (o .zip extraído) e faz o commit']
]

/**
 * Perfis do --tools: o servidor anuncia só as ferramentas do perfil. A definição de cada ferramenta
 * vai em todo turno do agente (nas CLIs que não adiam as do MCP, com o schema inteiro), e um passo
 * que só lê ou só mexe no contrato usa poucas delas. `tudo` (o padrão) anuncia todas.
 */
export const MCP_TOOL_PROFILES = {
  leitura: ['list_projects', 'get_api_catalog', 'get_source', 'search_docs', 'find_references', 'get_schema', 'generate_docs', 'get_docs_project', 'lint_project', 'get_brand'],
  contrato: [
    'list_projects',
    'check_readiness',
    'get_api_catalog',
    'get_source',
    'search_docs',
    'find_references',
    'replace_references',
    'edit_project',
    'execute_dry_run',
    'execute_flow',
    'validate_body',
    'generate_data',
    'sync_openapi',
    'get_schema',
    'lint_project',
    'get_docs_project',
    'write_docs_page',
    'fix_diagrams',
    'export_docs',
    'get_brand',
    'query_database'
  ],
  docs: [
    'list_projects',
    'get_api_catalog',
    'get_source',
    'search_docs',
    'find_references',
    'replace_references',
    'edit_project',
    'generate_docs',
    'get_docs_project',
    'save_docs_project',
    'write_docs_page',
    'fix_diagrams',
    'save_docs_template',
    'export_docs',
    'lint_project',
    'sync_code',
    'backend_contract',
    'get_brand'
  ]
} as const satisfies Record<string, readonly string[]>

export type McpToolProfile = keyof typeof MCP_TOOL_PROFILES

/** Ferramentas que só o servidor do app (barra de status) anuncia, porque dependem dele: fora da lista do mcp.js. */
export const MCP_APP_ONLY_TOOLS: readonly (readonly [string, string])[] = [
  ['app_settings', 'Configurações do app (histórico, servidores de mock e de webhooks): lê e muda']
]

/**
 * Os perfis de agente do MCP (--profile, ou --orchestrator, --worker e --full), pelo papel de quem conecta (plano do chat
 * central): o orquestrador (a central) fica com a gestão do projeto, do VVPost e do VVBuilder (as ferramentas dos
 * plugins entram), com as definições adiadas; o worker fica com a tarefa: até 10 ferramentas e instruções operacionais
 * curtas; o full é o servidor inteiro, como sem perfil. `lean` anuncia essas enxutas (a primeira frase e os tipos), com as
 * ops comuns nas instruções: o edit_project ia de 4.490 para 528 caracteres, e o prefixo do worker de 8.217 para 3.854 (o
 * do orquestrador, de 7.501 para 3.539; o servidor inteiro tem 9.948). `alwaysLoad` carrega todas as do perfil de início:
 * no worker, mesmo enxuto, ia a 13.824, então fica desligado (as quatro de sempre continuam carregadas) até o benchmark
 * dizer que as buscas economizadas pagam o prefixo. Um perfil por sessão: trocar no meio invalida o cache do prompt.
 */
/**
 * Os cortes do Claude Code (code.claude.com/docs/en/mcp, desde a 2.1.296): as instruções do servidor e a descrição de
 * ferramenta carregada de início param em 4.096 caracteres, a de ferramenta achada pela busca em 16.384, e a busca só
 * compara a parte dentro do corte menor. O que passa some sem aviso; test/mcp-cortes.test.ts confere cada perfil.
 */
export const MCP_UPFRONT_CUT = 4096
export const MCP_SEARCH_CUT = 16384

export const MCP_AGENT_PROFILES = {
  orchestrator: {
    tools: [
      'list_projects',
      'create_project',
      'project_git',
      'check_readiness',
      'get_api_catalog',
      'get_source',
      'search_docs',
      'get_docs_project',
      'save_docs_project',
      'write_docs_page',
      'edit_project',
      'lint_project',
      'export_docs',
      'search_plugins',
      'install_plugins',
      'app_settings',
      'plugins'
    ],
    alwaysLoad: false,
    lean: ['edit_project']
  },
  worker: {
    tools: ['get_api_catalog', 'get_source', 'search_docs', 'check_readiness', 'edit_project', 'execute_dry_run', 'execute_flow', 'lint_project', 'backend_contract', 'sync_code'],
    alwaysLoad: false,
    lean: ['edit_project', 'sync_code']
  },
  full: { tools: null, alwaysLoad: false, lean: [] }
} as const satisfies Record<string, { tools: readonly string[] | null; alwaysLoad: boolean; lean: readonly string[] }>

export type McpAgentProfile = keyof typeof MCP_AGENT_PROFILES

/** O nome do perfil, em inglês ou em português (orquestrador, completo, tudo); null quando não é um perfil. */
export function agentProfileName(name: string | null | undefined): McpAgentProfile | null {
  const n = (name ?? '').trim().toLowerCase()
  const alias: Record<string, McpAgentProfile> = { orquestrador: 'orchestrator', orchestrator: 'orchestrator', central: 'orchestrator', worker: 'worker', full: 'full', completo: 'full', tudo: 'full' }
  return alias[n] ?? null
}

/**
 * As regras do --tools com curingas e negação (o worker do VVBuilder manda as do esteira.yaml): nomes exatos (e os dos
 * perfis), padrões que só se resolvem contra a lista de agora (as ferramentas dos plugins mudam com os plugins ligados)
 * e o que sai. A negação vence a permissão.
 */
export interface ToolRules {
  /** Nomes exatos e os dos perfis; "plugins" vale todas as dos plugins. */
  names: ReadonlySet<string>
  /** `*` ou `tudo`: todas, menos as negadas. */
  all: boolean
  /** Curingas (`vvbuilder_*`, `*_docs*`) e `plugin:<id>/*` ou `plugin:<id>/<comando>`. */
  allow: readonly string[]
  /** O que vem com `-` na frente: nomes, curingas, `plugin:` e "plugins". */
  deny: readonly string[]
}

/** O que o casamento precisa de uma ferramenta: o nome e, se ela vem de um plugin, o id dele e o comando. */
export interface ToolIdentity {
  name: string
  plugin?: { id: string; command: string }
}

const TOOL_NAME = /^[a-z0-9_]+$/
const TOOL_GLOB = /^[a-z0-9_*]+$/
const PLUGIN_PATTERN = /^plugin:([a-z0-9-]+)\/([a-z0-9_*-]+)$/

/** Curinga para expressão: só `*` é especial (qualquer trecho, inclusive vazio); o resto vale literal. */
const escapeRegex = (text: string) => text.replace(/[.+?^$()|[\]{}\\]/g, '\\$&')
const globRegex = (pattern: string) => new RegExp(`^${pattern.split('*').map(escapeRegex).join('.*')}$`)

/**
 * Um padrão do --tools casa com a ferramenta? `plugin:<id>/<comando>` olha o id do plugin que contribui a ferramenta e o
 * comando (com - ou _, como no manifesto ou no nome da ferramenta), não o nome: o nome usa o namespace do plugin.
 */
export function toolPatternMatches(pattern: string, tool: ToolIdentity): boolean {
  if (pattern === '*') return true
  if (pattern === 'plugins') return !!tool.plugin
  const plugin = PLUGIN_PATTERN.exec(pattern)
  if (plugin) return !!tool.plugin && tool.plugin.id === plugin[1] && globRegex(plugin[2]!.replaceAll('-', '_')).test(tool.plugin.command.replaceAll('-', '_'))
  return pattern.includes('*') ? globRegex(pattern).test(tool.name) : pattern === tool.name
}

/** A ferramenta entra pelas regras? Negada não entra, mesmo que um perfil, um nome ou um curinga a traga. */
export function toolSelected(rules: ToolRules, tool: ToolIdentity): boolean {
  if (rules.deny.some((p) => toolPatternMatches(p, tool))) return false
  return rules.all || rules.names.has(tool.name) || (rules.names.has('plugins') && !!tool.plugin) || rules.allow.some((p) => toolPatternMatches(p, tool))
}

/**
 * O que o --tools pede: perfis e nomes de ferramentas, separados por vírgula (`contrato,get_brand`), e também curingas
 * (`*`, `vvbuilder_*`), `plugin:<id>/*` e `plugin:<id>/<comando>`, e itens com `-` na frente (`-install_plugins`), que
 * tiram e vencem a permissão. `tudo` (ou `*`) vale todas. Um nome exato que não é perfil nem ferramenta volta em
 * `unknown`; um curinga que não casa com nada não é erro, e negar um nome que não existe também não (o worker nega
 * ferramentas do app, como app_settings, que o mcp.js não tem). Sem curinga nem negação, `tools` é o conjunto de
 * sempre (null: todas) e `rules` não vem; com eles, o servidor confere cada ferramenta por `rules` (toolSelected).
 */
export function resolveToolSelection(spec: string, known: readonly string[]): { tools: Set<string> | null; unknown: string[]; rules?: ToolRules } {
  const tools = new Set<string>()
  const unknown: string[] = []
  const allow: string[] = []
  const deny: string[] = []
  let all = false
  for (const raw of spec.split(',').map((s) => s.trim()).filter(Boolean)) {
    const negated = raw.startsWith('-')
    const item = negated ? raw.slice(1).trim() : raw
    const take = (name: string) => {
      if (negated) deny.push(name)
      else tools.add(name)
    }
    if (item === 'tudo' || item === '*') {
      if (negated) deny.push('*')
      else all = true
    } else if (item in MCP_TOOL_PROFILES) MCP_TOOL_PROFILES[item as McpToolProfile].forEach(take)
    // As ferramentas dos plugins ligados (contributes.commands) mudam com os plugins: o servidor resolve "plugins".
    else if (item === 'plugins') take(item)
    else if (PLUGIN_PATTERN.test(item) || (item.includes('*') && TOOL_GLOB.test(item))) (negated ? deny : allow).push(item)
    else if (negated && TOOL_NAME.test(item)) deny.push(item)
    else if (!negated && known.includes(item)) tools.add(item)
    else unknown.push(raw)
  }
  // Com tudo, um nome que o servidor não conhece não pede nada a mais (como antes: "tudo" ignorava o resto).
  const missing = all ? unknown.filter((u) => u.startsWith('-') || !TOOL_NAME.test(u)) : unknown
  if (!allow.length && !deny.length) return { tools: all ? null : tools, unknown: missing }
  return { tools: all ? null : tools, unknown: missing, rules: { names: tools, all, allow, deny } }
}

/**
 * Termos em inglês no fim da descrição de algumas ferramentas, para a busca de ferramentas adiadas: o Codex acha a
 * ferramenta por BM25 em inglês (nome, título, descrição), e as descrições são em português. Só os termos que o nome
 * da ferramenta não traz; cada um custa caracteres do tools/list.
 */
export const MCP_SEARCH_TERMS: Partial<Record<string, string>> = {
  get_api_catalog: 'API catalog, connectors, environments',
  execute_dry_run: 'call API, HTTP request, run tests, scenarios, credentials vault',
  execute_flow: 'run workflow, API test',
  query_database: 'SQL, Postgres, run database query, credentials vault',
  check_readiness: 'health check, preflight, doctor, missing secrets',
  edit_project: 'edit API contract, endpoint, schema, scenario, test, docs',
  find_references: 'search, where used',
  replace_references: 'rename field, search and replace',
  generate_docs: 'documentation, API reference',
  write_docs_page: 'write documentation page, markdown, diagram',
  fix_diagrams: 'architecture diagram, C4, mermaid',
  export_docs: 'export documentation, PDF, site',
  get_brand: 'design tokens, colors, fonts, theme, frontend',
  lint_project: 'lint, validate, style rules',
  sync_openapi: 'OpenAPI drift, breaking changes, spec',
  install_agent_rules: 'AGENTS.md, CLAUDE.md, agent rules'
}
