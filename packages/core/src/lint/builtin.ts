import { t } from '../i18n'
/**
 * Os rulesets embutidos, no mesmo formato do arquivo do time. `vvpost:recommended` olha o workspace
 * (conectores, endpoints, cenários, ambientes, fluxos e páginas de docs/); `spectral:oas` é um
 * recorte das regras de OpenAPI do Spectral, aplicado à spec que o VVPost exporta. A lista com a
 * explicação de cada regra está em docs/lint.md.
 */

const ENDPOINTS = '$.connectors[*].endpoints[*]'
const NAMED = ['$.connectors[*]', ENDPOINTS, `${ENDPOINTS}.scenarios[*]`, '$.flows[*]', '$.environments[*]']

// Funções, não constantes: as mensagens saem no idioma em uso quando o ruleset é lido.
const vvpostRules = () => ({
  // --- Estilo e padronização ---
  'connector-description': {
    description: t('Conector com descrição'),
    message: t('conector sem descrição'),
    hint: t('Escreva em "description" para que serve o conector: é o começo da documentação dele.'),
    severity: 'warn',
    given: '$.connectors[*]',
    then: { field: 'description', function: 'truthy' }
  },
  'endpoint-description': {
    description: t('Endpoint com descrição'),
    message: t('endpoint sem descrição'),
    hint: t('Escreva em "description" o que o endpoint faz e quando usar; a documentação e o agente partem dela.'),
    severity: 'warn',
    given: ENDPOINTS,
    then: { field: 'description', function: 'truthy' }
  },
  'path-kebab-case': {
    description: t('Caminho em minúsculas, com hífen entre as palavras'),
    message: t('caminho {{value}} fora do kebab-case'),
    hint: t('Use minúsculas e hífen nos trechos fixos do caminho (/pedidos-pendentes); os parâmetros ficam em {nome}.', { nome: `{${t('nome')}}` }),
    severity: 'warn',
    given: `${ENDPOINTS}.path`,
    then: { function: 'pattern', functionOptions: { match: '^(\\/([a-z0-9][a-z0-9.~-]*|\\{[^{}/]+\\}|\\{\\{[^{}/]+\\}\\}|:[A-Za-z_]\\w*))*\\/?(\\?.*)?$' } }
  },
  'path-no-trailing-slash': {
    description: t('Caminho sem barra no fim'),
    message: t('caminho {{value}} termina com /'),
    hint: t('Tire a barra do fim: /pedidos e /pedidos/ viram rotas diferentes em muitos servidores.'),
    severity: 'warn',
    given: `${ENDPOINTS}.path`,
    then: { function: 'pattern', functionOptions: { notMatch: '.+\\/$' } }
  },
  'path-no-query-string': {
    description: t('Query fora do caminho'),
    message: t('caminho {{value}} com query string'),
    hint: t('Passe os parâmetros de query em "query" do endpoint, não no caminho.'),
    severity: 'warn',
    given: `${ENDPOINTS}.path`,
    then: { function: 'pattern', functionOptions: { notMatch: '\\?' } }
  },
  'path-params-camel-case': {
    description: t('Parâmetros do caminho em camelCase'),
    message: t('parâmetro do caminho {{value}} fora do camelCase'),
    hint: t('Escreva os parâmetros como {pedidoId}. Ligue a regra no ruleset do time se for a convenção.', { pedidoId: `{${t('pedidoId')}}` }),
    severity: 'info',
    recommended: false,
    given: `${ENDPOINTS}.path`,
    then: { function: 'pattern', functionOptions: { notMatch: '(^|\\/)\\{(?![a-z][a-zA-Z0-9]*\\})(?!\\{)[^{}\\/]+\\}(?=\\/|$)' } }
  },
  'name-capitalized': {
    description: t('Nome começando com maiúscula'),
    message: t('nome {{value}} começa com minúscula'),
    hint: t('Comece o nome com maiúscula: é o título na documentação e no catálogo.'),
    severity: 'info',
    recommended: false,
    given: NAMED,
    then: { field: 'name', function: 'pattern', functionOptions: { match: '/^[\\p{Lu}\\p{N}{]/u' } }
  },
  'flow-description': {
    description: t('Fluxo com descrição'),
    message: t('fluxo sem descrição'),
    hint: t('Diga em "description" o processo que o fluxo cobre; ele aparece no mapa da documentação.'),
    severity: 'info',
    given: '$.flows[*]',
    then: { field: 'description', function: 'truthy' }
  },
  // --- Erros comuns ---
  'endpoint-example': {
    description: t('Endpoint com resposta de exemplo'),
    message: t('endpoint sem resposta de exemplo'),
    hint: t('Salve uma resposta de exemplo (examples): a documentação mostra, o mock serve e o matchesExample confere.'),
    severity: 'warn',
    given: `$.connectors[*].endpoints[?(!@.plugin)]`,
    then: [
      { field: 'examples', function: 'truthy' },
      { field: 'examples', function: 'length', functionOptions: { min: 1 } }
    ]
  },
  'endpoint-success-example': {
    description: t('Exemplo de sucesso entre as respostas de exemplo'),
    message: t('nenhuma resposta de exemplo com status 2xx'),
    hint: t('Inclua o exemplo da resposta de sucesso: é o que o mock devolve por padrão.'),
    severity: 'info',
    given: `$.connectors[*].endpoints[?(!@.plugin)]`,
    then: { field: 'examples', function: 'schema', functionOptions: { schema: { type: 'array', contains: { type: 'object', properties: { status: { minimum: 200, maximum: 299 } } } } } }
  },
  'endpoint-scenario': {
    description: t('Endpoint com cenário de teste'),
    message: t('endpoint sem cenário de teste'),
    hint: t('Crie ao menos um cenário com asserções: é o que o vvpost run roda no CI.'),
    severity: 'warn',
    given: ENDPOINTS,
    then: [
      { field: 'scenarios', function: 'truthy' },
      { field: 'scenarios', function: 'length', functionOptions: { min: 1 } }
    ]
  },
  'endpoint-requires-auth': {
    description: t('Endpoint que diz se exige autenticação'),
    message: t('endpoint sem requiresAuth'),
    hint: t('Marque "requiresAuth": true se ele exige credencial, ou false se é público: o vvpost run confere que sem credencial ele dá 401/403, ou que funciona. A importação da OpenAPI preenche pelo security da operação.'),
    severity: 'info',
    given: `$.connectors[*].endpoints[?(!@.plugin)]`,
    then: { field: 'requiresAuth', function: 'defined' }
  },
  'scenario-status-assertion': {
    description: t('Cenário que confere o status'),
    message: t('cenário sem asserção de status'),
    hint: t('Acrescente uma asserção com target "status": sem ela, um 500 com corpo parecido passa.'),
    severity: 'info',
    given: `${ENDPOINTS}.scenarios[*]`,
    then: { field: 'assertions', function: 'schema', functionOptions: { schema: { type: 'array', contains: { type: 'object', properties: { target: { const: 'status' } }, required: ['target'] } } } }
  },
  'example-schema': {
    description: t('Resposta de exemplo com schema'),
    message: t('resposta de exemplo sem schema'),
    hint: t('Defina o "schema" do exemplo: a documentação mostra os campos e o vvpost validate confere o exemplo com ele.'),
    severity: 'warn',
    given: `${ENDPOINTS}.examples[?(@.body !== undefined && @.body !== null && @.body !== '')]`,
    then: { field: 'schema', function: 'truthy' }
  },
  'secret-not-marked': {
    description: t('Variável com nome de credencial marcada como segredo'),
    message: t('variável com nome de credencial sem isSecret'),
    hint: t('Marque "isSecret": true para o valor ir ao cofre e sair dos exports e do Git.'),
    severity: 'warn',
    given: '$.environments[*].variables[?(@property.match(/(secret|senha|password|passwd|token|api[-_]?key|private[-_]?key|credential)$/i))]',
    then: { field: 'isSecret', function: 'truthy' }
  },
  'connector-auth-consistent': {
    description: t('Endpoints do conector usando a mesma auth'),
    message: '{{error}}',
    severity: 'warn',
    given: '$.auth[*]',
    then: { function: 'authConsistency' }
  },
  'doc-references-endpoint': {
    description: t('Página de documentação ligada ao catálogo'),
    message: t('a página não cita nenhum endpoint'),
    hint: t('Ligue a página ao que ela explica: {{> endpoint <conector>/<endpoint>}}, {{> connector <id>}} ou o id <conector>/<endpoint> no texto.'),
    severity: 'info',
    given: '$.docs[*]',
    then: { field: 'references.endpoints', function: 'length', functionOptions: { min: 1 } }
  },
  // --- Documentação de arquitetura que ficou velha ($.drift, docs/documentation.md) ---
  ...drift('c4-binding-unknown', t('Anotação do C4 ligada a algo que existe'), 'error'),
  ...drift('c4-connector-missing', t('Conector do projeto num diagrama C4'), 'warn'),
  ...drift('c4-flow-missing', t('Fluxo no diagrama C4 que pede todos (cover flows)'), 'warn'),
  ...drift('c4-relation-missing', t('Relação no C4 entre o fluxo e os conectores que ele chama'), 'warn'),
  ...drift('c4-relation-stale', t('Relação no C4 que o fluxo não faz mais'), 'info'),
  ...drift('c4-syntax', t('Macro do C4 com os parênteses fechados'), 'error'),
  ...drift('c4-relation-unknown-element', t('Relação do C4 entre elementos declarados'), 'error'),
  ...drift('c4-element-ambiguous', t('Elemento do C4 com nome de um só item do catálogo'), 'hint'),
  ...drift('doc-unknown-reference', t('Citação no texto de conector, endpoint ou fluxo que existe'), 'error'),
  ...drift('doc-image-missing', t('Imagem citada numa página que existe na pasta'), 'error'),
  ...drift('code-route-undocumented', t('Rota HTTP do código descrita por um endpoint do catálogo'), 'warn'),
  ...drift('code-route-missing', t('Endpoint do conector desta API com rota no código'), 'warn'),
  ...drift('code-call-undocumented', t('Chamada HTTP do código para fora descrita por um conector'), 'info'),
  ...drift('backend-invalid', t('Contrato do backend (vvpost.backend.json) válido: JSON, esquema e attributes do tipo'), 'error'),
  ...drift('backend-stale', t('Objeto do contrato que veio do código (origin: extracted) e que o código ainda tem'), 'error'),
  ...drift('backend-drift', t('Atributo do contrato gravado do código (origin: extracted) igual ao que o código diz'), 'warn'),
  ...drift('backend-undeclared', t('Com strict: true, objeto do código declarado no contrato'), 'warn'),
  ...drift('backend-link-missing', t('Ligação (links) de um objeto do contrato com um objeto que existe'), 'warn'),
  ...drift('code-integration-uncataloged', t('Integração HTTP do código (cliente tipado ou host escrito) com um conector no catálogo'), 'info'),
  ...drift('code-flag-unread', t('Feature flag da configuração que o código ainda lê'), 'warn'),
  ...drift('code-metric-missing', t('Métrica do serviço consultada por um alerta ou dashboard que o código emite'), 'warn'),
  ...drift('code-vvcloud-no-otel', t('App no VVCloud com o SDK do OpenTelemetry para os sinais das rotas'), 'warn'),
  ...drift('code-queue-unpaired', t('Fila com quem publica e quem consome no código (e a da IaC usada)'), 'warn'),
  ...drift('code-publish-unconsumed', t('Canal em que o código publica com consumidor ou recurso da IaC no repositório'), 'info'),
  ...drift('code-route-unprotected', t('Rota que exige login ou política, ou descrita como pública (requiresAuth: false)'), 'warn'),
  ...drift('code-route-auth-mismatch', t('requiresAuth do endpoint igual ao que a rota exige no código'), 'warn'),
  ...drift('code-error-uncataloged', t('Código de erro do código num exemplo de resposta do catálogo ou numa página'), 'warn'),
  ...drift('doc-code-map', t('Cópia do mapa do código (<!-- vvpost:codemap pasta -->) com as áreas e os arquivos que o código tem'), 'warn'),
  ...drift('doc-fact-missing', t('Citação de fato do backend (`table:x`, `config:x`, `queue:x`...) que o código ainda tem'), 'error'),
  ...drift('doc-fact-copied', t('Nome de tabela, chave, fila, job ou permissão citado (`table:x`) em vez de escrito à mão'), 'info'),
  ...drift('db-table-missing', t('Tabela mapeada no código que o banco tem (pelo schema guardado em databases/)'), 'warn'),
  ...drift('db-column-drift', t('Coluna do modelo do EF Core (snapshot das migrations) que o banco tem, com o mesmo tipo'), 'warn'),
  ...drift('db-snapshot-stale', t('Schema guardado do banco em dia com a migration mais nova do código'), 'warn'),
  ...drift('db-table-unmapped', t('Tabela do banco com entidade no código'), 'info'),
  ...drift('doc-req-unproven', t('Requisito (página com `type: requirement`) provado por um cenário ou fluxo (`requirements: [id]`)'), 'warn'),
  ...drift('doc-req-missing', t('Citação de requisito ({{> req id}} ou `requirements` de um teste) com um id que existe e é único'), 'error'),
  ...drift('doc-proposal-pending', t('Proposta aberta (`type: proposal`) com o que o afeta: prevê já no projeto'), 'info'),
  ...drift('doc-proposal-done', t('Proposta aceita com tudo o que previu feito, marcada como feita'), 'info'),
  ...drift('doc-supersedes', t('Página substituída (`supersedes:` em outra) com o status que diz isso'), 'warn'),
  ...drift('doc-supersedes-missing', t('Página que substitui outra (`supersedes:`) com um id ou caminho que existe'), 'error'),
  ...drift('doc-affects-missing', t('O que a página diz afetar (`affects:` no cabeçalho) existe no catálogo e no código'), 'error'),
  ...drift('doc-template-unfilled', t('Seção que a página-base exige (`requires:` no cabeçalho dela) reescrita na página que herda'), 'warn'),
  ...drift('doc-type-unknown', t('Tipo de página de plugin (`type:`) que um plugin ligado traz, e um só (com dois, `type: <plugin>/<id>`)'), 'warn'),
  ...drift('doc-type-figures', t('As figuras que o tipo de documento do plugin pede ({{> figura vista=...}}), na página do tipo'), 'warn'),
  ...drift('doc-widget-network', t('Bloco vivo (```widget ou docs/widgets/*.html) sem nada buscado na rede: a CSP do bloco corta CDN, fetch e imagem de fora'), 'warn'),
  ...drift('doc-syntax-deprecated', t('Sintaxe da documentação em inglês (diretivas, argumentos e chaves do cabeçalho), sem a forma antiga em português'), 'warn'),
  ...drift('doc-extends-orphan', t('Seção que sobrescreve uma seção que existe na página-base (extends)'), 'warn'),
  ...drift('doc-extends-broken', t('Página-base (extends:) que existe e não fecha um ciclo'), 'error'),
  ...drift('hint-doc-missing', t('Dica (hints) que aponta para uma página e uma seção que existem em docs/'), 'error'),
  ...drift('doc-translation-stale', t('Tradução (pagina.<idioma>.md) em dia com a página nativa'), 'warn'),
  ...drift('doc-translation-orphan', t('Tradução com a página nativa ao lado'), 'warn'),
  ...drift('doc-page-outside', t('Página de docs/ que entra no documento do projeto ou no vvpost.publish.json'), 'warn'),
  ...drift('doc-certified-changed', t('Página, endpoint ou cenário certificado por uma pessoa (vvpost certify) igual ao que ela revisou'), 'warn'),
  ...drift('doc-certified-missing', t('Item certificado (vvpost.certified.json) que ainda existe no projeto'), 'warn'),
  ...drift('doc-stale-since-change', t('Página de arquitetura revisada depois da última mudança estrutural do que ela mostra'), 'info'),
  ...drift('doc-code-pending', t('Documentação em dia com o que mudou no código desde o último sync (vvpost sync)'), 'warn'),
  // --- Perfis de execução (.vvpost/profiles.json, docs/tests.md) ---
  ...drift('profile-stale-reference', t('Perfil de execução citando ambiente, conector, fluxo, tag, teste ou massa que existe'), 'error'),
  ...drift('profile-selects-nothing', t('Perfil de execução que escolhe ao menos um teste'), 'warn'),
  // --- Marca e produto: tokens e o código do frontend ($.brand, docs/brand.md) ---
  ...brand('tokens-invalid', t('Arquivo de tokens no formato DTCG, com alias que resolvem e tipos válidos'), 'error'),
  ...brand('tokens-contrast', t('Par de cores de $extensions.vvpost.contrast com o contraste mínimo em cada modo'), 'error'),
  ...brand('brand-code-drift', t('Tema no código (variável CSS ou createTheme) com o valor do token mapeado em $extensions.vvpost.code'), 'error'),
  ...brand('brand-hardcoded-color', t('Cor da marca usada pelo token, não escrita à mão'), 'warn'),
  ...brand('brand-unknown-color', t('Cor no código que é da marca'), 'warn'),
  ...brand('brand-font', t('Fonte no código que está nos tokens da marca'), 'warn'),
  ...brand('brand-spacing', t('Espaçamento (margin, padding, gap) na escala dos tokens da marca'), 'warn')
})

/** Regra que reporta um tipo de achado da marca; a mensagem e o hint vêm do item. */
function brand(code: string, description: string, severity: string): Record<string, unknown> {
  return { [code]: { description, severity, given: `$.brand[?(@.code == '${code}')]`, then: { function: 'drift' } } }
}

/** Regra que reporta um tipo de item de drift; a mensagem e o hint vêm do item. */
function drift(code: string, description: string, severity: string): Record<string, unknown> {
  return { [code]: { description, severity, given: `$.drift[?(@.code == '${code}')]`, then: { function: 'drift' } } }
}

const OPERATIONS = '$.paths[*][get,put,post,delete,options,head,patch,trace]'

/** Recorte das regras recomendadas do spectral:oas (mesmos nomes), para a spec exportada. */
const oasRules = () => ({
  'info-contact': {
    description: 'Info object must have "contact" object.', // i18n-ignore: o texto do Spectral
    message: t('a spec não tem info.contact'),
    severity: 'warn',
    given: '$.info',
    then: { field: 'contact', function: 'truthy' }
  },
  'info-description': {
    description: 'Info "description" must be present and non-empty string.', // i18n-ignore: o texto do Spectral
    message: t('a spec não tem info.description'),
    hint: t('A descrição da spec sai da descrição do pacote ou do conector raiz.'),
    severity: 'warn',
    given: '$.info',
    then: { field: 'description', function: 'truthy' }
  },
  'oas3-api-servers': {
    description: t('OpenAPI "servers" must be present and non-empty array.'),
    message: t('a spec saiu sem servers'),
    hint: t('Defina a URL base (baseUrl) no conector raiz.'),
    severity: 'warn',
    given: '$',
    then: [
      { field: 'servers', function: 'truthy' },
      { field: 'servers', function: 'length', functionOptions: { min: 1 } }
    ]
  },
  'openapi-tags': {
    description: t('OpenAPI object must have non-empty "tags" array.'),
    message: t('a spec não tem tags'),
    severity: 'warn',
    recommended: false,
    given: '$',
    then: [{ field: 'tags', function: 'truthy' }]
  },
  'tag-description': {
    description: 'Tag object must have "description".', // i18n-ignore: o texto do Spectral
    message: t('tag sem descrição'),
    hint: t('A tag é o conector: escreva a descrição dele.'),
    severity: 'warn',
    given: '$.tags[*]',
    then: { field: 'description', function: 'truthy' }
  },
  'operation-description': {
    description: 'Operation "description" must be present and non-empty string.', // i18n-ignore: o texto do Spectral
    message: t('operação sem descrição'),
    severity: 'warn',
    given: OPERATIONS,
    then: { field: 'description', function: 'truthy' }
  },
  'operation-operationId': {
    description: 'Operation must have "operationId".', // i18n-ignore: o texto do Spectral
    message: t('operação sem operationId'),
    severity: 'warn',
    given: OPERATIONS,
    then: { field: 'operationId', function: 'truthy' }
  },
  'operation-success-response': {
    description: 'Operation must have at least one "2xx" or "3xx" response.', // i18n-ignore: o texto do Spectral
    message: t('operação sem resposta 2xx ou 3xx'),
    hint: t('As respostas da spec saem das respostas de exemplo do endpoint: salve a de sucesso.'),
    severity: 'warn',
    given: OPERATIONS,
    then: { field: 'responses', function: 'oasOpSuccessResponse' }
  },
  'operation-tags': {
    description: 'Operation must have non-empty "tags" array.', // i18n-ignore: o texto do Spectral
    message: t('operação sem tag'),
    severity: 'warn',
    recommended: false,
    given: OPERATIONS,
    then: { field: 'tags', function: 'truthy' }
  },
  'path-params': {
    description: 'Path parameters must be defined and valid.', // i18n-ignore: o texto do Spectral
    message: '{{error}}',
    hint: t('Os parâmetros de caminho saem das variáveis {nome} do path do endpoint; dois endpoints no mesmo caminho precisam usar o mesmo nome de variável.', { nome: `{${t('nome')}}` }),
    severity: 'error',
    given: '$.paths',
    then: { function: 'oasPathParam' }
  },
  'operation-parameters': {
    description: 'Operation parameters are unique and non-repeating.', // i18n-ignore: o texto do Spectral
    message: '{{error}}',
    hint: t('Os parâmetros vêm da query e dos headers do endpoint e do conector: deixe cada nome uma vez só.'),
    severity: 'warn',
    given: `${OPERATIONS}.parameters`,
    then: { function: 'oasOpParams' }
  },
  'path-keys-no-trailing-slash': {
    description: 'Path must not end with slash.', // i18n-ignore: o texto do Spectral
    message: t('caminho {{property}} termina com /'),
    severity: 'warn',
    given: '$.paths',
    then: { field: '@key', function: 'pattern', functionOptions: { notMatch: '.+\\/$' } }
  },
  'no-script-tags-in-markdown': {
    description: 'Markdown descriptions must not have "<script>" tags.', // i18n-ignore: o texto do Spectral
    message: t('descrição com <script>'),
    severity: 'warn',
    given: '$..description',
    then: { function: 'pattern', functionOptions: { notMatch: '<script' } }
  },
  'no-eval-in-markdown': {
    description: 'Markdown descriptions must not have "eval(".', // i18n-ignore: o texto do Spectral
    message: t('descrição com eval('),
    severity: 'warn',
    given: '$..description',
    then: { function: 'pattern', functionOptions: { notMatch: 'eval\\(' } }
  },
  'duplicated-entry-in-enum': {
    description: 'Enum values must not have duplicate entry.', // i18n-ignore: o texto do Spectral
    message: t('enum com valor repetido'),
    severity: 'warn',
    given: '$..enum',
    then: { function: 'uniqueItems' }
  }
})

export const BUILTIN_RULESETS: Record<string, Record<string, unknown>> = {
  get 'vvpost:recommended'() {
    return { formats: ['vvpost'], rules: vvpostRules() }
  },
  'vvpost:all': { extends: [['vvpost:recommended', 'all']] },
  get 'spectral:oas'() {
    return { formats: ['oas3'], rules: oasRules() }
  }
}
