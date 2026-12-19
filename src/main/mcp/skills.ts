// Skills over MCP (extensão io.modelcontextprotocol/skills, SEP-2640): o servidor publica, junto com as
// ferramentas, os passo a passos de uso no formato Agent Skills. Cada arquivo de uma skill é um resource
// skill://<nome>/<arquivo>, lido pelo resources/read; skills/list e skills/get devolvem o manifesto com o
// SHA-256 e o tamanho de cada arquivo, que o cliente confere antes de carregar a skill.
// Spec: https://skills.extensions.modelcontextprotocol.io/specification/beta/skills

import { createHash } from 'node:crypto'

export const SKILLS_EXTENSION = 'io.modelcontextprotocol/skills'
/** O que o servidor anuncia em capabilities.extensions: lê diretórios (resources/directory/read). */
export const SKILLS_CAPABILITY = { directoryRead: true } as const

const SCHEME = 'skill://'
/** O conteúdo só muda com a versão do servidor: o cliente pode guardar o manifesto por 1 hora. */
const SKILLS_TTL_MS = 3_600_000

interface SkillSource {
  name: string
  description: string
  /** O corpo do SKILL.md, depois do frontmatter. */
  body: string
  /** Arquivos de apoio, pelo caminho relativo à raiz da skill. */
  files?: () => Promise<Record<string, string>>
  /**
   * Receita de uma família de tarefa: vai também para .claude/skills do repositório (install_agent_rules), onde o
   * Claude Code lista só o nome e a descrição e carrega o corpo quando a tarefa bate. Curta (até 1.500 caracteres):
   * diz a ordem das chamadas e o que não fazer, para o agente não explorar.
   */
  recipe?: true
}

export interface SkillResource {
  uri: string
  digest: string
  size: number
}

export interface SkillEntry {
  uri: string
  frontmatter: { name: string; description: string; [key: string]: unknown }
  resources: SkillResource[]
}

interface SkillFile {
  uri: string
  mimeType: string
  bytes: Buffer
}

interface BuiltSkill {
  entry: SkillEntry
  files: SkillFile[]
}

const TOOLS_FIRST =
  'Use as ferramentas do servidor MCP do VVPost que publicou esta skill. Leia junto (get_api_catalog { view: "ob" }, get_source { ids }) ' +
  'e grave direto, sem dryRun: edit_project e write_docs_page validam, gravam tudo ou nada e devolvem o resultado conferido. ' +
  'Fluxos, conectores, ambientes e schemas mudam só por essas ferramentas, nunca editando o arquivo (.obk ou JSON) no disco (veja a skill editar-fluxos-e-conectores).'

const CREDENTIALS =
  'Credenciais: nunca peça nem escreva valores; use {{VAR}} de variável secreta, e a auth sai do cofre do VVPost.'

/**
 * A linha das receitas que diz quais ferramentas a tarefa usa. Vale em qualquer agente: sem o nome de ferramenta de
 * busca de um cliente só; quem carrega definições sob demanda carrega estas de uma vez.
 */
const tools = (...names: string[]) =>
  `Ferramentas: ${names.join(', ')}. Chame direto nas formas abaixo (argumento errado: o erro traz o formato); se o seu agente carrega definições sob demanda, carregue estas de uma vez.`

const SOURCES: readonly SkillSource[] = [
  {
    name: 'criar-servico',
    recipe: true,
    description:
      'Cria uma API nova a partir de uma descrição, código primeiro: o código e os testes, e o catálogo e a página derivados do código numa chamada. Use quando a API ainda não existe e não há spec nem coleção para importar.',
    body: `# Criar um serviço novo (código primeiro)

${tools('sync_code')}

1. Escreva o código e os testes e rode os testes. **Não escreva spec OpenAPI** nem suba a API para o VVPost: ele sobe sozinho.
2. **Uma** chamada: \`sync_code { create: { connector: "<id>", requests: { "POST /<recurso>": { body: { ... } } } } }\`.
   As rotas do código viram endpoints com a URL do ambiente, a API sobe (\`npm start\`, numa porta livre) e a resposta de cada rota
   vira exemplo e cenário; os erros que cada handler devolve viram exemplos; a página-fonte ganha a seção que cita os endpoints,
   os códigos de erro e a configuração. Em \`requests\`, só o corpo (ou a query) sem o qual a rota não dá certo: o POST que cria.
   Se a resposta disser que não achou rota no código, repita a chamada com **todas** as rotas em \`requests\` (\`{}\` na que não pede corpo).
3. Sem \`pending\`, terminou. Regra de negócio que o código não mostra no nome (fuso, sobreposição, padrão): uma
   \`sync_code { ops: [{ op: "writePage", file, edits: [{ find, replace }] }] }\` na mesma página.
4. Não importe spec, não releia o catálogo e não rode os cenários de novo para conferir: a resposta do create já é o resultado.
`
  },
  {
    name: 'montar-projeto',
    recipe: true,
    description:
      'Monta o projeto do VVPost a partir de specs OpenAPI ou coleção do Postman que já existem em arquivo: importa, escreve os testes de contrato e a página. Use quando há spec ou coleção para importar (API nova sem spec: criar-servico).',
    body: `# Montar o projeto a partir das specs

${tools('import_openapi', 'import_postman', 'edit_project', 'execute_dry_run', 'write_docs_page')}

1. **Não leia as specs nem a coleção antes**: o import lê. \`import_openapi { locations: ["../entrada/a.yaml", ...], detach: true, apply: true, derive: "<ambiente>" }\`
   numa chamada só (\`detach\`: o projeto não depende da pasta de entrada). Postman: \`import_postman { collection: "../entrada/x.json", apply: true, derive: "<ambiente>" }\`.
2. O ambiente já existe: deixe a base \`{{VAR}}\` e a auth do ambiente; não escreva host nem chave.
3. \`derive\` já gravou os cenários que a spec permite afirmar e passam (\`derived.written\`). Escreva só os \`derived.gaps\` (e veja \`failed\`):
   **um** \`edit_project\` com um \`upsertScenario\` por caso (formato na resposta do import; não chame \`get_schema\`).
   Caso de sucesso: status e \`{ target: "body", operator: "matchesExample" }\` (pega campo renomeado e formato de item de lista);
   exemplo sem schema (Postman): \`matchesSchema\` com o formato do corpo salvo, como o derive faz.
   Caso de erro: status e o código do erro. O endpoint com auth já tem o \`$sem-credencial\`.
4. Rode todos de uma vez: \`execute_dry_run { connectorId, environmentIds }\`. Só as falhas vêm detalhadas; corrija só elas.
5. Página: \`write_docs_page\` com \`{{> endpoint <conector>/<endpoint>}}\` no lugar de copiar a API. Leia o código só para regra de negócio.
6. Não chame \`export_docs\` (só com \`stalePdf\`) nem \`list_projects\`.
7. Não mexa no código da aplicação (nem em comentário): o setup é só documentação e testes.
`
  },
  {
    name: 'renomear-integracao',
    recipe: true,
    description:
      'Renomeia um serviço ou integração no projeto do VVPost (conector, variáveis, hosts, páginas) e no código. Use quando uma API muda de nome.',
    body: `# Renomear uma integração

${tools('edit_project')}

1. **Uma** op: \`edit_project { ops: [{ op: "rename", from: "<Nome antigo>", to: "<Nome novo>" }] }\`, sem \`dryRun\` e sem
   \`find_references\` antes. Ela muda o id do conector, as variáveis (o valor da secreta vai junto no cofre) e o nome em
   todas as caixas (TransNorte, transnorte, TRANSNORTE) nos fluxos, schemas e páginas.
2. No mesmo lote, o que não é só o nome: \`writePage { file, edits }\` para a nota "antiga X". O host com o nome
   (api.transnorte → api.nortelog) já vai junto; a resposta mostra o novo em \`renamed[].connector.baseUrl\`, e só o que
   for diferente disso (outro domínio, outra versão) pede \`patchConnector\` ou \`setVariable\`. O host novo pede revisão da pessoa: é esperado.
3. A resposta traz em \`renamed[].codeCommand\` um comando pronto (sed e git mv, caminhos da raiz do repositório): rode-o como está,
   da raiz, e depois só os testes. Sem ele (muitos arquivos), \`renamed[].inCode\` lista onde trocar.
4. Não releia o catálogo nem rode grep depois: a resposta da escrita já diz o que mudou, e \`note\` confirma quando o nome
   antigo sumiu do projeto (\`nearMisses\` só lista o que ficou).
`
  },
  {
    name: 'deprecar-endpoint',
    recipe: true,
    description:
      'Marca um endpoint como obsoleto no VVPost (data de desligamento, substituto, headers) junto com o código. Use quando um endpoint vai sair do ar.',
    body: `# Deprecar um endpoint

${tools('edit_project')}

1. Um \`edit_project\` só: \`deprecateEndpoint { connectorId, endpointId, sunset: "AAAA-MM-DD", successor }\` (marca, grava o dia
   e o substituto nos campos \`sunset\` e \`successor\`, e põe os headers \`Deprecation\`, \`Sunset\` e \`Link\` nos exemplos de sucesso), um cenário conferindo os headers
   (\`upsertScenario { connectorId, endpointId, scenario: { id, name, assertions: [{ target: "headers.Sunset", operator: "exists" }] } }\`) e \`writePage { file, edits }\` nas páginas que falam do endpoint sem a diretiva \`{{> endpoint}}\`.
   A diretiva \`{{> endpoint}}\` já mostra quando sai e para onde migrar, e \`{{> deprecations}}\` lista todos os obsoletos: não escreva o prazo à mão.
2. Código e testes do repositório no mesmo trabalho.
`
  },
  {
    name: 'mudar-autenticacao',
    recipe: true,
    description: 'Troca a autenticação de uma API no VVPost (chave por Bearer, header novo) junto com o código. Use quando a auth de uma API muda.',
    body: `# Mudar a autenticação

${tools('edit_project')}

1. Um \`edit_project\` só: \`patchConnector { id, set: { config: { auth } } }\` com a auth nova (credencial por \`{{VARIAVEL}}\`), \`renameVariable { from, to }\` ou
   \`setVariable\` da credencial (só o nome; o valor fica no cofre), um \`upsertExample { connectorId, endpointId, example: { id, name, status: 401, body } }\` com o erro de quem
   chega sem credencial em **cada** endpoint que exige auth, e \`writePage { file, edits }\` nas páginas que citam a auth antiga.
2. Código e testes do repositório no mesmo trabalho.
`
  },
  {
    name: 'testar-com-massa',
    recipe: true,
    description:
      'Testa um endpoint do VVPost com uma massa de dados (lista de CEPs, CPFs, payloads) numa chamada só e relata o que diverge. Use quando houver muitos casos do mesmo endpoint.',
    body: `# Testar com uma massa de dados

${tools('execute_dry_run', 'generate_data', 'edit_project')}

1. Nunca um cenário ou uma chamada por linha. **Uma** \`execute_dry_run { connectorId, environmentIds, request: { endpointId, overrides }, data }\`:
   \`data\` é a lista de linhas ou o caminho de um CSV/JSON do projeto, e cada coluna entra em \`{{coluna}}\` nos overrides e nas asserções.
2. A expectativa por linha vem da regra ou de uma coluna (\`esperado\`), nunca do que a API respondeu.
3. \`where\` com \`select\` traz só as linhas que divergem; o resumo agrupa as falhas.
4. Para guardar como teste: **um** cenário com \`data\` (a lista ou o CSV), \`{{coluna}}\` nos overrides e \`expected: "{{esperado}}"\`,
   em vez de um cenário por caso. O \`execute_dry_run\` dele devolve em \`tables\` a contagem e só as linhas que divergem.
5. Sem massa pronta: \`generate_data { connectorId, endpointId, field, expect: { valid, invalid }, file }\` gera as bordas pelo schema.
`
  },
  {
    name: 'atualizar-docs-com-o-codigo',
    description:
      'Atualiza o catálogo e a documentação do VVPost no mesmo trabalho em que o código de uma API muda (rota, DTO, regra, conector). Use sempre que mudar uma API documentada no VVPost.',
    body: `# Atualizar a documentação junto com o código

${TOOLS_FIRST}

1. Spec gerada pelo código, ou código já mudado à mão: mude o código e os testes e, no fim, um \`sync_code\` faz o resto
   num passo: roda o comando que regenera a spec (\`source.command\` do conector), aplica a spec no catálogo, troca o campo
   renomeado nos fluxos, exemplos e páginas e o nome que mudou no código nas páginas e diagramas, e devolve em \`pending\`
   só o que falta, com arquivo e linha (\`beside\`: a linha da página que cita o vizinho). O que você já sabe que muda nas
   páginas e nos schemas vai na mesma chamada, em \`ops\` (\`writePage\` com \`edits\`, \`setSchemaField\`), e o pendente
   também: \`sync_code { ops }\` grava e confere. Sem \`pending\`, terminou: não regenere a spec nem confira de novo.
   Com o pendente resolvido e o código commitado, \`sync_code { done: true }\` marca a documentação em dia.
2. Spec escrita à mão: \`find_references { terms }\` diz em \`exact\` onde cada termo aparece no catálogo e nas páginas.
   Conector com spec sem comando: regere a spec (o build do projeto) e rode \`sync_openapi { apply: true }\`; trate os \`breaks\`.
3. O resto do contrato é um \`edit_project\` só: \`replaceReferences\` (escolha o \`in\` pelo que o \`find_references\` disse;
   campo renomeado: \`code: true\` (ou \`code: [arquivos]\`) troca no código, nos testes e no README na mesma chamada; comece por ela, sem trocar antes à mão),
   \`setSchemaField { fillExamples: true }\` e \`writePage { file, edits }\` nas páginas de \`docs/\` que descrevem o que mudou.
4. Rota ou regra nova ganha cenário no fluxo do endpoint; resposta ou header que mudou ganha asserção (\`headers.Content-Type\`, \`status\`).
   Com \`review.runAgainstCode\` na resposta, rode os cenários contra a API antes de terminar:
   \`execute_dry_run { connectorId, environmentIds, startApi: true }\` sobe o \`npm start\` numa porta livre, roda e para (o teste unitário não passa pelo servidor HTTP).
   Com \`waitingReview\` (auth ou destino mudou), não rode nem suba a API à mão: os cenários esperam a revisão da pessoa.
   Cada item de \`runAgainstCode.untested\` (resposta que mudou sem cenário) ganha antes um \`upsertScenario\` que provoca essa resposta, com \`matchesExample\` (o \`Content-Type\` e o schema do exemplo).
   Com \`review.breaking\` (quebra desde a última tag que nenhuma página registra), ponha \`{{> changes <tag>}}\` na página da versão.
   O \`startApi\` aponta as dependências que o código lê do ambiente (\`process.env.X_URL\`) para o mock do VVPost, com os exemplos delas. Nas páginas, cite em vez de copiar: \`{{> endpoint <conector>/<endpoint>}}\`,
   \`{{> connector <id>}}\`, \`{{> map}}\`, \`{{> flows}}\`, e \`{{> codemap <pasta>}}\` para o mapa do código (a cópia no AGENTS.md
   leva \`<!-- vvpost:codemap <pasta> -->\` acima das linhas; o achado \`doc-code-map\` traz a linha certa).
   Tabela, chave de configuração, fila, job ou permissão do código: cite \`table:<nome>\`, \`config:<chave>\`, \`queue:<nome>\`, \`job:<classe>\`, \`permission:<código>\`, do banco \`column:<tabela>.<coluna>\` em código inline (\`{{> facts <tipo>}}\` lista todos); o achado \`doc-fact-copied\` traz a citação.
   Requisito: uma página com \`type: requirement\` e \`id\` no cabeçalho; o cenário, o caso de fluxo ou o fluxo que o confere leva \`requirements: ["<id>"]\`, e outra página cita com \`{{> req <id>}}\` (achados \`doc-req-unproven\` e \`doc-req-missing\`).
   Índice de ADRs, requisitos ou serviços: \`{{> pages type=<tipo> [status=a|b] [sort=-date]}}\` monta a tabela pelo cabeçalho das páginas, em vez de uma lista escrita à mão.
   Página que herda de um modelo (\`extends:\`) escreve as seções que ele exige (\`requires:\` no cabeçalho do modelo); o achado \`doc-template-unfilled\` aponta a que ficou com o texto do modelo.
   Decisão: uma página por ADR com \`type: adr\`, \`status\`, \`supersedes\` (a substituída ganha \`status: superseded\`) e \`affects: connector:x, table:y\` (achados \`doc-supersedes\` e \`doc-affects-missing\`).
   Mudança grande pedida antes do código: uma página \`type: proposal\` com \`status: proposed\` e o \`affects:\` do que vai mudar (\`route:GET /x\`, \`table:y\`, \`connector:z\`); no \`sync_code\`, a pendência prevista traz a proposta, e o achado \`doc-proposal-done\` pede \`status: feita\` no fim.
   Frontend (tela, CSS, tema): use os tokens da marca do projeto, não cores escritas à mão; achados \`brand-*\` ou \`tokens-*\` se corrigem junto.
   Versão nova com quebra de contrato: a nota sai do catálogo com \`{{> changes <tag de antes>}}\` numa página (ex.: \`docs/mudancas.md\`),
   e o texto à mão fica só para o porquê e o como migrar.
5. Com \`documentErrors\` ou \`lint\` na resposta, corrija na mesma mudança (diretiva quebrada; C4 ou ADR velho com \`fix_diagrams { apply: true }\` ou o Mermaid do \`hint\`).
   Com \`stalePdf\`, rode \`export_docs\`; sem ele, não exporte. Para conferir o PDF, \`export_docs { pages: "1-3" }\`
   (ou o título da seção) devolve as páginas como imagem no tamanho real; \`as: ["text"]\` só o texto. Nunca abra no navegador.
   Com \`staleTranslations\`, atualize cada tradução: \`write_docs_page { file: <página nativa>, lang, edits }\`.
6. Com a pessoa editando no app, mande \`expect {caminho: versão}\`; com \`CONFLICT\` nada foi gravado: releia e repita.

Não crie arquivos .md soltos: a documentação mora no documento do projeto (veja a skill documentar-projeto).
`
  },
  {
    name: 'chamar-api',
    description:
      'Chama uma API do catálogo do VVPost pelo execute_dry_run, com a credencial do cofre, em vez de curl ou script. Use para testar um endpoint, conferir uma resposta ou rodar um cenário.',
    body: `# Chamar uma API do catálogo

Nunca use curl, fetch ou um script para chamar uma API que está no VVPost: a credencial só existe no cofre, e
o VVPost a aplica sem que ela passe pela conversa.

1. Ache o endpoint: \`get_api_catalog { view: "ob" }\` (o contrato no Open Backend: ids de conectores e endpoints, rotas, campos e ambientes).
2. Antes do primeiro disparo, ou quando um disparo falhar sem motivo claro, \`check_readiness\` diz o que impede de rodar
   (variável sem valor, ambiente sem URL, auth incompleta), por ambiente e de uma vez. Para um teste, passe
   \`{ connectorId, endpointId }\` ou \`{ flowId }\`: só o que ele usa conta, como quando a pessoa roda no app.
3. Dispare com \`execute_dry_run { connectorId, environmentIds, request: { endpointId, overrides, select } }\`.
   Use \`select\` para trazer só os campos da resposta que interessam.
   Conta (quantos, soma, média, por grupo): \`aggregate: { from: "pedidos[]", filter: { status: "cancelado" }, groupBy, sum: ["total"] }\`.
   O VVPost faz a conta sobre a resposta inteira, sem você somar de cabeça; no lote, soma as páginas.
   Várias chamadas ou uma massa de dados: **uma** chamada em lote, nunca uma por item. \`requests: [...]\` junta
   endpoints; \`data\` (lista de objetos ou CSV/JSON do projeto) roda uma vez por linha, com as colunas em \`{{coluna}}\`;
   \`concurrency\` e \`stopOnFailure\` controlam o ritmo. Volta um resumo (totais, status, falhas agrupadas). Para achar
   algo na massa, \`where\` (asserções sobre cada resposta) com \`select\`: vêm só as execuções que batem, com esses campos.
   O \`where\` vê a resposta mascarada: campo de segredo ou dado pessoal não filtra pelo valor.
4. Cenário salvo: \`execute_flow\`.
5. Recusa com \`BLOCKED\` vem da política (ambiente protegido, método não permitido, revisão no console): diga à pessoa
   o motivo da resposta em vez de contornar.

${CREDENTIALS}
`
  },
  {
    name: 'editar-fluxos-e-conectores',
    description:
      'Cria e muda fluxos, nós, arestas, casos, dependências, conectores, endpoints, cenários, ambientes e variáveis do VVPost pelo edit_project, sem tocar nos arquivos do projeto (JSON ou .obk). Use sempre que for mexer num desses.',
    body: `# Editar fluxos e conectores pelo MCP

Os arquivos do projeto (\`*.flow.obk\`, \`*.connector.obk\`, os ambientes e \`schemas/\`) são do VVPost.
**Nunca os edite no disco** (editor, \`sed\`, script, a ferramenta de escrever arquivo do agente), mesmo que pareça mais
rápido: a edição à mão pula a validação do schema e da herança, a revisão de auth e de código que a pessoa faz no
app, o histórico e a regra de não escrever credencial. O app acusa o arquivo editado por fora.

1. Leia o que vai mudar: \`get_source { kind: "flow", id }\` (ou \`connector\`, \`environment\`, \`schema\`).
2. Grave com \`edit_project\`, uma op por mudança, tudo num lote só:
   - fluxo: \`patchFlow { id, set }\` (nome, descrição, extends, defaults, hints), \`upsertFlowNode { flowId, node, after? }\`,
     \`deleteFlowNode { flowId, nodeId }\`, \`setFlowEdges { flowId, edges }\`, \`upsertFlowCase\`, \`setFlowDependsOn\`;
     \`upsertFlow\` só para criar um fluxo ou trocar o arquivo inteiro;
   - conector: \`patchConnector\`, \`upsertEndpoint\`, \`upsertScenario\`, \`setBodyField\`, \`setQueryParam\` (parâmetro de query), \`upsertExample\`;
   - ambiente: \`upsertEnvironment\`, \`setVariable\` (\`secret: true\` para credencial).
3. O formato de uma peça está no \`get_schema\` (ex.: \`{ name: "flow", part: "requestNode" }\`).
4. Com a pessoa editando no app, mande \`expect {caminho: versão}\`; com \`CONFLICT\` nada foi gravado: releia e repita.
5. Se nenhuma op faz o que precisa, pare e diga à pessoa o que falta, em vez de editar o arquivo.

${CREDENTIALS} O valor de um segredo a pessoa grava no app; chave que o próprio projeto define (assinatura, token interno,
senha de dev, nunca credencial de terceiro) o VVPost gera sem mostrar: \`vvpost secrets gen <amb> <VAR>\`, também pelo vvpost_cli.
`
  },
  {
    name: 'documentar-projeto',
    description:
      'Escreve a documentação do projeto inteiro no VVPost (visão geral, arquitetura, guias e a referência das APIs) num documento só, no padrão de um modelo. Use quando pedirem para documentar o sistema ou criar a documentação.',
    body: `# Documentar o projeto no VVPost

Use as ferramentas de documentação do VVPost (get_docs_project, save_docs_project, write_docs_page, generate_docs)
e não crie arquivos .md soltos fora delas. O guia completo (arquivos, diretivas, diagramas e modelos) está em
[references/guia.md](references/guia.md).

Para um painel interativo no Explorador, siga apenas este caminho:
- Leia get_docs_project (artifacts e artifactGuide) e confira IDs reais no catálogo. Para editar, leia
  get_source { kind: "page", id: "docs/artifacts/painel.html" }.
- Use write_docs_page com o HTML em markdown e o mesmo file. Declare as fontes em vvpost-sources.
  Renderize window.vvpost.data após autorização. Nunca inclua segredos ou faça chamadas de rede no HTML.
- Não abra worker nem crie um documento só para hospedar um artefato. Informe o caminho no Explorador.

Para documentação e C4, use o VVPost diretamente:

1. Chame \`get_docs_project\` e \`get_api_catalog\` para entender o que já existe.
2. Sem documento ainda (\`source\` null), comece de um modelo: \`save_docs_project { template: "builtin:api-guide" }\`
   (ou \`builtin:c4\`, \`builtin:arc42\`, \`builtin:diataxis\`, builtin:gdd para jogos ou builtin:frontend para interfaces, conforme o foco que a pessoa pediu).
3. Escreva as páginas de nível de projeto com \`write_docs_page\` (ex.: docs/visao-geral.md, docs/arquitetura.md,
   docs/guias/<tema>.md), a partir do código e do catálogo.
4. No documento-fonte, junte as páginas com \`{{> include docs/<pagina>.md}}\` e cite o que vem do projeto com
   \`{{> map}}\`, \`{{> connector <id>}}\`, \`{{> endpoint <conector>/<endpoint>}}\`, \`{{> flows}}\` e \`{{> reference}}\`,
   em vez de copiar detalhes à mão.
5. Grave com \`save_docs_project\`, corrija os diagnósticos e confira com \`generate_docs\` sem argumentos.

Para documentar um conector só, use a skill documentar-conector.
`,
    files: async () => ({ 'references/guia.md': (await import('@vvpost/core/docs')).docsAgentGuide() })
  },
  {
    name: 'documentar-conector',
    description:
      'Escreve a documentação de um conector do VVPost e dos seus endpoints (propósito, regras, erros, exemplos) e a liga ao documento do projeto. Use quando um conector ou endpoint estiver sem descrição.',
    body: `# Documentar um conector

1. \`generate_docs { connector: "<id>" }\` mostra o que já está documentado e o que falta (endpoints sem descrição,
   sem exemplos, sem cenários). Os ids estão no \`get_api_catalog\`.
2. Escreva a documentação do conector e de cada endpoint (propósito, regras de negócio, erros, exemplos) com
   \`edit_project\` no documento do conector (\`writeDoc\`: <conector>.connector.vvpost.md, ou <base>.flow.vvpost.md
   num fluxo-base), uma seção \`{#endpointId}\` por endpoint. O formato está no \`get_source\` e no \`get_schema\`.
3. Erro com causa conhecida (saldo, cadastro, limite em outro sistema) vira dica viva: a causa e o que fazer numa
   seção da doc (uma tabela com o status ou o código na linha basta) e, no endpoint ou no fluxo,
   \`hints: [{ doc: "docs/<pagina>.md#<ancora>" }]\` (formato: \`get_schema { name: "connector", part: "hint" }\`).
   Sem \`when\`, a linha da tabela que cita o erro é achada sozinha. Status interno no corpo de um 200
   (statusCode, messageCode): uma dica por campo com \`field: "body.statusCode"\`. A execução que casa mostra a dica.
4. Garanta que o documento do projeto (\`get_docs_project\`) traga o conector com \`{{> connector <id>}}\`; se não
   trouxer, acrescente com \`save_docs_project\`.
5. Confira com \`generate_docs { connector: "<id>" }\` e com \`generate_docs\` sem argumentos.
`
  },
  {
    name: 'aplicar-modelo-de-docs',
    description:
      'Reorganiza o documento do projeto do VVPost num modelo de metodologia (C4, arc42, Diátaxis, ADR, GDD, frontend) ou num modelo do projeto, sem perder o conteúdo já escrito. Use quando pedirem para seguir uma metodologia de documentação.',
    body: `# Aplicar um modelo de documentação

Os modelos disponíveis (metodologias e os do projeto) estão no resource \`vvpost://docs/modelos\`. Para jogos use builtin:gdd, para telas e componentes builtin:frontend. Cite seções por include com #id e parâmetros JSON por value. Sem pedido
específico, use \`builtin:c4\`.

1. Chame \`get_docs_project\` e guarde o \`source\` atual e as páginas em docs/.
2. Veja o resultado do modelo com \`save_docs_project { template: "<id>", dryRun: true }\`.
3. Leve o conteúdo já escrito para as seções do modelo: texto de projeto vira páginas com \`write_docs_page\`
   incluídas com \`{{> include}}\`, e o que vem do projeto continua por diretivas. Não perca conteúdo.
4. No C4, use os diagramas montados: \`{{> c4}}\` (contexto, do catálogo), \`{{> c4 containers}}\` (do compose, dos
   Dockerfiles e dos fatos do código) e \`{{> c4 components <pasta>}}\` (as áreas da pasta do código). Escreva à mão
   (C4Context, C4Container) só o que o código não diz: pessoas, fronteiras de time, sistemas sem conector.
5. Grave com \`save_docs_project { template: "<id>", source }\`, corrija os diagnósticos e confira com \`generate_docs\`.
`
  }
]

/** As receitas, como o .claude/skills do repositório as guarda: uma pasta por skill, com o SKILL.md. */
export function recipeFiles(): Record<string, string> {
  return Object.fromEntries(SOURCES.filter((s) => s.recipe).map((s) => [`vvpost-${s.name}/SKILL.md`, skillMd({ ...s, name: `vvpost-${s.name}` })]))
}

/** Grava as receitas em <repo>/.claude/skills (o Claude Code lista nome e descrição e carrega o corpo quando a tarefa bate). */
export async function installRecipes(repo: string, options: { dryRun?: boolean } = {}): Promise<{ dir: string; written: string[] }> {
  const [{ mkdir, readFile, writeFile }, { dirname, join }] = await Promise.all([import('node:fs/promises'), import('node:path')])
  const dir = join(repo, '.claude', 'skills')
  const written: string[] = []
  for (const [path, text] of Object.entries(recipeFiles())) {
    const file = join(dir, path)
    if ((await readFile(file, 'utf8').catch(() => null)) === text) continue
    written.push(path)
    if (options.dryRun) continue
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, text)
  }
  return { dir, written }
}

const mimeOf = (path: string) => (path.endsWith('.md') ? 'text/markdown' : path.endsWith('.json') ? 'application/json' : 'text/plain')
const sha256 = (bytes: Buffer) => `sha256:${createHash('sha256').update(bytes).digest('hex')}`

/** O frontmatter YAML: só name e description, com aspas de JSON (que o YAML lê igual). */
const skillMd = (s: SkillSource) => `---\nname: ${s.name}\ndescription: ${JSON.stringify(s.description)}\n---\n\n${s.body}`

async function build(s: SkillSource): Promise<BuiltSkill> {
  const root = `${SCHEME}${s.name}`
  const extra = (await s.files?.()) ?? {}
  const files: SkillFile[] = [
    { uri: `${root}/SKILL.md`, mimeType: 'text/markdown', bytes: Buffer.from(skillMd(s), 'utf8') },
    ...Object.entries(extra).map(([path, text]) => ({ uri: `${root}/${path}`, mimeType: mimeOf(path), bytes: Buffer.from(text, 'utf8') }))
  ]
  return {
    entry: {
      uri: `${root}/SKILL.md`,
      frontmatter: { name: s.name, description: s.description },
      resources: files.map((f) => ({ uri: f.uri, digest: sha256(f.bytes), size: f.bytes.length }))
    },
    files
  }
}

export interface SkillCatalog {
  list(): Promise<SkillEntry[]>
  /** A entrada da skill cujo SKILL.md está em uri; null se não houver. */
  get(uri: string): Promise<SkillEntry | null>
  /** Um arquivo de skill para o resources/read; null se a uri não for de skill. */
  read(uri: string): Promise<{ uri: string; mimeType: string; text: string } | null>
  /** Os filhos diretos de um diretório de skill (resources/directory/read); null se não for diretório. */
  directory(uri: string): Promise<{ uri: string; name: string; mimeType: string }[] | null>
  ttlMs: number
}

/** O catálogo de skills do servidor. O conteúdo é montado uma vez, na primeira consulta. */
export function createSkillCatalog(sources: readonly SkillSource[] = SOURCES): SkillCatalog {
  let built: Promise<BuiltSkill[]> | null = null
  const all = () => (built ??= Promise.all(sources.map(build)))
  const files = async () => (await all()).flatMap((s) => s.files)
  return {
    ttlMs: SKILLS_TTL_MS,
    list: async () => (await all()).map((s) => s.entry),
    get: async (uri) => (await all()).find((s) => s.entry.uri === uri)?.entry ?? null,
    async read(uri) {
      const file = (await files()).find((f) => f.uri === uri)
      return file ? { uri: file.uri, mimeType: file.mimeType, text: file.bytes.toString('utf8') } : null
    },
    async directory(uri) {
      if (!uri.startsWith(SCHEME) || uri.endsWith('/')) return null
      const prefix = `${uri}/`
      const children = new Map<string, { uri: string; name: string; mimeType: string }>()
      for (const f of await files()) {
        if (!f.uri.startsWith(prefix)) continue
        const [name, ...rest] = f.uri.slice(prefix.length).split('/')
        const child = `${prefix}${name}`
        if (!children.has(child)) children.set(child, { uri: child, name: name!, mimeType: rest.length ? 'inode/directory' : f.mimeType })
      }
      return children.size ? [...children.values()].sort((a, b) => a.uri.localeCompare(b.uri)) : null
    }
  }
}
