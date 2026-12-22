import { gitCommand, projectsNewCommand } from './git'
import { spawn } from 'node:child_process'
import { usePluginExtractors } from './plugin-extractors'
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { resolveConnector } from '@vvpost/core/connectors/resolve'
import { enclosingProjectDir, projectDir, projectLayout } from '@vvpost/core/projects'
import { plainFlows } from '@vvpost/core/flows/workspace'
import { dataFormatOf, parseDataFile } from '@vvpost/core/scenarios/data'
import { compileFilter, TestFilterError, type TestFilter } from '@vvpost/core/scenarios/filter'
import { defaultUserDataDir, pluginLocations } from '@vvpost/core/paths'
import { createCoreSession, type CoreSession, type CoreSessionOptions } from '@vvpost/core/session'
import type { SharedConnector } from '@vvpost/core/connectors/shared'
import { createSecretSanitizer, type SecretSanitizer } from '@vvpost/core/sanitizer'
import type { PiiMasker } from '@vvpost/core/pii'
import type { HttpClientConfig } from '@vvpost/core/http/dispatcher'
import { CookieJar, type StoredCookie } from '@vvpost/core/http/cookies'
import type { ArchiveSummary, DocScope, ImportConflictMode } from '@shared/ipc'
import { exportAs, ExportError, type ExportFormat } from '../bundle/export'
import { prepareSources, prepareSpecReimport, previewImport, writeImport, type ImportSource } from '../importers'
import { fetchImportUrl, isUrl, readImportFile } from '../importers/source'
import { prettyReport } from './reporters'
import { describeFilter, gitInfo, reportCommand, writeReports } from './report'
import { BaselineError, baselineFromFile, baselineFromHistory, compareWith, comparisonText, regressionExitCode } from './compare'
import type { RunReportMeta } from '@vvpost/core/report'
import { exitCode, runWorkspace, summarize, UsageError, type CliRunResult } from './run'
import { lazyWebhookServer, serveWebhooks } from './webhooks'
import { pluginCommand } from './plugin'
import { pluginNamespaceCommand } from './plugin-commands'
import { serveMock } from './mock'
import { readCatalogFile } from './catalog'
import { searchCommand } from './search'
import { docsCoverageCommand } from './docs-coverage'
import { certifyCommand } from './certify'
import { backendCommand } from './backend'
import { docsAsyncApiCommand } from './docs-asyncapi'
import { schemaCommand, schemaHelp } from './schema'
import { secretsCommand, secretsHelp } from './vault-command'
import { secretsGenCommand } from './secrets-gen'
import { releaseCommand } from './release'
import { secretsEngineTokenCommand } from './secrets-engine-token'
import { loginCommand, loginHelp } from './login'
import { inLocale, mainHelpEn } from './help-en'
import { t, withLocale } from '../i18n'
import { resolveLocale, type Locale } from '@shared/locale'
import { syncCommand } from './sync'
import { callCommand, workspaceFor } from './call'
import { dbCommand } from './db'
import { docsExportCommand, DOCS_EXPORT_HELP_OPTIONS } from './docs-export'
import { docsFilesCommand, docsTranslatedCommand } from './docs-files'
import { lintCommand, LINT_HELP_OPTIONS, LINT_LEVELS, type LintLevel } from './lint'
import { applyCiValues, readSecretsFile, secretsFromProcessEnv, SECRET_ENV_PREFIX, type CiValues } from './secrets'
import { guardRepository, installPreCommitHook } from '../workspace/commit-guard'
import { describeLeaks } from '../workspace/leak-guard'
import { workspaceProblems } from '../workspace/problems'
import { FEATURE_IDS } from '@vvpost/core/policy/features'
import type { FeaturePolicySession } from '../enterprise/control-plane'
import { applyFeaturePolicy, openFeaturePolicy } from '../enterprise/features'
import { readOrganization } from '../enterprise/organization'
import { loadEnterpriseModule } from '../secret-engine/backend'
import { VVPOST_VERSION } from '../version'
import type { ExecutionProfile } from '@vvpost/schemas'
import { findProfile, PROFILES_FILE } from '@vvpost/core/scenarios/profiles'
import { checkProfile, loadProfiles, profileDataPath, secretProfileVars } from '../profiles'

export const CLI_VERSION = VVPOST_VERSION

// i18n-ignore-next-line: a ajuda em inglês fica em help-en.ts.
const HELP_PT = `VVPost CLI: roda os cenários de teste e os fluxos do workspace, para CI/CD, e importa e exporta pacotes.

Uso: vvpost <comando> [opções]

Comandos:
  run        Roda cenários e fluxos e sai com 0 (passou), 1 (falhou), 2 (configuração) ou 130 (interrompido)
  report     Gera HTML, Markdown e JUnit de um relatório JSON já salvo, sem rodar nada:
             vvpost report <relatorio.json> --html <arquivo> --markdown <arquivo> --junit <arquivo>
             vvpost report compare <antes.json> <depois.json> mostra regressões, corrigidos e mais lentos
  list       Lista conectores com cenários, ambientes e fluxos do workspace; --profiles lista os perfis de
             execução (.vvpost/profiles.json) com quantos testes cada um escolhe
  projects   Lista os projetos do workspace (subpastas com vvpost.project.json) e o Compartilhado
             e o Git de cada um; vvpost projects new <nome> --git raiz|novo|dono/nome cria um
  git        O Git de cada projeto e o conector Git do GitHub: status, init, repos, create, clone, link,
             setup <formato> (vvpost git --help)
  migrate    Converte os conectores do formato antigo em fluxos (fluxo-base e um fluxo por endpoint), num
             lote só; --dry-run mostra os arquivos sem gravar, --connector limita, --json - em JSON.
             --obk troca os arquivos do projeto em JSON (conectores, fluxos, ambientes, schemas) pelo par
             em Open Backend (.obk) no mesmo lugar, conferindo a ida e volta antes de apagar o JSON;
             --to-json faz o caminho de volta, para uma ferramenta que só lê o formato antigo
  doctor     O que impede o workspace de rodar, por ambiente e de uma vez: segredo sem valor, variável que o
             ambiente não define, URL inválida e API que não abre conexão (só TCP, nada é enviado). Com os
             segredos do CI aplicados; --env limita, --no-probe não abre conexão, --json - em JSON; sai com 2
             se houver bloqueio
  validate   Confere os arquivos do workspace (JSON, schemas, herança) e se a documentação acompanha as definições
             (diretivas e seções que apontam para o que não existe, corpo padrão fora do bodySchema, exemplo de
             resposta fora do schema dele, plugins de vvpost.plugins.json); sai com 2
             se algum tiver problema. Com --strict, corpo de cenário fora do schema e avisos também contam;
             com --lint, os erros do lint também reprovam (e os avisos dele aparecem); --lint --strict reprova
             também nos avisos do lint, e --fail-on <nível> (error, warn, info ou hint) escolhe o nível
  lint       Confere as regras de estilo e os erros comuns do projeto (descrição, exemplo, cenário, schema das
             respostas, segredos, caminhos), as do ruleset do time em .vvpost/ruleset.yaml (formato do Spectral,
             regras por JSONPath) e as de OpenAPI na spec exportada; texto, JSON, JUnit e SARIF; sai com 2 em erro
  export     Exporta o workspace (ou uma seleção) como pacote do VVPost, coleção do Postman ou spec OpenAPI,
             ou, com --format zip, a pasta do projeto ou do workspace inteiro num .vvpost.zip, sem nenhum valor
             de segredo
  import     Importa pacotes do VVPost, coleções/ambientes do Postman, specs OpenAPI/Swagger (arquivo ou URL),
             exportações do Insomnia, coleções do Bruno (pasta, .bru ou JSON), HAR e WSDL no workspace:
             vvpost import <arquivo | pasta | URL>...; vvpost import --reimport <conector> relê a spec dele.
             Um .zip do VVPost abre como workspace numa pasta vazia, ou entra como projeto no workspace
  docs       Gera a documentação rica em Markdown com diagramas Mermaid (projeto, conector, endpoint ou request);
             vvpost docs export grava a documentação como site HTML estático (ou no formato de um plugin)
  schema     Mostra e edita os campos do corpo de um endpoint (o formulário tipado): vvpost schema <conector>/<endpoint>
             (vvpost schema --help para as opções)
  webhooks   Liga o servidor local de webhooks até o Ctrl+C: mostra cada evento e roda os disparos dos hooks
  call       Chama um endpoint do catálogo com a credencial do cofre (sem argumentos, lista): vvpost call --help
  search     Busca por relevância nas páginas da documentação e no catálogo, tudo local, com a linha que casa;
             --focus <id> mostra o que está ligado a um objeto: vvpost search "cancelar pedido", vvpost search --help
  db         Consultas no banco de um conector (postgres://...), só leitura por padrão, com a senha do cofre
             e o driver baixado na primeira vez: vvpost db query <conector> "select ...", vvpost db --help
  certify    Uma pessoa certifica que revisou uma página, um endpoint ou um cenário; mudou depois, o lint acusa
             (doc-certified-changed). Sem argumentos, lista o estado: vvpost certify docs/x.md, vvpost certify --help
  backend    O contrato do backend (contrato.obk): init grava o que o código tem, sync atualiza e --check
             confere no CI: vvpost backend --help
  mock       Liga o mock server até o Ctrl+C: cada endpoint responde com os exemplos de resposta salvos nele
  guard      Confere o que está no index do Git (o próximo commit): nenhum valor do vault, credencial literal
             num conector ou fluxo, chave privada PEM ou arquivo de segredos locais; sai com 1 se achar.
             --all confere todos os arquivos versionados; --install instala como hook de pre-commit
  sync       A spec OpenAPI do código como fonte do contrato: relê a spec de cada conector vinculado e aplica
             o que mudou (a spec ganha nos campos de contrato; cenários, exemplos, docs, fluxos e ambientes
             ficam). --check só confere e sai com 1 se houver drift, para o CI; --link vincula um conector.
             Sem opção, lê também o diff do Git: troca nas páginas o nome que mudou no código e lista o
             que sobrou; --code faz só isso, --done marca a documentação em dia
  connect    Liga um repositório de código ao VVPost num passo: registra o servidor MCP nos clientes de IA
             (Claude Code, Cursor, Copilot, Codex) e grava a regra do VVPost no CLAUDE.md / AGENTS.md dele,
             para o agente atualizar a documentação junto com o código: vvpost connect <repositório>
  secrets    Os valores das variáveis secretas no cofre local, sem o app: vvpost secrets list, set <ambiente>
             <VAR> (o valor vem do prompt sem eco ou do stdin, nunca da linha de comando) e rm <ambiente> <VAR>
  login      VVPost Enterprise: registra a organização pelo endereço do Control Plane e confere o login;
             a configuração vem do Control Plane: vvpost login <url> [--project <projeto>]
  plugin     Para quem publica plugins: keygen, sign, pack e verify (vvpost plugin para os detalhes)
  release    Confere um instalador baixado: a assinatura do SHA256SUMS.txt e o hash (vvpost release verify <pasta>)

Opções de run:
  --workspace <pasta>   Workspace VVPost (padrão: $VVPOST_WORKSPACE ou a pasta atual). Dentro da pasta
                        de um projeto, vale o projeto, como o Git acha o repositório
  --project <id>        Projeto do workspace (padrão: $VVPOST_PROJECT); vale para todos os comandos
  --env <ids>           Ambientes, separados por vírgula ou repetindo a opção; "all" roda em todos.
                        Os cenários formam a matriz cenário × ambiente; cada fluxo roda uma vez por ambiente
  --connector <id>      Só os cenários deste conector (repetível)
  --scenario <filtro>   Só "<endpoint>" ou "<endpoint>/<cenário>" (repetível)
  --flow <id|arquivo>   Só este fluxo (repetível). Sem --connector nem --flow, roda tudo
  --tag <tags>          Só os testes (cenários, fluxos, casos) com alguma destas tags, separadas por vírgula
                        ou repetindo a opção. A dependência (dependsOn) de um escolhido entra mesmo sem a tag
  --exclude-tag <tags>  Testes com estas tags não rodam, nem quem depende deles (sai como excluído, sem falhar)
  --skip <teste>        Não roda este teste nem quem depende dele (repetível): "<endpoint>/<cenário>",
                        "<conector>/<endpoint>/<cenário>", "<fluxo>" ou "<fluxo>#<caso>"; * casa qualquer trecho
  --filter <expressão>  Como o dotnet test --filter: "tag=smoke & !(tag=lento | id~pagamento)". Campos tag,
                        id, name, kind (scenario|flow), connector, endpoint e flow; = (com *), !=, ~ (contém), !~
  --profile <id>        Perfil de .vvpost/profiles.json: ambientes, filtros, concorrência, massa, variáveis e
                        relatórios salvos. Os filtros daqui somam aos do perfil; as outras opções trocam
  --secrets <arquivo>   Segredos num JSON { "<ambiente>": { "VAR": "valor" } }, além dos do cofre local
  --catalog <arquivo>   Conectores compartilhados, somente leitura (repetível): a resposta de
                        GET /api/v1/catalog do Control Plane, uma lista de conectores ou um conector.
                        Conectores do workspace herdam deles com "extends"
  --var <NOME=valor>    Troca o valor de uma variável em todo ambiente que a declara (repetível)
  --data <arquivo>      CSV com cabeçalho ou JSON (lista de objetos): os cenários rodam uma vez por linha,
                        com as colunas em {{coluna}} e {{$data.coluna}} e o número da linha em {{$iteration}}
  --concurrency <n>     Fluxos (cada um em cada ambiente) rodando ao mesmo tempo (padrão: 4); fluxos com nó
                        webhook rodam um de cada vez. Os cenários já rodam 4 requisições por vez
  --junit <arquivo>     Grava o relatório JUnit XML
  --json <arquivo>      Grava o relatório JSON ("-" escreve no stdout no lugar da saída de texto)
  --html <arquivo>      Grava o relatório HTML: um arquivo só, sem script, com o resumo por ambiente, as falhas
                        asserção por asserção e a matriz teste × ambiente
  --markdown <arquivo>  Grava o resumo em Markdown (até 64 KB) para o $GITHUB_STEP_SUMMARY e o comentário do PR
  --report-url <url>    Endereço do HTML publicado (artefato do job), para o link do Markdown
  --baseline <arq|last> Compara com um relatório JSON salvo (o do job anterior) ou com a última execução do mesmo
                        perfil no histórico (last): regressões, corrigidos, mais lentos e instáveis na saída e
                        nos relatórios
  --fail-on-regression  Com --baseline, sai com 1 só se algo piorou (passava e falhou, ou teste novo falhando);
                        falha que já existia na referência não muda o código de saída
  --quiet               Mostra só falhas e o resumo
  --no-color            Saída sem cores (também com $NO_COLOR)
  --strict              Arquivo inválido no workspace também é erro de configuração (código 2)
  --no-plugins          Não carrega plugins: nós de plugin falham com PLUGIN_UNAVAILABLE
  --history <nível>     Grava a execução no histórico do app: metadata, headers ou full (padrão: não grava)
  --history-db <arquivo> Banco do histórico (padrão: $VVPOST_HISTORY_DB ou o vvpost.db do app)
  --port <n>            Porta do servidor de webhooks, ligado só se um fluxo tem nó webhook
                        (padrão: a de .vvpost/webhooks.json, $VVPOST_WEBHOOK_PORT ou 4480)
  --proxy <url|off>     Proxy de todas as requisições (padrão: HTTPS_PROXY, HTTP_PROXY e NO_PROXY)
  --insecure            Não verifica o certificado TLS dos servidores
  --require-pq-tls      https só com troca de chaves pós-quântica (X25519MLKEM768, TLS 1.3) e http só
                        ao próprio computador (também com $VVPOST_REQUIRE_PQ_TLS=1)
  --ca <arquivo>        CA extra em PEM, além das do sistema (repetível)
  --cookie-jar <arquivo> Lê e grava os cookies neste arquivo (sem ela, os cookies valem só nesta execução)

Segredos também chegam por variáveis ${SECRET_ENV_PREFIX}<VAR>, aplicadas a todo ambiente que declara VAR.
Nada é gravado no workspace, e os relatórios e a saída passam pelo Secret Sanitizer.

${LINT_HELP_OPTIONS}
Opções de export:
  --format <formato>    vvpost (padrão: o pacote, com cenários, ambientes, fluxos e docs), postman (coleção v2.1
                        e um ambiente do Postman por ambiente, gravados ao lado), openapi (spec 3.1; YAML se
                        --out terminar em .yaml ou .yml) ou zip (a pasta como está: dentro de um projeto, ou com
                        --project, o projeto; na raiz, o workspace inteiro com todos os projetos). A auth vai
                        como variáveis {{VAR}}; segredos vão vazios
  --connector <id>      Só este conector, com todos os endpoints (repetível)
  --endpoint <c/e>      Só o endpoint <e> do conector <c> (repetível)
  --env <ids>           Só estes ambientes (variáveis secretas vão como __REQUIRED_SECRET__)
  --flow <id>           Só este fluxo; os conectores que ele usa entram junto (repetível)
                        Sem nenhum filtro, exporta tudo. Os pais (extends) sempre entram junto
  --no-scenarios        Sem os cenários de teste
  --no-docs             Sem a documentação Markdown dos conectores
  --name <nome>         Nome do pacote
  --out <arquivo>       Onde gravar (padrão: <pasta>.vvpost.bundle.json, .postman_collection.json, .openapi.json ou
                        .vvpost.zip; "-" escreve no stdout só o arquivo principal)

Opções de import de um .zip do VVPost:
  --workspace <pasta>   Vazia (ou que ainda não existe): o zip abre ali como workspace. Com um workspace, o zip
                        de um projeto (ou de um workspace sem projetos) entra como projeto novo nele
  --as <id>             Id do projeto novo (padrão: o do zip); --name troca o nome

Opções de docs:
  --connector <id>      Documenta só este conector (sem filtro: o projeto inteiro)
  --endpoint <id>       Só este endpoint do conector ("<conector>/<endpoint>" dispensa --connector)
  --scenario <id>       Só esta request (cenário) do endpoint ("<endpoint>/<cenário>" dispensa --endpoint)
  init                  vvpost docs init: cria o modelo (vvpost.docs.json) e o documento do projeto (docs/projeto.md)
  --title <texto>       Com init: título do documento
  --template <id>       Com init: modelo de documentação (c4, arc42, diataxis, adr, api-guide ou um do projeto)
  templates             vvpost docs templates: lista os modelos (do VVPost e *.doc-template.vvpost.json do projeto)
  types                 vvpost docs types: os tipos de documento dos plugins ligados (type: <id> na página herda a base
                        do tipo); com --json -, o guia de quem escreve
  agents                vvpost docs agents: o trecho para CLAUDE.md / AGENTS.md que manda a IA documentar no VVPost;
                        com --out <arquivo>, acrescenta ao arquivo (uma vez só)
  skills                vvpost docs skills --out <repositório>: grava as receitas do VVPost em .claude/skills
  coverage              vvpost docs coverage: quanto do backend (rotas, tabelas, filas, jobs, configuração...) as páginas citam;
                        vvpost docs coverage --help para as opções
  asyncapi              vvpost docs asyncapi: o AsyncAPI 3.0 das filas, de quem publica, de quem consome e das mensagens lidas
                        do código; vvpost docs asyncapi --help para as opções
  files                 vvpost docs files: gera os .md do repositório (README, guias) e as imagens dos diagramas a partir
                        do projeto (repository no vvpost.docs.json); --check confere no CI; vvpost docs files --help
  translated            vvpost docs translated <tradução.md>...: marca a tradução como em dia com a página nativa
  --strict              Sai com 1 se o documento do projeto tiver diretiva com erro
  --generated           No projeto, a referência gerada mesmo com o documento do projeto (vvpost.docs.json)
  --out <arquivo>       Onde gravar (padrão: <pasta>.docs.md; "-" escreve no stdout)
                        Variáveis secretas aparecem só pelo nome; nenhum valor de segredo entra no documento

${DOCS_EXPORT_HELP_OPTIONS}
Opções de connect (vvpost connect [repositório], padrão: a pasta atual):
  --workspace, --project O workspace e o projeto que documentam o repositório (o servidor e a regra apontam para eles)
  --client <ids>        claude, cursor, vscode, codex e/ou opencode (padrão: os que o repositório e a máquina já usam;
                        nenhum: claude). Claude Code: claude mcp add --scope local; Cursor: .cursor/mcp.json;
                        Copilot: .vscode/mcp.json; Codex: codex mcp add; OpenCode: opencode.json. Fora do Claude Code o
                        servidor sobe com --nucleo. A regra vai no CLAUDE.md (Claude Code) e no AGENTS.md (os outros)
  --http <url>          Usa o servidor HTTP do app (ex.: http://127.0.0.1:4470) no lugar de iniciar por stdio;
                        com $VVPOST_MCP_TOKEN definido, o cliente manda o token lido do ambiente
  --dry-run             Só diz o que faria
                        Idempotente: rodar de novo não duplica nada

Opções de webhooks (.vvpost/webhooks.json define os hooks; sem ele, aceita tudo):
  --port <n>            Porta (padrão: a do arquivo, $VVPOST_WEBHOOK_PORT ou 4480)
  --env <id>            Ambiente das assinaturas e dos disparos (padrão: o do arquivo ou o primeiro)
  --secrets, --var      Como no run: valores das chaves de assinatura e dos fluxos disparados
  --json -              Um evento por linha em JSON (NDJSON), sem headers nem corpo
                        Só aceita conexões locais; a saída passa pelo Secret Sanitizer
  --tunnel              Expõe o servidor na internet por um Dev Tunnel (CLI devtunnel da Microsoft):
                        URL pública https://<id>-<porta>.<região>.devtunnels.ms, temporária
  --tunnel-id <id>      Túnel persistente (mesma URL sempre); "auto" usa o do workspace, o mesmo do app

Opções de mock (o caminho é o basePath do conector + o path do endpoint):
  --port <n>            Porta (padrão: $VVPOST_MOCK_PORT ou 4490)
  --connector <id>      Só os endpoints deste conector (repetível; padrão: todos)
  --json -              Uma requisição por linha em JSON (NDJSON)
                        Escolha o exemplo com ?__example=<id>, ?__status=<código>, X-VVPost-Example ou
                        Prefer: code=<código>; sem pedido, o primeiro 2xx. Só aceita conexões locais

Opções de sync (vvpost sync [--check]; guia em docs/openapi-sync.md):
  --check               Não grava; sai com 1 se o VVPost difere da spec (2 se a spec não dá para ler)
  --fail-on <quando>    Com --check: drift (padrão: qualquer diferença) ou breaking (só endpoint removido de
                        que algo depende, ou validação que o sync quebraria)
  --connector <id>      Só a spec deste conector (repetível; padrão: todas as vinculadas)
  --link <arquivo|URL>  Vincula --connector a esta spec e sincroniza: endpoints com o método e o caminho de uma
                        operação passam a segui-la, sem duplicar
  --prune               Apaga os endpoints que saíram da spec (sem isso, ficam e contam como drift)
  --keep-edits          Endpoint editado no VVPost fica com a edição (padrão: a spec ganha)
  --dry-run             Mostra o que mudaria, sem gravar e sem falhar
  --json -              Relatório em JSON no stdout
  --code                Só o diff do código desde o último sync concluído (rotas, chamadas, dependências e os
                        fatos das fontes dos plugins): troca nas páginas e diagramas o nome que mudou e lista o
                        que sobrou, com o arquivo e a linha; com --check, sai com 1 se sobrou algo
  --since <ref>         Com --code: compara com este commit, tag ou branch (padrão: o último --done, ou o HEAD)
  --done                Marca a documentação em dia: a próxima comparação parte do commit de agora
  --create <conector>   API nova, código primeiro: as rotas do código que o catálogo não tem viram endpoints do
                        conector (criado com a URL do ambiente), a API sobe (npm start) e a resposta de cada rota
                        vira exemplo e cenário; a página-fonte ganha a seção que cita os endpoints e os erros
  --command "<comando>" Com --link: o comando que regenera a spec a partir do código, rodado na raiz do
                        repositório a cada vvpost sync (sem opção) e sync_code; o campo renomeado na spec é
                        trocado sozinho nos fluxos, exemplos e páginas

Opções de guard:
  --all                 Todos os arquivos versionados, como estão no disco (no lugar do index)
  --install             Instala o hook de pre-commit no repositório (não sobrescreve um que não seja do VVPost)
  --json -              Resultado em JSON no stdout

Opções de import:
  --conflict <modo>     Para ids que já existem: merge (padrão; acrescenta só o que é novo), rename ou replace
  --dry-run             Só mostra o que mudaria
  --reimport <conector> Relê a spec OpenAPI de onde o conector veio (source.location) e mescla o que mudou
  --spec-wins           Na reimportação, endpoint editado no projeto e alterado na spec fica com a versão da spec
  --prune               Na reimportação, apaga os endpoints que saíram da spec
  --json -              Resultado em JSON no stdout

Outras opções:
  --help, -h            Mostra esta ajuda
  --version, -v         Mostra a versão
`

const help = (): string => inLocale(HELP_PT, mainHelpEn(SECRET_ENV_PREFIX))

export interface Io {
  stdout: (text: string) => void
  stderr: (text: string) => void
  env: NodeJS.ProcessEnv
  cwd: string
  isTTY: boolean
  /** Pasta do app (onde fica plugins/); o CLI de produção usa a do out/main/cli.js. */
  appDir: string
  /** Comando que roda este CLI (executável e cli.js), para o hook de pre-commit sem `vvpost` no PATH. */
  self?: string[]
  signal?: AbortSignal
  /** Lê um valor secreto: no terminal, sem eco; num pipe, o stdin inteiro (sem a quebra final). */
  readSecret?: (prompt: string) => Promise<string>
  /** Pergunta sim/não à pessoa no terminal; null sem terminal (pipe, agente): a resposta não vale. */
  confirm?: (prompt: string) => Promise<boolean | null>
  /** Para testes: abre a URL de login no lugar do navegador padrão. */
  openExternal?: (url: string) => Promise<void>
  /** Para testes: dispatcher no lugar do Undici. */
  http?: CoreSessionOptions['http']
  /** Para os testes: o setup e a detecção de contêineres no lugar dos de verdade (vvpost <namespace> containers). */
  containers?: Pick<import('./plugin-containers').ContainerCliDeps, 'setup' | 'detect'>
}

const OPTIONS = {
  workspace: { type: 'string' },
  project: { type: 'string' },
  env: { type: 'string', multiple: true },
  connector: { type: 'string', multiple: true },
  scenario: { type: 'string', multiple: true },
  flow: { type: 'string', multiple: true },
  tag: { type: 'string', multiple: true },
  'exclude-tag': { type: 'string', multiple: true },
  skip: { type: 'string', multiple: true },
  filter: { type: 'string' },
  profile: { type: 'string' },
  profiles: { type: 'boolean' },
  secrets: { type: 'string' },
  catalog: { type: 'string', multiple: true },
  var: { type: 'string', multiple: true },
  data: { type: 'string' },
  concurrency: { type: 'string' },
  junit: { type: 'string' },
  html: { type: 'string' },
  markdown: { type: 'string' },
  'report-url': { type: 'string' },
  baseline: { type: 'string' },
  'fail-on-regression': { type: 'boolean' },
  sarif: { type: 'string' },
  ruleset: { type: 'string' },
  lint: { type: 'boolean' },
  fix: { type: 'boolean' },
  json: { type: 'string' },
  quiet: { type: 'boolean' },
  'no-color': { type: 'boolean' },
  strict: { type: 'boolean' },
  'no-plugins': { type: 'boolean' },
  'no-probe': { type: 'boolean' },
  history: { type: 'string' },
  'history-db': { type: 'string' },
  endpoint: { type: 'string', multiple: true },
  'no-scenarios': { type: 'boolean' },
  'no-docs': { type: 'boolean' },
  generated: { type: 'boolean' },
  title: { type: 'string' },
  template: { type: 'string' },
  name: { type: 'string' },
  out: { type: 'string' },
  target: { type: 'string' },
  label: { type: 'string' },
  force: { type: 'boolean' },
  conflict: { type: 'string' },
  as: { type: 'string' },
  'dry-run': { type: 'boolean' },
  obk: { type: 'boolean' },
  'to-json': { type: 'boolean' },
  reimport: { type: 'string' },
  check: { type: 'boolean' },
  code: { type: 'boolean' },
  done: { type: 'boolean' },
  since: { type: 'string' },
  create: { type: 'string' },
  link: { type: 'string' },
  command: { type: 'string' },
  'keep-edits': { type: 'boolean' },
  'fail-on': { type: 'string' },
  'spec-wins': { type: 'boolean' },
  prune: { type: 'boolean' },
  port: { type: 'string' },
  tunnel: { type: 'boolean' },
  'tunnel-id': { type: 'string' },
  key: { type: 'string' },
  signatures: { type: 'string' },
  index: { type: 'string' },
  'index-dir': { type: 'string' },
  github: { type: 'string' },
  license: { type: 'string' },
  summary: { type: 'string' },
  source: { type: 'string' },
  yes: { type: 'boolean', short: 'y' },
  proxy: { type: 'string' },
  insecure: { type: 'boolean' },
  'require-pq-tls': { type: 'boolean' },
  ca: { type: 'string', multiple: true },
  'cookie-jar': { type: 'string' },
  set: { type: 'string' },
  remove: { type: 'string', multiple: true },
  required: { type: 'boolean' },
  description: { type: 'string' },
  enum: { type: 'string' },
  format: { type: 'string' },
  items: { type: 'string' },
  'from-body': { type: 'boolean' },
  file: { type: 'string' },
  clear: { type: 'boolean' },
  all: { type: 'boolean' },
  install: { type: 'boolean' },
  detect: { type: 'boolean' },
  'from-lock': { type: 'boolean' },
  login: { type: 'boolean' },
  base: { type: 'string' },
  channel: { type: 'string' },
  author: { type: 'string' },
  id: { type: 'string' },
  from: { type: 'string' },
  once: { type: 'boolean' },
  capture: { type: 'string' },
  responses: { type: 'string' },
  browser: { type: 'string' },
  client: { type: 'string', multiple: true },
  http: { type: 'string' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' }
} as const

const parse = (args: string[]) => parseArgs({ args, options: OPTIONS, allowPositionals: true, strict: true })
type Values = ReturnType<typeof parse>['values']

const splitList = (values: string[] | undefined) =>
  (values ?? []).flatMap((v) => v.split(',')).map((v) => v.trim()).filter(Boolean)

/**
 * O idioma da saída para pessoas: VVPOST_LOCALE, depois LC_ALL, LC_MESSAGES e LANG, e sem nenhuma
 * delas (o Windows não as define) o idioma do sistema pelo Intl. O `--json` e os códigos de saída
 * não mudam com ele.
 */
export function cliLocale(env: NodeJS.ProcessEnv): Locale {
  const vars = [env['LC_ALL'], env['LC_MESSAGES'], env['LANG']].filter((v): v is string => !!v)
  return resolveLocale(undefined, env['VVPOST_LOCALE'], vars.length ? vars : [Intl.DateTimeFormat().resolvedOptions().locale])
}

/** Roda o CLI e devolve o código de saída. Separado do processo para os testes. */
/**
 * Os comandos que leem os fatos do código (lint, sync pelo código, guard, páginas, cobertura): o núcleo não lê código,
 * então eles carregam os extratores dos plugins instalados (os oficiais por linguagem) antes de rodar.
 */
const FACT_COMMANDS = new Set(['guard', 'export', 'sync', 'lint', 'docs', 'validate', 'mock', 'doctor', 'backend', 'search'])

export function main(argv: string[], io: Io): Promise<number> {
  return withLocale(cliLocale(io.env), async () => {
    if (!FACT_COMMANDS.has(argv[0] ?? '') || argv.includes('--help') || argv.includes('-h')) return cli(argv, io)
    const stop = await usePluginExtractors(io)
    try {
      return await cli(argv, io)
    } finally {
      await stop()
    }
  })
}

async function cli(argv: string[], io: Io): Promise<number> {
  // vvpost call tem as opções dele (-q, -p, -H...): não passa pelo parse dos outros comandos.
  if (argv[0] === 'call') return callCommand(argv.slice(1), io)
  if (argv[0] === 'db') return dbCommand(argv.slice(1), io)
  if (argv[0] === 'search') return searchCommand(argv.slice(1), io)
  if (argv[0] === 'certify') return certifyCommand(argv.slice(1), io)
  if (argv[0] === 'docs' && argv[1] === 'coverage') return docsCoverageCommand(argv.slice(2), io)
  if (argv[0] === 'backend') return backendCommand(argv.slice(1), io)
  if (argv[0] === 'docs' && argv[1] === 'asyncapi') return docsAsyncApiCommand(argv.slice(2), io)
  if (argv[0] === 'docs' && argv[1] === 'files') return docsFilesCommand(argv.slice(2), io)
  if (argv[0] === 'docs' && argv[1] === 'translated') return docsTranslatedCommand(argv.slice(2), io)
  if (argv[0] === 'secrets' && argv[1] === 'gen') return secretsGenCommand(argv.slice(2), io)
  if (argv[0] === 'release') return releaseCommand(argv.slice(1), io)
  if (argv[0] === 'git') return gitCommand(argv.slice(1), io)
  if (argv[0] === 'projects' && argv[1] === 'new') return projectsNewCommand(argv.slice(2), io)
  if (argv[0] === 'secrets' && argv[1] === 'engine-token') return secretsEngineTokenCommand(argv.slice(2), io)
  // vvpost <namespace> ...: os comandos de um plugin ligado (contributes.commands); nome do VVPost nunca chega lá.
  const fromPlugin = await pluginNamespaceCommand(argv, io)
  if (fromPlugin !== null) return fromPlugin
  let parsed
  try {
    parsed = parse(argv)
  } catch (err) {
    io.stderr(`vvpost: ${(err as Error).message}\n${t('Use vvpost --help para ver as opções.')}\n`)
    return 2
  }
  const { positionals } = parsed
  let values = parsed.values
  if (values.version) {
    io.stdout(`vvpost ${CLI_VERSION}\n`)
    return 0
  }
  const command = positionals[0]
  if (command === 'schema' && values.help) {
    io.stdout(schemaHelp())
    return 0
  }
  if (command === 'login' && values.help) {
    io.stdout(loginHelp())
    return 0
  }
  if (command === 'secrets' && values.help) {
    io.stdout(secretsHelp())
    return 0
  }
  if (values.help || !command || command === 'help') {
    io.stdout(help())
    return command || values.help ? 0 : 2
  }
  if (command === 'plugin') return pluginCommand(io, positionals.slice(1), values)
  // --project e --env aqui são do Control Plane, não do workspace.
  if (command === 'login') return loginCommand(io, positionals.slice(1), values, io.openExternal)
  // Gera relatórios de um JSON salvo, sem workspace e sem rodar nada.
  if (command === 'report') {
    return reportCommand(io, positionals.slice(1), {
      ...(values.json !== undefined && { json: values.json }),
      ...(values.junit !== undefined && { junit: values.junit }),
      ...(values.html !== undefined && { html: values.html }),
      ...(values.markdown !== undefined && { markdown: values.markdown }),
      ...(values['report-url'] !== undefined && { url: values['report-url'] })
    }, { failOnRegression: !!values['fail-on-regression'], color: io.isTTY && !values['no-color'] && io.env['NO_COLOR'] === undefined })
  }
  if (positionals.length > (command === 'schema' || command === 'connect' ? 2 : 1) && command !== 'import' && command !== 'secrets' && !(command === 'docs' && ['init', 'templates', 'types', 'agents', 'skills', 'export'].includes(positionals[1] ?? '') && positionals.length === 2)) {
    io.stderr(`vvpost: ${t('argumento inesperado "{arg}" (filtros vão em --connector, --scenario e --flow)', { arg: positionals[1] })}\n`)
    return 2
  }
  if (!['run', 'list', 'projects', 'migrate', 'validate', 'doctor', 'lint', 'export', 'import', 'sync', 'docs', 'schema', 'webhooks', 'mock', 'guard', 'connect', 'secrets'].includes(command)) {
    io.stderr(`vvpost: ${t('comando desconhecido "{command}" (use run, report, list, projects, migrate, validate, lint, export, import, sync, docs, schema, webhooks, mock, guard, connect, secrets, login, plugin ou o namespace de um plugin ligado)', { command })}\n`)
    return 2
  }
  const portText = values.port ?? io.env[command === 'mock' ? 'VVPOST_MOCK_PORT' : 'VVPOST_WEBHOOK_PORT']
  const port = portText === undefined ? undefined : Number(portText)
  if (port !== undefined && (!Number.isInteger(port) || port < 0 || port > 65535)) {
    io.stderr(`vvpost: ${t('porta inválida: {port}', { port: portText })}\n`)
    return 2
  }

  const folder = resolve(io.cwd, values.workspace ?? io.env['VVPOST_WORKSPACE'] ?? '.')
  // Um .zip do VVPost abre como workspace numa pasta que ainda não existe.
  if (command === 'import' && positionals.slice(1).some(isZip) && !existsSync(folder)) mkdirSync(folder, { recursive: true })
  if (!existsSync(folder) || !statSync(folder).isDirectory()) {
    io.stderr(`vvpost: ${t('workspace não encontrado: {folder}', { folder })}\n`)
    return 2
  }
  // Com --project, a pasta do projeto no workspace; sem, o projeto que contém a pasta, se houver.
  let workspaceDir: string
  const projectId = values.project ?? io.env['VVPOST_PROJECT']
  try {
    // Sem --workspace, na raiz de um repositório de código com o workspace numa pasta abaixo (api/, vvpost/), vale essa
    // pasta, como no vvpost call. Antes, o validate da raiz achava os fluxos de api/flows mas procurava os schemas em
    // ./schemas, e acusava "o schema X não existe" em todo fluxo que cita um (benchmark de 07/12, portão do loop).
    const base = values.workspace === undefined && io.env['VVPOST_WORKSPACE'] === undefined && !enclosingProjectDir(folder) ? workspaceFor(folder) : folder
    workspaceDir = projectId ? projectDir(enclosingProjectDir(base) ?? base, projectId) : (enclosingProjectDir(base) ?? base)
  } catch (err) {
    io.stderr(`vvpost: ${(err as Error).message}\n`)
    return 2
  }
  // --profile: o perfil de .vvpost/profiles.json entra como as opções que ele resume; as da linha de comando somam (filtros) ou trocam o resto.
  let profile: ExecutionProfile | undefined
  if (values.profile !== undefined) {
    if (command !== 'run') {
      io.stderr(`vvpost: ${t('--profile vale só para o vvpost run (os perfis: vvpost list --profiles)')}\n`)
      return 2
    }
    try {
      profile = findProfile(await loadProfiles(workspaceDir), values.profile)
      values = withProfile(values, profile, workspaceDir)
    } catch (err) {
      io.stderr(`vvpost: ${(err as Error).message}\n`)
      return 2
    }
  }
  if (command === 'projects') return projectsCommand(workspaceDir, io, values.json === '-')
  if (command === 'secrets') return secretsCommand(workspaceDir, io, positionals.slice(1), values.json === '-')
  if (command === 'connect') return connectCommand(workspaceDir, io, values, positionals[1])
  if (command === 'guard') return guardCommand(workspaceDir, io, values)
  if (command === 'migrate') return migrateCommand(workspaceDir, io, values)

  if (command === 'export') return exportCommand(workspaceDir, io, values)
  if (command === 'import' && positionals.slice(1).some(isZip)) return importArchiveCommand(folder, workspaceDir, io, values, positionals.slice(1))
  if (command === 'import') return importCommand(workspaceDir, io, values, positionals.slice(1))
  if (command === 'sync') return syncCommand(workspaceDir, io, values)
  if (command === 'lint') return lintCommand(workspaceDir, io, values, CLI_VERSION)
  if (command === 'docs') {
    if (positionals[1] === 'init') return docsInitCommand(workspaceDir, io, values)
    if (positionals[1] === 'templates') return docsTemplatesCommand(workspaceDir, io)
    if (positionals[1] === 'types') return docsTypesCommand(io, values.json === '-')
    if (positionals[1] === 'agents') return docsAgentsCommand(io, values)
    if (positionals[1] === 'skills') return docsSkillsCommand(io, values)
    if (positionals[1] === 'export') {
      return docsExportCommand(workspaceDir, io, values, {
        generator: `vvpost CLI ${CLI_VERSION}`,
        plugins: values['no-plugins'] ? null : pluginLocations(io.appDir, defaultUserDataDir(io.env))
      })
    }
    return docsCommand(workspaceDir, io, values)
  }
  if (command === 'schema') return schemaCommand(workspaceDir, io, values, positionals[1])

  // Daqui para baixo algo roda: os recursos que a organização desligou valem (enterprise/features.ts).
  let features: FeaturePolicySession | null
  try {
    features = await cliFeaturePolicy(workspaceDir, io)
  } catch (err) {
    io.stderr(`vvpost: ${(err as Error).message}\n`)
    return 2
  }
  try {
    return await execute()
  } finally {
    await features?.close()
    applyFeaturePolicy(null)
  }

  async function execute(): Promise<number> {
    if (command === 'mock') {
      try {
        return await serveMock(workspaceDir, io, { ...(port !== undefined && { port }), connectors: splitList(values.connector), json: values.json === '-' })
      } catch (err) {
        io.stderr(`vvpost: ${(err as Error).message}\n`)
        return 2
      }
    }

    let ci: CiValues
    let shared: SharedConnector[] | undefined
    try {
      if (values.catalog?.length) {
        shared = []
        for (const path of values.catalog) shared.push(...(await readCatalogFile(resolve(io.cwd, path))))
      }
      ci = {
        env: secretsFromProcessEnv(io.env),
        vars: parseVars(values.var),
        ...(values.secrets !== undefined && { file: await readSecretsFile(resolve(io.cwd, values.secrets)) })
      }
    } catch (err) {
      io.stderr(`vvpost: ${(err as Error).message}\n`)
      return 2
    }

    const historyLevel = values.history ?? (values['history-db'] !== undefined ? 'headers' : undefined)
    if (historyLevel !== undefined && !['off', 'metadata', 'headers', 'full'].includes(historyLevel)) {
      io.stderr(`vvpost: ${t('--history {level}: use metadata, headers, full ou off', { level: historyLevel })}\n`)
      return 2
    }
    const record = historyLevel !== undefined && historyLevel !== 'off' && command === 'run'

    let client: HttpClientConfig
    let saveCookies = async () => {}
    try {
      ;({ client, saveCookies } = await cliClientConfig(values, io))
    } catch (err) {
      io.stderr(`vvpost: ${(err as Error).message}\n`)
      return 2
    }

    const sanitizer = createSecretSanitizer()
    const webhooks =
      command === 'run'
        ? lazyWebhookServer(workspaceDir, {
            ...(port !== undefined && { port }),
            workspace: () => core.load(),
            log: (line) => io.stderr(`${line}\n`)
          })
        : undefined
    // Os valores do CI são credenciais mesmo quando a variável não está marcada isSecret no ambiente.
    for (const value of Object.values(ci.env)) sanitizer.add(value)
    for (const vars of Object.values(ci.file ?? {})) for (const value of Object.values(vars)) sanitizer.add(value)
    const core = createCoreSession({
      workspaceDir,
      sanitizer,
      onLoad: (ws) => applyCiValues(ws, ci),
      ...(shared && { shared }),
      ...(io.http && { http: io.http }),
      client,
      ...(record && { record: { enabled: true, maxBody: HISTORY_BODY_LIMIT } }),
      ...(webhooks && { webhooks: webhooks.inbox }),
      // Com uma pessoa no terminal, o OAuth2 authorization_code abre o login no navegador; no CI, nunca.
      ...(io.isTTY && !io.env['CI'] && { authHooks: { openBrowser: (url: string) => openInBrowser(url, io) } }),
      ...(!values['no-plugins'] && { plugins: pluginLocations(io.appDir, defaultUserDataDir(io.env)) })
    })
    try {
      if (command === 'list') return values.profiles ? await listProfiles(core, io, values.json === '-') : await list(core, io, values.json === '-')
      if (command === 'doctor') {
        const { doctor } = await import('./doctor')
        return await doctor(() => core.load(), (text) => sanitizer.text(text), io, {
          environmentIds: splitList(values.env),
          json: values.json === '-',
          probe: !values['no-probe'],
          ...(client.proxy && { proxy: client.proxy })
        })
      }
      if (command === 'validate') {
        const failOn = values['fail-on']
        if (failOn !== undefined && values.lint !== true) throw new UsageError(t('--fail-on no validate vale para o lint: use com --lint'))
        if (failOn !== undefined && !LINT_LEVELS.includes(failOn as LintLevel)) throw new UsageError(t('--fail-on {value}: use error, warn, info ou hint', { value: failOn }))
        return await validate(
          core,
          io,
          values.strict === true,
          values.lint === true
            ? { ...(values.ruleset && { ruleset: resolve(io.cwd, values.ruleset) }), failOn: (failOn as LintLevel | undefined) ?? (values.strict === true ? 'warn' : 'error') }
            : undefined
        )
      }
      if (command === 'webhooks') {
        const env = splitList(values.env)
        if (env.length > 1) throw new UsageError(t('--env: o servidor de webhooks usa um ambiente só'))
        const tunnelId = values['tunnel-id']?.trim()
        return await serveWebhooks(core, sanitizer, io, {
          ...(port !== undefined && { port }),
          ...(env[0] !== undefined && { environment: env[0] }),
          json: values.json === '-',
          ...((values.tunnel || tunnelId) && {
            tunnel: { ...(tunnelId && { tunnelId }), userDataDir: defaultUserDataDir(io.env) }
          })
        })
      }
      return await run(core, sanitizer, io, values, profile)
    } catch (err) {
      if (err instanceof UsageError) {
        io.stderr(`vvpost: ${sanitizer.text(err.message)}\n`)
        return 2
      }
      io.stderr(`vvpost: ${sanitizer.text((err as Error).stack ?? String(err))}\n`)
      return 2
    } finally {
      await webhooks?.close()
      await core.close()
      await saveCookies().catch((err: Error) => io.stderr(`vvpost: --cookie-jar: ${err.message}\n`))
    }
  }
}

/**
 * A política de recursos da organização para os comandos que executam (run, validate, list, mock,
 * webhooks). Sem login aberto, vale a última política gravada nesta máquina; sem nenhuma, com a
 * organização declarada, os recursos da lista ficam desligados e o aviso diz como resolver.
 */
async function cliFeaturePolicy(workspaceDir: string, io: Io): Promise<FeaturePolicySession | null> {
  const declared = await readOrganization([...new Set([workspaceDir, enclosingProjectDir(workspaceDir) === workspaceDir ? dirname(workspaceDir) : workspaceDir])])
  const session = await openFeaturePolicy({ surface: 'cli' }, () => loadEnterpriseModule(io.env), declared)
  applyFeaturePolicy(session)
  const state = await session?.ready()
  if (state?.status === 'unavailable') {
    io.stderr(`vvpost: ${t('política da organização indisponível ({reason}); {features} ficam desligados. Rode vvpost login <url do Control Plane> para lê-la.', { reason: state.reason, features: FEATURE_IDS.join(', ') })}\n`)
  }
  return session
}

/** `--data`: o arquivo de iterações, CSV ou JSON pela extensão. */
async function readDataFile(path: string): Promise<{ name: string; rows: Record<string, string>[] }> {
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (err) {
    throw new UsageError(t('--data: não foi possível ler {path}: {message}', { path, message: (err as Error).message }))
  }
  try {
    const { rows } = parseDataFile(text, dataFormatOf(path))
    return { name: basename(path), rows }
  } catch (err) {
    throw new UsageError(`--data ${basename(path)}: ${(err as Error).message}`)
  }
}

function parseVars(values: string[] | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  for (const entry of values ?? []) {
    const eq = entry.indexOf('=')
    if (eq <= 0) throw new Error(t('--var {entry}: use NOME=valor', { entry }))
    out[entry.slice(0, eq)] = entry.slice(eq + 1)
  }
  return out
}

/**
 * As opções do vvpost run com o perfil por baixo: filtros (--connector, --scenario, --flow, --tag,
 * --exclude-tag, --skip) somam, --filter vale junto com o do perfil, e ambientes, concorrência, massa,
 * histórico e relatórios da linha de comando trocam os do perfil. --var troca uma variável do perfil.
 */
export function withProfile(values: Values, profile: ExecutionProfile, projectDir: string): Values {
  const s = profile.select ?? {}
  const sum = (a: readonly string[] | undefined, b: string[] | undefined) => {
    const all = [...(a ?? []), ...(b ?? [])]
    return all.length ? all : undefined
  }
  const filter = [s.filter?.trim(), values.filter?.trim()].filter((x): x is string => !!x)
  const out: Values = { ...values }
  const set = <K extends keyof Values>(key: K, value: Values[K] | undefined) => {
    if (value === undefined) delete out[key]
    else out[key] = value
  }
  set('connector', sum(s.connectors, values.connector))
  set('scenario', sum(s.scenarios, values.scenario))
  set('flow', sum(s.flows, values.flow))
  set('tag', sum(s.tags, values.tag))
  set('exclude-tag', sum(s.excludeTags, values['exclude-tag']))
  set('skip', sum(s.skip, values.skip))
  set('filter', filter.length > 1 ? filter.map((f) => `(${f})`).join(' & ') : filter[0])
  set('env', values.env?.length ? values.env : profile.environments?.length ? [...profile.environments] : undefined)
  set('concurrency', values.concurrency ?? (profile.concurrency !== undefined ? String(profile.concurrency) : undefined))
  // A massa do perfil é relativa à pasta do projeto, não à pasta atual.
  set('data', values.data ?? (profile.data !== undefined ? profileDataPath(projectDir, profile.data) : undefined))
  set('var', sum(Object.entries(profile.vars ?? {}).map(([k, v]) => `${k}=${v}`), values.var))
  set('history', values.history ?? profile.history)
  set('junit', values.junit ?? profile.reports?.junit)
  set('json', values.json ?? profile.reports?.json)
  set('html', values.html ?? profile.reports?.html)
  set('markdown', values.markdown ?? profile.reports?.markdown)
  return out
}

/** vvpost list --profiles: os perfis de .vvpost/profiles.json, quantos testes cada um escolhe e o que está errado nele. */
async function listProfiles(core: CoreSession, io: Io, asJson: boolean): Promise<number> {
  const ws = await core.load()
  const flows = await core.loadFlows()
  const config = await loadProfiles(ws.dir)
  const profiles = (config?.profiles ?? []).map((p) => ({ profile: p, check: checkProfile(p, ws, flows) }))
  if (asJson) {
    io.stdout(
      `${JSON.stringify(
        {
          file: PROFILES_FILE,
          profiles: profiles.map(({ profile: p, check }) => ({
            id: p.id,
            name: p.name,
            environments: p.environments ?? [],
            ...(check.tests && { tests: check.tests }),
            errors: check.errors,
            warnings: check.warnings
          }))
        },
        null,
        2
      )}\n`
    )
    return 0
  }
  if (!profiles.length) {
    io.stdout(`${t('Nenhum perfil em {file}.', { file: PROFILES_FILE })}\n`)
    return 0
  }
  const out = [t('Perfis ({file}):', { file: PROFILES_FILE })]
  for (const { profile: p, check } of profiles) {
    const envs = p.environments?.length ? p.environments.join(', ') : t('sem ambiente')
    const tests = check.tests
      ? `${t('{n} cenário', { n: check.tests.scenarios, plural: '{n} cenários' })}, ${t('{n} fluxo', { n: check.tests.flows, plural: '{n} fluxos' })}${check.tests.excluded ? `, ${t('{n} excluído', { n: check.tests.excluded, plural: '{n} excluídos' })}` : ''}`
      : '-'
    out.push(`  ${p.id}  ${p.name}`, `    ${t('ambientes:')} ${envs}  ·  ${t('por ambiente:')} ${tests}`)
    for (const e of check.errors) out.push(`    ${t('erro:')} ${e}`)
    for (const w of check.warnings) out.push(`    ${t('aviso:')} ${w}`)
  }
  io.stdout(`${out.join('\n')}\n`)
  return 0
}

async function run(core: CoreSession, sanitizer: SecretSanitizer, io: Io, values: Values, profile?: ExecutionProfile): Promise<number> {
  if (profile) {
    const secret = secretProfileVars(await core.load(), profile)
    if (secret.length) throw new UsageError(t('perfil "{id}": vars não aceita variável secreta ({names}); use --secrets ou o cofre', { id: profile.id, names: secret.join(', ') }))
  }
  if (values['fail-on-regression'] && values.baseline === undefined) {
    throw new UsageError(t('--fail-on-regression precisa de --baseline <relatorio.json|last>'))
  }
  const data = values.data === undefined ? undefined : await readDataFile(resolve(io.cwd, values.data))
  const concurrency = values.concurrency === undefined ? undefined : Number(values.concurrency)
  if (concurrency !== undefined && (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 64)) {
    throw new UsageError(t('--concurrency {value}: use um inteiro de 1 a 64', { value: values.concurrency }))
  }
  const testFilter = runFilter(values)
  // Plugins fora do vvpost.plugins.json (ou que faltam) param antes de qualquer requisição, com o
  // motivo; numa execução filtrada, só os declarados contam.
  const filtered = splitList(values.connector).length > 0 || (values.flow ?? []).length > 0
  const plugins = await core.pluginProblems(await core.load(), await core.loadFlows(), { declaredOnly: filtered })
  if (plugins.length) {
    io.stderr(`vvpost: ${t('plugins do workspace:')}\n${plugins.map((p) => `  ${p}\n`).join('')}`)
    return 2
  }
  // A máscara para pessoas (privacy.json ou a organização) é decidida antes de qualquer requisição:
  // um privacy.json inválido para aqui, em vez de mostrar os dados.
  let pii: PiiMasker | null
  try {
    pii = await cliPeopleMasker(core)
  } catch (err) {
    io.stderr(`vvpost: ${(err as Error).message}\n`)
    return 2
  }
  const result = await runWorkspace(
    core,
    {
      connectors: splitList(values.connector),
      flows: values.flow ?? [],
      scenarios: splitList(values.scenario),
      environments: splitList(values.env),
      ...(data && { data }),
      ...(concurrency !== undefined && { concurrency }),
      ...(testFilter && { filter: testFilter })
    },
    io.signal
  )
  // Tudo que sai do processo (terminal, artefatos do CI) passa pelo sanitizer, como as respostas do MCP,
  // e, com a máscara para pessoas ligada, pelo mascaramento de PII.
  let safe = sanitizer.sanitize(result)
  if (pii) {
    const view = await import('@vvpost/core/pii-people')
    safe = {
      ...safe,
      scenarios: safe.scenarios.map((r) => view.peopleScenarioReport(r, pii)),
      flows: safe.flows.map((f) => ({ ...f, report: view.peopleFlowReport(f.report, pii) }))
    }
  }
  const summary = summarize(safe)
  if (values.strict && safe.issues.length && summary.outcome !== 'canceled') summary.outcome = 'error'

  const color = io.isTTY && !values['no-color'] && io.env['NO_COLOR'] === undefined
  if (values.json !== '-') io.stdout(sanitizer.text(prettyReport(safe, summary, { color, quiet: !!values.quiet })))
  const targets = {
    ...(values.json !== undefined && { json: values.json }),
    ...(values.junit !== undefined && { junit: values.junit }),
    ...(values.html !== undefined && { html: values.html }),
    ...(values.markdown !== undefined && { markdown: values.markdown }),
    ...(values['report-url'] !== undefined && { url: values['report-url'] })
  }
  const git = Object.keys(targets).length || values.baseline !== undefined || record(values) ? await gitInfo(core.workspaceDir, io.env) : undefined
  const comparison = values.baseline !== undefined ? await compareBaseline(io, values, safe, profile, color) : undefined
  if (Object.keys(targets).length) {
    const meta: RunReportMeta = {
      version: CLI_VERSION,
      ...(profile && { profile: { id: profile.id, ...(profile.name && { name: profile.name }) } }),
      ...(describeFilter(values) && { filter: describeFilter(values) }),
      ...(git && { git }),
      ...(comparison && { comparison })
    }
    await writeReports(io, safe, meta, targets, (text) => sanitizer.text(text), summary)
  }
  if (record(values)) await saveHistory(core, sanitizer, io, values, result, summary, pii, profile, git)
  const code = exitCode(summary)
  return values['fail-on-regression'] && comparison ? regressionExitCode(code, comparison) : code
}

const record = (values: Values) => values.history !== undefined || values['history-db'] !== undefined

/** O banco do histórico do CLI: --history-db, $VVPOST_HISTORY_DB ou o vvpost.db do app. */
const historyPath = (io: Io, values: Values) =>
  values['history-db'] !== undefined ? resolve(io.cwd, values['history-db']) : (io.env['VVPOST_HISTORY_DB'] ?? join(defaultUserDataDir(io.env), 'vvpost.db'))

/** O título da execução no histórico: o perfil ou o recorte, com os ambientes. Também identifica "a mesma execução" sem perfil. */
function historyTitle(values: Values, environments: string[], profile?: ExecutionProfile): string {
  return [
    ...(profile ? ['vvpost run', `--profile ${profile.id}`] : ['vvpost run', ...splitList(values.connector), ...(values.flow ?? []), ...(values.tag ?? []).map((x) => `--tag ${x}`)]),
    ...(environments.length ? [`--env ${environments.join(',')}`] : [])
  ].join(' ')
}

/**
 * --baseline: a referência é um relatório JSON salvo ou, com `last`, a última execução do mesmo perfil
 * (ou do mesmo comando) no histórico. Sem referência no histórico, avisa e segue sem comparar.
 */
async function compareBaseline(io: Io, values: Values, result: CliRunResult, profile: ExecutionProfile | undefined, color: boolean) {
  const { summarizeReport, testResults } = await import('@vvpost/core/report')
  const after = testResults(summarizeReport(result))
  const options = {
    ...(profile?.compare?.slowerRatio !== undefined && { slowerRatio: profile.compare.slowerRatio }),
    ...(profile?.compare?.slowerMinMs !== undefined && { slowerMinMs: profile.compare.slowerMinMs })
  }
  let before: Parameters<typeof compareWith>[0] | null
  if (values.baseline === 'last') {
    const { runSelection } = await import('../history/selection')
    const title = historyTitle(values, result.environments, profile)
    const selection = runSelection({ source: 'cli', title, ...(profile ? { profileId: profile.id } : { selection: `cli:${title}` }) })
    const path = historyPath(io, values)
    try {
      before = existsSync(path) ? await baselineFromHistory(path, selection) : null
    } catch (err) {
      throw new UsageError(t('--baseline last: não deu para ler o histórico em {path}: {message}', { path, message: (err as Error).message }))
    }
    if (!before) {
      io.stderr(`vvpost: ${t('--baseline last: nenhuma execução anterior de "{title}" no histórico; nada a comparar (grave com --history)', { title })}\n`)
      return undefined
    }
  } else {
    try {
      before = await baselineFromFile(io.cwd, values.baseline!)
    } catch (err) {
      if (err instanceof BaselineError) throw new UsageError(`--baseline: ${err.message}`)
      throw err
    }
  }
  const comparison = compareWith(before, after, options)
  if (values.json !== '-') io.stdout(comparisonText(comparison, { color }))
  return comparison
}

/** --tag, --exclude-tag, --skip e --filter; um erro na expressão é erro de uso (código 2). */
function runFilter(values: Values): TestFilter | undefined {
  const filter: TestFilter = {
    ...(values.tag?.length && { tags: splitList(values.tag) }),
    ...(values['exclude-tag']?.length && { excludeTags: splitList(values['exclude-tag']) }),
    ...(values.skip?.length && { skip: splitList(values.skip) }),
    ...(values.filter?.trim() && { expression: values.filter })
  }
  if (!Object.keys(filter).length) return undefined
  try {
    compileFilter(filter)
  } catch (err) {
    if (err instanceof TestFilterError) throw new UsageError(err.message)
    throw err
  }
  return filter
}

/** O mascaramento de dados pessoais para pessoas no vvpost run, ou null (docs/security-model.md). */
async function cliPeopleMasker(core: CoreSession): Promise<PiiMasker | null> {
  const [ws, { peopleMasker }, { featureDenial }] = await Promise.all([core.load(), import('@vvpost/core/pii'), import('@vvpost/core/policy/features')])
  return peopleMasker(ws, [ws.dir, ...(ws.root ? [ws.root] : [])], featureDenial('piiVisible') !== null)
}

/** Corpo guardado por requisição no histórico do CLI (o padrão do app). */
const HISTORY_BODY_LIMIT = 256 * 1024

/**
 * `--history`: a execução vai para o mesmo banco SQLite do app (ou `--history-db`), com as
 * requisições de todos os lotes e fluxos, mascaradas pelo mesmo sanitizer da saída. Uma
 * falha aqui avisa no stderr e não muda o código de saída.
 */
async function saveHistory(
  core: CoreSession,
  sanitizer: SecretSanitizer,
  io: Io,
  values: Values,
  result: Awaited<ReturnType<typeof runWorkspace>>,
  summary: ReturnType<typeof summarize>,
  pii: PiiMasker | null,
  profile?: ExecutionProfile,
  git?: RunReportMeta['git']
): Promise<void> {
  const level = (values.history ?? 'headers') as 'off' | 'metadata' | 'headers' | 'full'
  if (level === 'off') return
  const path = historyPath(io, values)
  const title = historyTitle(values, result.environments, profile)
  try {
    await mkdir(dirname(path), { recursive: true })
    const [{ openHistoryStore }, { cliRun }] = await Promise.all([import('../history/store'), import('../history/record')])
    const store = await openHistoryStore(path)
    try {
      const origin = { ...(profile && { profileId: profile.id }), ...(git && { git }), ...(result.excluded && { excluded: result.excluded }) }
      await store.addRun(cliRun(result, summary, core.takeRecorded('cli'), title, origin), { sanitizer, level, ...(pii && { pii }) })
    } finally {
      await store.close()
    }
  } catch (err) {
    io.stderr(`vvpost: ${t('não foi possível gravar o histórico em {path}: {message}', { path, message: sanitizer.text((err as Error).message) })}\n`)
  }
}

async function migrateCommand(dir: string, io: Io, values: Values): Promise<number> {
  if (values.obk || values['to-json']) return migrateObkCommand(dir, io, values)
  const only = splitList(values.connector)
  const { migrateWorkspace } = await import('../project/migrate')
  const { plan, result } = await migrateWorkspace(dir, { dryRun: !!values['dry-run'], ...(only.length && { connectors: only }) })
  const changes = (result?.changes ?? []).map(({ path, action }) => ({ path, action }))
  const errors = result?.errors ?? []
  if (values.json === '-') {
    io.stdout(`${JSON.stringify({ dryRun: !!values['dry-run'], ok: !errors.length, converted: plan.converted, schemas: plan.schemas, skipped: plan.skipped, changes, errors }, null, 2)}\n`)
    return errors.length ? 2 : 0
  }
  for (const e of errors) io.stderr(`vvpost: ${e.message}\n`)
  if (errors.length) {
    io.stderr(`vvpost: ${t('nada foi gravado')}\n`)
    return 2
  }
  const verb = { create: t('cria'), update: t('muda'), delete: t('apaga') }
  const out: string[] = []
  const n = plan.converted.length
  if (n) out.push(values['dry-run'] ? t('Converteria {n} conector.', { n, plural: 'Converteria {n} conectores.' }) : t('{n} conector convertido.', { n, plural: '{n} conectores convertidos.' }))
  else out.push(t('Nenhum conector para converter.'))
  if (plan.schemas.length) {
    const list = plan.schemas.map((s) => t('{name} ({n} cópias)', { name: s.name, n: s.uses })).join(', ')
    const m = plan.schemas.length
    out.push(
      values['dry-run']
        ? t('Compartilharia {n} schema repetido em schemas/: {list}.', { n: m, list, plural: 'Compartilharia {n} schemas repetidos em schemas/: {list}.' })
        : t('{n} schema repetido compartilhado em schemas/: {list}.', { n: m, list, plural: '{n} schemas repetidos compartilhados em schemas/: {list}.' })
    )
  }
  if (changes.length) out.push(t('Arquivos:'), ...changes.map((c) => `  ${verb[c.action]} ${c.path}`))
  if (plan.skipped.length) out.push('', t('Ficam no formato antigo:'), ...plan.skipped.map((s) => `  ${s.id}${s.file ? ` (${s.file})` : ''}: ${s.reason}`))
  io.stdout(`${out.join('\n')}\n`)
  return 0
}

/** `vvpost migrate --obk`: os arquivos do projeto em JSON viram o par em .obk (project/migrate-obk.ts). */
async function migrateObkCommand(dir: string, io: Io, values: Values): Promise<number> {
  const { migrateToJson, migrateToObk } = await import('../project/migrate-obk')
  const dryRun = !!values['dry-run']
  const back = !!values['to-json']
  const { converted, skipped } = await (back ? migrateToJson : migrateToObk)(dir, { dryRun })
  if (values.json === '-') {
    io.stdout(`${JSON.stringify({ dryRun, converted, skipped }, null, 2)}\n`)
    return 0
  }
  const n = converted.length
  const out = [
    back
      ? n
        ? dryRun
          ? t('Converteria {n} arquivo para JSON.', { n, plural: 'Converteria {n} arquivos para JSON.' })
          : t('{n} arquivo convertido para JSON.', { n, plural: '{n} arquivos convertidos para JSON.' })
        : t('Nenhum arquivo em .obk para converter.')
      : n
        ? dryRun
          ? t('Converteria {n} arquivo para .obk.', { n, plural: 'Converteria {n} arquivos para .obk.' })
          : t('{n} arquivo convertido para .obk.', { n, plural: '{n} arquivos convertidos para .obk.' })
        : t('Nenhum arquivo em JSON para converter.'),
    ...converted.map((c) => `  ${c.from} → ${c.to}`)
  ]
  if (skipped.length) out.push('', back ? t('Ficam em .obk:') : t('Ficam em JSON:'), ...skipped.map((s) => `  ${s.file}: ${s.reason}`))
  io.stdout(`${out.join('\n')}\n`)
  return 0
}

function projectsCommand(dir: string, io: Io, asJson: boolean): number {
  const layout = projectLayout(dir)
  const current = layout.current?.id ?? null
  if (asJson) {
    io.stdout(`${JSON.stringify({ workspace: layout.root, current, projects: layout.projects, issues: layout.issues }, null, 2)}\n`)
    return 0
  }
  const out = [`Workspace ${layout.root}`, '']
  if (!layout.projects.length) out.push(t('Sem projetos: o workspace é um projeto só (crie uma subpasta com vvpost.project.json para separar).'))
  else {
    out.push(t('Projetos:'))
    for (const p of layout.projects) {
      const ref = p.reference ? `, ${t('referência só para leitura: {source}', { source: [p.reference.workspace, p.reference.openapi].filter(Boolean).join(t(' ou ')) })}` : ''
      const git = p.git?.repo ? t('Git: {repo}', { repo: p.git.repo }) : p.git?.pasta ? t('Git: próprio, em {pasta}', { pasta: p.git.pasta }) : t('Git: o da raiz')
      out.push(`  ${p.id === current ? '*' : ' '} ${p.id}  ${p.name}  (${p.folder}/${ref})  ${git}`)
    }
    out.push(`  ${current ? ' ' : '*'} ${t('Compartilhado  (o resto da pasta, visível em todos os projetos)')}`)
  }
  if (layout.issues.length) out.push('', t('Arquivos ignorados:'), ...layout.issues.map((i) => `  ${i.file}: ${i.message}`))
  io.stdout(`${out.join('\n')}\n`)
  return 0
}

async function list(core: CoreSession, io: Io, asJson: boolean): Promise<number> {
  const ws = await core.load()
  const flows = await core.loadFlows()
  const connectors = [...ws.connectors.keys()].sort().map((id) => {
    try {
      const resolved = resolveConnector(id, ws.connectors)
      const scenarios = resolved.endpoints.flatMap((e) => (e.scenarios ?? []).map((s) => `${e.id}/${s.id}`))
      return { id, name: resolved.name, file: ws.connectorFiles.get(id)!, scenarios }
    } catch (err) {
      return { id, name: ws.connectors.get(id)!.name, file: ws.connectorFiles.get(id)!, scenarios: [], error: (err as Error).message }
    }
  })
  const environments = [...ws.environments.values()].map((e) => ({ id: e.id, name: e.name }))
  const flowList = plainFlows(flows, ws.flowSources).map((f) => ({ id: f.flow.id, name: f.flow.name, file: f.file, nodes: f.flow.nodes.length }))
  const issues = [...ws.issues, ...flows.issues]
  if (asJson) {
    io.stdout(
      `${JSON.stringify({ workspace: ws.dir, ...(ws.project && { project: ws.project.id }), connectors, environments, flows: flowList, issues }, null, 2)}\n`
    )
    return 0
  }
  const out = [`Workspace ${ws.dir}${ws.project ? `  (${t('projeto {id}', { id: ws.project.id })})` : ''}`, '', t('Conectores:')]
  for (const c of connectors) {
    out.push(`  ${c.id}  ${t('{n} cenário', { n: c.scenarios.length, plural: '{n} cenários' })}  (${c.file})${c.error ? `  ${t('erro:')} ${c.error}` : ''}`)
    for (const s of c.scenarios) out.push(`    ${s}`)
  }
  const none = `  ${t('(nenhum)')}`
  if (!connectors.length) out.push(none)
  out.push('', t('Ambientes:'), ...(environments.length ? environments.map((e) => `  ${e.id}  ${e.name}`) : [none]))
  out.push('', t('Fluxos:'), ...(flowList.length ? flowList.map((f) => `  ${f.id}  ${t('{n} nó', { n: f.nodes, plural: '{n} nós' })}  (${f.file})`) : [none]))
  if (issues.length) out.push('', t('Arquivos ignorados:'), ...issues.map((i) => `  ${i.file}: ${i.message}`))
  io.stdout(`${out.join('\n')}\n`)
  return 0
}

/**
 * Confere o workspace como o CI precisa: JSON, schemas e herança, e também o que deixaria a
 * documentação para trás (docs/architecture.md, "Uma definição só"): seção {#id} do .md de um
 * conector sem endpoint, diretiva do documento do projeto apontando para o que não existe e
 * corpo padrão fora do bodySchema. Corpo de cenário fora do schema é só aviso (teste negativo
 * manda corpo inválido de propósito), e com --strict também conta.
 */
/**
 * vvpost guard: o leak guard do commit pelo app (leak-guard.ts) para commits feitos fora dele,
 * no terminal, na IDE ou como hook de pre-commit. Sai com 1 se achar segredo e 2 sem Git.
 */
async function guardCommand(workspaceDir: string, io: Io, values: Values): Promise<number> {
  const json = values.json === '-'
  try {
    if (values.install) {
      const r = await installPreCommitHook(workspaceDir, io.self ?? null)
      const said = { installed: t('Hook de pre-commit instalado'), updated: t('Hook de pre-commit atualizado'), unchanged: t('Hook de pre-commit já estava instalado') }[r.status]
      if (json) io.stdout(`${JSON.stringify(r)}\n`)
      else io.stdout(`${said}: ${r.file}\n${t('Cada commit, de qualquer ferramenta, passa pelo vvpost guard.')}\n`)
      return 0
    }
    const r = await guardRepository(workspaceDir, { all: values.all === true })
    if (json) io.stdout(`${JSON.stringify({ ok: !r.leaks.length, checked: r.checked.length, leaks: r.leaks })}\n`)
    else if (r.leaks.length) io.stderr(`${describeLeaks(r.leaks)}\n`)
    else io.stdout(`vvpost guard: ${t('{n} arquivo conferido, nenhum segredo.', { n: r.checked.length, plural: '{n} arquivos conferidos, nenhum segredo.' })}\n`)
    return r.leaks.length ? 1 : 0
  } catch (err) {
    io.stderr(`vvpost guard: ${(err as Error).message}\n`)
    return 2
  }
}

async function validate(core: CoreSession, io: Io, strict = false, lint?: { ruleset?: string; failOn: LintLevel }): Promise<number> {
  const ws = await core.load()
  const flows = await core.loadFlows()
  const { problems, warnings } = await workspaceProblems(ws, flows, strict)
  for (const message of await core.pluginProblems(ws, flows)) problems.push({ file: 'plugins', message })
  // Perfis de execução: arquivo inválido ou perfil que não roda é problema; o que ficou velho, aviso.
  try {
    for (const p of (await loadProfiles(ws.dir))?.profiles ?? []) {
      const check = checkProfile(p, ws, flows)
      for (const message of check.errors) problems.push({ file: PROFILES_FILE, message: t('perfil "{id}": {message}', { id: p.id, message }) })
      for (const message of check.warnings) warnings.push({ file: PROFILES_FILE, message: t('perfil "{id}": {message}', { id: p.id, message }) })
    }
  } catch (err) {
    problems.push({ file: PROFILES_FILE, message: (err as Error).message })
  }
  if (lint) {
    // O lint lê os arquivos como estão (sem os valores do CI), como o vvpost lint.
    const [{ lintWorkspace }, { RulesetError }] = await Promise.all([import('../lint'), import('@vvpost/core/lint')])
    try {
      const result = await lintWorkspace(ws.dir, { ...(lint.ruleset && { ruleset: lint.ruleset }) })
      for (const issue of result.issues) warnings.push({ file: result.ruleset ?? 'lint', message: issue })
      // Reprova o achado do nível de --fail-on para cima (error; com --strict, warn); o aviso abaixo dele só aparece.
      const fails = (sev: string) => {
        const i = LINT_LEVELS.indexOf(sev as LintLevel)
        return i >= 0 && i <= LINT_LEVELS.indexOf(lint.failOn)
      }
      for (const f of result.findings) {
        if (!fails(f.severity) && f.severity !== 'warn') continue
        const issue = { file: `${f.file}${f.line !== undefined ? `:${f.line}` : ''}`, message: `[${f.code}] ${f.label ? `${f.label}: ` : ''}${f.message}` }
        ;(fails(f.severity) ? problems : warnings).push(issue)
      }
    } catch (err) {
      if (!(err instanceof RulesetError)) throw err
      problems.push({ file: 'lint', message: err.message })
    }
  }
  for (const p of problems) io.stderr(`${p.file}: ${p.message}\n`)
  for (const w of warnings) io.stderr(`${t('aviso:')} ${w.file}: ${w.message}\n`)
  io.stdout(
    problems.length
      ? `${t('{n} problema no workspace {dir}', { n: problems.length, dir: ws.dir, plural: '{n} problemas no workspace {dir}' })}\n`
      : `${t('Workspace ok: {connectors}, {environments}, {flows}', { connectors: t('{n} conector', { n: ws.connectors.size, plural: '{n} conectores' }), environments: t('{n} ambiente', { n: ws.environments.size, plural: '{n} ambientes' }), flows: t('{n} fluxo', { n: flows.flows.length, plural: '{n} fluxos' }) })}\n`
  )
  return problems.length ? 2 : 0
}

async function exportCommand(dir: string, io: Io, values: Values): Promise<number> {
  if (values.format === 'zip') return exportArchiveCommand(dir, io, values)
  const format = (values.format ?? 'vvpost') as ExportFormat
  if (!['vvpost', 'postman', 'openapi'].includes(format)) {
    io.stderr(`vvpost: ${t('--format "{format}" (use vvpost, postman, openapi ou zip)', { format })}\n`)
    return 2
  }
  const filters = {
    connectors: splitList(values.connector),
    endpoints: splitList(values.endpoint),
    environments: splitList(values.env),
    flows: splitList(values.flow)
  }
  const partial = Object.values(filters).some((l) => l.length)
  try {
    const result = await exportAs(
      dir,
      {
        format,
        ...(partial && filters),
        ...(values['no-scenarios'] && { scenarios: false }),
        ...(values['no-docs'] && { docs: false })
      },
      { name: values.name ?? basename(dir), generator: `vvpost CLI ${CLI_VERSION}`, yaml: /\.ya?ml$/i.test(values.out ?? '') }
    )
    for (const w of result.warnings) io.stderr(`${t('aviso:')} ${w}\n`)
    const [main, ...extra] = result.files
    if (values.out === '-') {
      if (extra.length) io.stderr(`${t('aviso:')} ${t('{n} ambiente do Postman não vai para o stdout; use --out <arquivo>', { n: extra.length, plural: '{n} ambientes do Postman não vão para o stdout; use --out <arquivo>' })}\n`)
      io.stdout(main.text)
      return 0
    }
    const target = resolve(io.cwd, values.out ?? `${basename(dir)}${main.suffix}`)
    // Os ambientes do Postman vão ao lado da coleção, com o mesmo começo de nome.
    const stem = target.endsWith(main.suffix) ? target.slice(0, -main.suffix.length) : target.replace(/\.json$/i, '')
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, main.text)
    for (const f of extra) await writeFile(`${stem}${f.suffix}`, f.text)
    const s = result.summary
    const counts = [t('{n} conector', { n: s.connectors, plural: '{n} conectores' }), t('{n} endpoint', { n: s.endpoints, plural: '{n} endpoints' })]
    if (format === 'vvpost') {
      counts.push(
        t('{n} cenário', { n: s.scenarios, plural: '{n} cenários' }),
        t('{n} ambiente', { n: s.environments, plural: '{n} ambientes' }),
        t('{n} fluxo', { n: s.flows, plural: '{n} fluxos' }),
        t('{n} documentação', { n: s.docs, plural: '{n} documentações' })
      )
    } else if (extra.length) counts.push(t('{n} ambiente do Postman ao lado', { n: extra.length, plural: '{n} ambientes do Postman ao lado' }))
    const what = counts.join(', ')
    const label =
      format === 'vvpost'
        ? t('Pacote gravado em {target}: {what}', { target, what })
        : format === 'postman'
          ? t('Coleção do Postman gravada em {target}: {what}', { target, what })
          : t('Spec OpenAPI gravada em {target}: {what}', { target, what })
    io.stdout(`${label}\n`)
    for (const f of extra) io.stdout(`  ${stem}${f.suffix}\n`)
    return 0
  } catch (err) {
    io.stderr(`vvpost: ${(err as Error).message}\n`)
    return err instanceof ExportError ? 1 : 2
  }
}

const isZip = (file: string) => /\.zip$/i.test(file)

const archiveCounts = (s: ArchiveSummary) =>
  [
    s.projects && t('{n} projeto', { n: s.projects, plural: '{n} projetos' }),
    t('{n} conector', { n: s.connectors, plural: '{n} conectores' }),
    t('{n} fluxo', { n: s.flows, plural: '{n} fluxos' }),
    t('{n} ambiente', { n: s.environments, plural: '{n} ambientes' }),
    t('{n} Markdown', { n: s.docs }),
    t('{n} arquivo', { n: s.files, plural: '{n} arquivos' })
  ]
    .filter(Boolean)
    .join(', ')

/** vvpost export --format zip: a pasta do projeto (ou do workspace inteiro, na raiz) num .vvpost.zip. */
async function exportArchiveCommand(dir: string, io: Io, values: Values): Promise<number> {
  const filters = ['connector', 'endpoint', 'env', 'flow'] as const
  const used = filters.find((f) => values[f]?.length)
  if (used || values['no-scenarios'] || values['no-docs']) {
    io.stderr(`vvpost: ${t('--format zip leva a pasta inteira; --{option} vale só para o pacote, o Postman e o OpenAPI', { option: used ?? (values['no-scenarios'] ? 'no-scenarios' : 'no-docs') })}\n`)
    return 2
  }
  const { exportArchive, ArchiveExportError, ARCHIVE_SUFFIX } = await import('../bundle/archive')
  try {
    const result = await exportArchive(dir, 'project', { ...(values.name && { name: values.name }), generator: `vvpost CLI ${CLI_VERSION}` })
    for (const w of result.warnings) io.stderr(`${t('aviso:')} ${w}\n`)
    const target = resolve(io.cwd, values.out ?? `${basename(result.folder)}${ARCHIVE_SUFFIX}`)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, result.data)
    const counts = archiveCounts(result.summary)
    const pending = result.summary.pendingSecrets
    io.stdout(
      (result.manifest.kind === 'project'
        ? t('Zip do projeto {id} gravado em {target}: {counts}', { id: result.manifest.project?.id ?? result.manifest.name, target, counts })
        : t('Zip do workspace gravado em {target}: {counts}', { target, counts })) +
        (pending ? `; ${t('{n} segredo sem valor', { n: pending, plural: '{n} segredos sem valor' })}` : '') +
        '\n'
    )
    return 0
  } catch (err) {
    io.stderr(`vvpost: ${(err as Error).message}\n`)
    return err instanceof ArchiveExportError && err.leak ? 1 : 2
  }
}

/**
 * vvpost import <zip>: numa pasta vazia, abre como workspace; num workspace, entra como projeto
 * novo (--as troca o id, --name o nome). Nada que já existe é sobrescrito.
 */
async function importArchiveCommand(folder: string, dir: string, io: Io, values: Values, files: string[]): Promise<number> {
  if (files.length !== 1) {
    io.stderr(`vvpost: ${t('importe um .zip por vez, sem outros arquivos junto')}\n`)
    return 2
  }
  const archive = await import('../bundle/archive')
  try {
    const file = resolve(io.cwd, files[0]!)
    const read = archive.readWorkspaceArchive(await readFile(file), basename(file))
    const empty = readdirSync(folder).length === 0
    const wanted = { ...(values.as && { id: values.as }), ...(values.name && { name: values.name }) }
    let plan: { mode: 'workspace' | 'project'; dir: string }
    if (empty) plan = { mode: 'workspace', dir: folder }
    else {
      const target = archive.projectTarget(read, projectLayout(dir).root, wanted)
      if (target.blocked) throw new Error(`${target.blocked} (${t('numa pasta vazia: --workspace <pasta nova>')})`)
      if (target.taken) throw new Error(`${target.taken}; ${t('use --as <outro-id>')}`)
      plan = { mode: 'project', dir: join(projectLayout(dir).root, target.id) }
    }
    if (values['dry-run']) {
      for (const w of read.warnings) io.stderr(`${t('aviso:')} ${w}\n`)
      const vars = { dir: plan.dir, counts: archiveCounts(read.summary) }
      io.stdout(`${plan.mode === 'workspace' ? t('Mudaria: workspace novo em {dir}: {counts}', vars) : t('Mudaria: projeto novo em {dir}: {counts}', vars)}\n`)
      return 0
    }
    const result =
      plan.mode === 'workspace' ? await archive.importArchiveAsWorkspace(read, folder) : await archive.importArchiveAsProject(read, dir, wanted)
    for (const w of result.warnings) io.stderr(`${t('aviso:')} ${w}\n`)
    const vars = { dir: result.dir, counts: archiveCounts(read.summary) }
    const pending = result.pendingSecrets
    io.stdout(
      [
        plan.mode === 'workspace' ? t('Workspace aberto do zip em {dir}: {counts}', vars) : t('Projeto importado do zip em {dir}: {counts}', vars),
        ...(pending
          ? [
              t('{n} segredo sem valor: preencha no módulo Secrets do app ou passe {prefix}<VAR> no CI', {
                n: pending,
                prefix: SECRET_ENV_PREFIX,
                plural: '{n} segredos sem valor: preencha no módulo Secrets do app ou passe {prefix}<VAR> no CI'
              })
            ]
          : [])
      ].join('\n') + '\n'
    )
    return 0
  } catch (err) {
    io.stderr(`vvpost: ${(err as Error).message}\nvvpost: ${t('nada foi gravado')}\n`)
    return 2
  }
}

/** Escopo do vvpost docs: --connector, --endpoint e --scenario, com as formas curtas c/e e e/s. */
function docsScope(values: Values): DocScope {
  const one = (name: 'connector' | 'endpoint' | 'scenario') => {
    const list = splitList(values[name])
    if (list.length > 1) throw new UsageError(t('--{name}: o docs documenta um item por vez', { name }))
    return list[0]
  }
  let connector = one('connector')
  let endpoint = one('endpoint')
  let scenario = one('scenario')
  if (endpoint?.includes('/')) {
    const at = endpoint.lastIndexOf('/')
    connector ??= endpoint.slice(0, at)
    endpoint = endpoint.slice(at + 1)
  }
  if (scenario?.includes('/')) {
    const at = scenario.lastIndexOf('/')
    endpoint ??= scenario.slice(0, at)
    scenario = scenario.slice(at + 1)
  }
  if (scenario && !endpoint) throw new UsageError(t('--scenario precisa do endpoint: --endpoint <id> ou --scenario <endpoint>/<cenário>'))
  if (endpoint && !connector) throw new UsageError(t('--endpoint precisa do conector: --connector <id> ou --endpoint <conector>/<endpoint>'))
  if (scenario) return { kind: 'request', connectorId: connector!, endpointId: endpoint!, scenarioId: scenario }
  if (endpoint) return { kind: 'endpoint', connectorId: connector!, endpointId: endpoint }
  if (connector) return { kind: 'connector', connectorId: connector }
  return { kind: 'project' }
}

async function docsCommand(dir: string, io: Io, values: Values): Promise<number> {
  try {
    const scope = docsScope(values)
    const [{ loadWorkspace }, { loadFlows }, docs] = await Promise.all([
      import('@vvpost/core/connectors/workspace'),
      import('@vvpost/core/flows/workspace'),
      import('@vvpost/core/docs')
    ])
    const ws = await loadWorkspace(dir)
    const flows = await loadFlows(dir)
    const options = { projectName: basename(dir), generator: `vvpost CLI ${CLI_VERSION}` }
    const { document, markdown: reference } = await docs.generateDocumentation(ws, flows, scope, options)
    for (const i of document.issues) io.stderr(`${t('aviso:')} ${i.file}: ${i.message}\n`)
    // O documento do projeto (docs/projeto.md, com o modelo do vvpost.docs.json) é a documentação do projeto.
    let markdown = reference
    let failed = false
    if (scope.kind === 'project' && !values.generated) {
      const project = await docs.loadDocsProject(dir)
      for (const i of project.configIssues) io.stderr(`${t('aviso:')} ${i.file}: ${i.message}\n`)
      if (project.source !== null) {
        const composed = await docs.composeDocumentation(ws, flows, {
          ...options,
          source: project.source,
          sourceFile: project.sourceFile,
          config: project.config
        })
        for (const d of composed.diagnostics) io.stderr(`${d.severity === 'error' ? t('erro:') : t('aviso:')} ${d.file}:${d.line}: ${d.message}\n`)
        markdown = composed.markdown
        failed = values.strict === true && composed.diagnostics.some((d) => d.severity === 'error')
      }
    }
    if (values.out === '-') {
      io.stdout(markdown)
      return failed ? 1 : 0
    }
    const target = resolve(io.cwd, values.out ?? `${basename(dir)}.docs.md`)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, markdown)
    const endpoints = document.connectors.reduce((n, c) => n + c.endpoints.length, 0)
    io.stdout(
      `${t('Documentação ({scope}) gravada em {target}: {connectors}, {endpoints}', {
        scope: document.scopeLabel.toLowerCase(),
        target,
        connectors: t('{n} conector', { n: document.connectors.length, plural: '{n} conectores' }),
        endpoints: t('{n} endpoint', { n: endpoints, plural: '{n} endpoints' })
      })}\n`
    )
    return failed ? 1 : 0
  } catch (err) {
    io.stderr(`vvpost: ${(err as Error).message}\n`)
    return 2
  }
}

/** vvpost docs templates: os modelos de documentação que o init e o editor do app oferecem. */
async function docsTemplatesCommand(dir: string, io: Io): Promise<number> {
  const docs = await import('@vvpost/core/docs')
  const { templates, issues } = await docs.listDocTemplates(dir)
  for (const tpl of templates) {
    const id = tpl.origin === 'builtin' ? tpl.id.slice('builtin:'.length) : tpl.id
    io.stdout(`${id.padEnd(28)} ${tpl.name}\n${' '.repeat(29)}${tpl.description}\n`)
  }
  for (const i of issues) io.stderr(`${t('aviso:')} ${i.file}: ${i.message}\n`)
  return 0
}

/**
 * vvpost docs types: os tipos de documento dos plugins ligados (contributes.docTypes), com a página-base, as seções que
 * ela exige, as figuras e, com --json -, o guia de quem escreve. Uma página com `type: <id>` herda a base do tipo.
 */
async function docsTypesCommand(io: Io, json: boolean): Promise<number> {
  const docs = await import('@vvpost/core/docs')
  const { readPluginText } = await import('@vvpost/core/docs/plugin-files')
  const out: { id: string; plugin: string; title: string; description?: string; base: string; requires: string[]; figures?: Record<string, number>; guide?: string; guideFile?: string; rulesFile?: string; rules?: { name: string; description?: string }[]; outputFile?: string; output?: Record<string, unknown>; issues?: string[] }[] = []
  for (const type of await docs.loadDocTypes()) {
    const issues: string[] = []
    const read = (rel: string) => readPluginText(rel).catch((err: Error) => (issues.push(err.message), undefined))
    const base = await read(type.base)
    const guide = type.guide ? await read(type.guide) : undefined
    const requires = (docs.pageHeader(base ?? '')?.fields['requires'] ?? '').split(/[,;]/).map((x) => x.trim()).filter(Boolean)
    // As regras do lint do tipo, pelo nome com que o achado sai e o time desliga (<plugin>/<tipo>/<regra>).
    const rulesText = type.rules ? await read(type.rules) : undefined
    let rules: { name: string; description?: string }[] | undefined
    if (rulesText !== undefined) {
      try {
        const data = (await import('yaml')).parse(rulesText) as { rules?: Record<string, { description?: unknown; message?: unknown }> } | null
        rules = Object.entries(data?.rules ?? {}).map(([name, def]) => {
          const text = typeof def?.description === 'string' ? def.description : typeof def?.message === 'string' ? def.message : undefined
          return { name: `${type.pluginId}/${type.id}/${name}`, ...(text && { description: text }) }
        })
      } catch (err) {
        issues.push(`${type.rules}: ${(err as Error).message}`)
      }
    }
    // O formato da saída do tipo (capa, página, design...), já com os caminhos do design como plugin:<id>/...
    const output = type.output ? await docs.readTypeOutput(type.output) : undefined
    if (output) issues.push(...output.issues)
    out.push({
      id: type.id,
      plugin: type.pluginId,
      title: type.title,
      ...(type.description && { description: type.description }),
      base: type.base,
      requires,
      ...(type.figures?.min && { figures: type.figures.min }),
      ...(type.guide && { guideFile: type.guide }),
      ...(guide !== undefined && { guide }),
      ...(type.rules && { rulesFile: type.rules }),
      ...(rules && { rules }),
      ...(type.output && { outputFile: type.output }),
      ...(output && Object.keys(output.config).length && { output: output.config as Record<string, unknown> }),
      ...(issues.length && { issues })
    })
  }
  if (json) {
    io.stdout(`${JSON.stringify({ types: out }, null, 2)}\n`)
    return 0
  }
  if (!out.length) io.stdout(`${t('Nenhum plugin ligado traz tipos de documento (contributes.docTypes).')}\n`)
  for (const type of out) {
    io.stdout(`${type.id.padEnd(28)} ${type.title} (${type.plugin})\n`)
    if (type.description) io.stdout(`${' '.repeat(29)}${type.description}\n`)
    io.stdout(`${' '.repeat(29)}${t('base: {base}', { base: type.base })}\n`)
    if (type.requires.length) io.stdout(`${' '.repeat(29)}${t('exige: {sections}', { sections: type.requires.join(', ') })}\n`)
    if (type.figures) io.stdout(`${' '.repeat(29)}${t('figuras: {figures}', { figures: Object.entries(type.figures).map(([v, n]) => `${n}× vista=${v}`).join(', ') })}\n`)
    if (type.guideFile) io.stdout(`${' '.repeat(29)}${t('guia: {file} (o texto sai com --json -)', { file: type.guideFile })}\n`)
    if (type.rules?.length) io.stdout(`${' '.repeat(29)}${t('regras: {rules}', { rules: type.rules.map((r) => r.name).join(', ') })}\n`)
    if (type.output) io.stdout(`${' '.repeat(29)}${t('saída: {fields}', { fields: Object.keys(type.output).join(', ') })}\n`)
    for (const issue of type.issues ?? []) io.stderr(`${t('aviso:')} ${type.id}: ${issue}\n`)
  }
  return 0
}

/** vvpost connect: o servidor MCP em cada cliente de IA e a regra do VVPost no repositório de código. */
async function connectCommand(dir: string, io: Io, values: Values, repoArg: string | undefined): Promise<number> {
  const [{ AGENT_CLIENTS, connectRepo, detectClients }, docs] = await Promise.all([import('../mcp/connect'), import('@vvpost/core/docs')])
  const target = resolve(io.cwd, repoArg ?? '.')
  if (!existsSync(target) || !statSync(target).isDirectory()) {
    io.stderr(`vvpost: ${t('repositório não encontrado: {target}', { target })}\n`)
    return 2
  }
  const repo = await docs.codeRepoRoot(target)
  const known = AGENT_CLIENTS.map((c) => c.id)
  const asked = splitList(values.client)
  const unknown = asked.filter((c) => !known.includes(c as never))
  if (unknown.length) {
    io.stderr(`vvpost: ${t('cliente desconhecido: {clients} (use {known})', { clients: unknown.join(', '), known: known.join(', ') })}\n`)
    return 2
  }
  const layout = projectLayout(dir)
  if (repo === layout.root) {
    io.stderr(`vvpost: ${t('o repositório e o workspace são a mesma pasta; rode na pasta do workspace (ou com --workspace) e passe o repositório de código')}\n`)
    return 2
  }
  const project = layout.current?.id
  const clients = asked.length ? (asked as typeof known) : await detectClients(repo)
  let endpoint: import('../mcp/connect').McpEndpoint
  if (values.http !== undefined) {
    endpoint = { transport: 'http', url: values.http.replace(/\/+(mcp)?\/?$/, ''), ...(io.env['VVPOST_MCP_TOKEN'] && { token: true }) }
  } else {
    if (!io.self?.[1]) {
      io.stderr(`vvpost: ${t('não achei o servidor MCP ao lado do CLI; use --http com o servidor do app')}\n`)
      return 2
    }
    const server = join(dirname(io.self[1]), 'mcp.js')
    // Fora do Node (o CLI dentro do app), o Electron roda o servidor como Node.
    const electron = !/^node(\.exe)?$/i.test(basename(io.self[0]!))
    endpoint = {
      transport: 'stdio',
      command: io.self[0]!,
      args: [server, '--workspace', layout.root, ...(project ? ['--project', project] : []), '--repo', repo],
      ...(electron && { env: { ELECTRON_RUN_AS_NODE: '1' } })
    }
  }
  try {
    const steps = await connectRepo({ repo, workspace: layout.root, ...(project && { project }), clients, endpoint, dryRun: !!values['dry-run'] })
    const dry = !!values['dry-run']
    const verb = { created: dry ? t('criaria') : t('criado'), updated: dry ? t('atualizaria') : t('atualizado'), unchanged: t('já estava'), manual: t('faça à mão') }
    for (const step of steps) {
      const who = step.client === 'rule' ? t('regra') : AGENT_CLIENTS.find((c) => c.id === step.client)!.label
      io.stdout(`${who}: ${verb[step.action]}: ${step.action === 'manual' ? step.command : step.target}\n`)
    }
    if (!dry) {
      io.stdout(
        `${project ? t('Pronto: {repo} está ligado ao VVPost (projeto {project}). Reinicie a sessão do agente para ele ver o servidor e a regra.', { repo, project }) : t('Pronto: {repo} está ligado ao VVPost. Reinicie a sessão do agente para ele ver o servidor e a regra.', { repo })}\n`
      )
    }
    return steps.some((s) => s.action === 'manual') ? 1 : 0
  } catch (err) {
    io.stderr(`vvpost: ${(err as Error).message}\n`)
    return 2
  }
}

/** vvpost docs skills --out <repo>: as receitas por família de tarefa em <repo>/.claude/skills. */
async function docsSkillsCommand(io: Io, values: Values): Promise<number> {
  if (!values.out) {
    io.stderr(`vvpost: ${t('diga o repositório com --out <pasta>')}\n`)
    return 2
  }
  const { installRecipes } = await import('../mcp/skills')
  const { dir, written } = await installRecipes(resolve(io.cwd, values.out))
  io.stdout(written.length ? `${t('{n} receita(s) gravada(s) em {dir}', { n: written.length, dir })}\n` : `${t('{dir} já tem as receitas', { dir })}\n`)
  return 0
}

/** vvpost docs agents: o trecho de CLAUDE.md / AGENTS.md; com --out, acrescenta ao arquivo se ainda não estiver lá. */
async function docsAgentsCommand(io: Io, values: Values): Promise<number> {
  const docs = await import('@vvpost/core/docs')
  const snippet = docs.docsAgentSnippet()
  if (!values.out || values.out === '-') {
    io.stdout(snippet)
    return 0
  }
  const target = resolve(io.cwd, values.out)
  try {
    const { action } = await docs.installAgentSnippet(target)
    io.stdout(
      `${
        action === 'unchanged'
          ? t('{target} já tem o trecho de documentação do VVPost', { target })
          : action === 'appended'
            ? t('Trecho de documentação do VVPost acrescentado a {target}', { target })
            : action === 'updated'
              ? t('Trecho de documentação do VVPost atualizado em {target} (regra de editar fluxos e conectores só pelo MCP)', { target })
            : t('Trecho de documentação do VVPost gravado em {target}', { target })
      }\n`
    )
    return 0
  } catch (err) {
    io.stderr(`vvpost: ${(err as Error).message}\n`)
    return 2
  }
}

/** vvpost docs init: o modelo e o documento de partida, os mesmos do editor do app. */
async function docsInitCommand(dir: string, io: Io, values: Values): Promise<number> {
  try {
    const [{ loadWorkspace }, docs] = await Promise.all([import('@vvpost/core/connectors/workspace'), import('@vvpost/core/docs')])
    const project = await docs.loadDocsProject(dir)
    if (project.configExists || project.source !== null) {
      io.stderr(`vvpost: ${t('o projeto já tem documento ({file}); edite os arquivos ou use o editor do app', { file: project.configExists ? docs.DOCS_CONFIG_FILE : project.sourceFile })}\n`)
      return 2
    }
    const { templates } = await docs.listDocTemplates(dir)
    const wanted = values.template ?? 'api-guide'
    const template = templates.find((tpl) => tpl.id === wanted || tpl.id === `builtin:${wanted}` || tpl.id === `project:${wanted}`)
    if (!template) {
      io.stderr(`vvpost: ${t('modelo "{id}" não existe; veja vvpost docs templates', { id: wanted })}\n`)
      return 2
    }
    const draft = docs.applyDocTemplate(template, { title: values.title ?? t('Documentação de {name}', { name: basename(dir) }) })
    const { files } = await docs.writeDocsProject(await loadWorkspace(dir), draft)
    io.stdout(`${t('Criados {files} com o modelo {template}. Gere com: vvpost docs', { files: files.join(t(' e ')), template: template.name })}\n`)
    return 0
  } catch (err) {
    io.stderr(`vvpost: ${(err as Error).message}\n`)
    return 2
  }
}

const CONFLICT_MODES: readonly ImportConflictMode[] = ['merge', 'rename', 'replace']
const syncText = () => ({ updated: t('mudou na spec'), conflict: t('conflito'), removed: t('saiu da spec') })

/** Lê os arquivos (ou URLs) do import; um que não dá para ler vira erro dele, sem parar os outros. */
async function readSources(files: string[], cwd: string): Promise<[ImportSource[], { file: string; message: string }[]]> {
  const sources: ImportSource[] = []
  const errors: { file: string; message: string }[] = []
  for (const f of files) {
    const location = isUrl(f) ? f : resolve(cwd, f)
    try {
      const data = isUrl(f) ? await fetchImportUrl(f) : await readImportFile(location)
      sources.push({ file: isUrl(f) ? new URL(f).pathname.split('/').pop() || f : basename(f), data, location })
    } catch (err) {
      errors.push({ file: f, message: (err as Error).message })
    }
  }
  return [sources, errors]
}

async function importCommand(dir: string, io: Io, values: Values, files: string[]): Promise<number> {
  if (!files.length && !values.reimport) {
    io.stderr(`vvpost: ${t('diga o que importar: vvpost import <arquivo.vvpost.bundle.json | coleção do Postman | spec OpenAPI | Insomnia | pasta ou .bru do Bruno | .har | .wsdl | URL>...')}\n`)
    return 2
  }
  if (files.length && values.reimport) {
    io.stderr(`vvpost: ${t('--reimport já diz de onde ler a spec; não passe arquivos junto')}\n`)
    return 2
  }
  const mode = (values.conflict ?? 'merge') as ImportConflictMode
  if (!CONFLICT_MODES.includes(mode)) {
    io.stderr(`vvpost: ${t('--conflict {mode}: use merge, rename ou replace', { mode: values.conflict })}\n`)
    return 2
  }
  const prepared = values.reimport
    ? await prepareSpecReimport(dir, values.reimport)
    : await prepareSources(...(await readSources(files, io.cwd)))
  const target = { dir, isWorkspace: true }
  // O mesmo modo para todo id que já existe no projeto.
  const first = await previewImport(prepared, target)
  const all = (list: { key: string; conflict?: ImportConflictMode }[]) =>
    Object.fromEntries(list.filter((x) => x.conflict).map((x) => [x.key, mode]))
  // Reimportação de spec: o padrão do app, com --spec-wins para conflitos e --prune para o que saiu da spec.
  const syncDecisions = Object.fromEntries(
    first.connectors
      .flatMap((c) => c.endpoints)
      .filter((e) => (e.status === 'conflict' && values['spec-wins']) || (e.status === 'removed' && values.prune))
      .map((e) => [e.sync!.key, 'spec' as const])
  )
  const input = {
    conflicts: all(first.connectors.filter((c) => c.origin === 'imported' || c.conflict)),
    environmentConflicts: all(first.environments),
    flowConflicts: all(first.flows),
    syncDecisions
  }
  const preview = await previewImport(prepared, target, input)
  const sync = preview.connectors.flatMap((c) =>
    c.endpoints
      .filter((e) => e.sync)
      .map((e) => ({ endpoint: e.sync!.key, status: e.status, decision: e.sync!.decision, changes: e.sync!.changes.map((ch) => ch.field) }))
  )
  const asJson = values.json === '-'
  const out = {
    sources: preview.sources.map((s) => ({ file: s.file, kind: s.kind })),
    changes: preview.changes,
    secretValues: preview.secretValues,
    ...(sync.length && { sync }),
    warnings: [...preview.warnings, ...preview.notes],
    errors: preview.errors
  }
  if (preview.errors.length) {
    if (asJson) io.stdout(`${JSON.stringify({ ok: false, ...out }, null, 2)}\n`)
    for (const e of preview.errors) io.stderr(`${e.file}: ${e.message}\n`)
    io.stderr(`vvpost: ${t('nada foi gravado')}\n`)
    return 2
  }
  if (!values['dry-run'] && preview.changes.length) await writeImport(prepared, target, input)
  if (asJson) {
    io.stdout(`${JSON.stringify({ ok: true, dryRun: !!values['dry-run'], ...out }, null, 2)}\n`)
    return 0
  }
  for (const w of out.warnings) io.stderr(`${t('aviso:')} ${w.source}: ${w.message}\n`)
  const lines = preview.changes.map((c) => `  ${c.action === 'create' ? t('novo') : c.action === 'update' ? t('alterado') : t('apagado')}  ${c.path}`)
  const SYNC_TEXT = syncText()
  io.stdout(
    [
      preview.changes.length
        ? values['dry-run']
          ? t('Mudaria em {dir}: {n} arquivo', { dir, n: preview.changes.length, plural: 'Mudaria em {dir}: {n} arquivos' })
          : t('Importado em {dir}: {n} arquivo', { dir, n: preview.changes.length, plural: 'Importado em {dir}: {n} arquivos' })
        : t('Nada para importar em {dir}: tudo já está no projeto', { dir }),
      ...lines,
      ...sync.map((x) => `  ${SYNC_TEXT[x.status as keyof typeof SYNC_TEXT]}${x.decision === 'spec' ? '' : ` ${t('(mantido)')}`}  ${x.endpoint}${x.changes.length ? `: ${x.changes.join(', ')}` : ''}`),
      ...(preview.secretValues && !values['dry-run']
        ? [t('{n} valor de segredo no cofre local (cifrado, fora da pasta)', { n: preview.secretValues, plural: '{n} valores de segredo no cofre local (cifrado, fora da pasta)' })]
        : [])
    ].join('\n') + '\n'
  )
  return 0
}

/**
 * Cliente HTTP do CLI (spec, fase 12): proxy das variáveis de ambiente (como o curl) ou de
 * --proxy, --insecure, --ca e um cookie jar que vale para a execução inteira, gravado em
 * --cookie-jar se pedido.
 */
async function cliClientConfig(values: Values, io: Io): Promise<{ client: HttpClientConfig; saveCookies: () => Promise<void> }> {
  const proxyArg = values.proxy?.trim()
  const proxy: HttpClientConfig['proxy'] =
    proxyArg === 'off' ? { mode: 'off' } : proxyArg ? { mode: 'manual', url: proxyArg, bypass: io.env['NO_PROXY'] ?? io.env['no_proxy'] ?? '' } : { mode: 'env', env: io.env }
  const ca: string[] = []
  for (const file of values.ca ?? []) {
    const pem = await readFile(resolve(io.cwd, file), 'utf8').catch(() => null)
    if (pem === null || !pem.includes('-----BEGIN CERTIFICATE-----')) throw new Error(t('--ca {file}: não é um certificado PEM legível', { file }))
    ca.push(pem)
  }
  const jarFile = values['cookie-jar'] === undefined ? undefined : resolve(io.cwd, values['cookie-jar'])
  let stored: StoredCookie[] = []
  if (jarFile) {
    const raw = await readFile(jarFile, 'utf8').catch((err: NodeJS.ErrnoException) => (err.code === 'ENOENT' ? '[]' : Promise.reject(err)))
    try {
      stored = JSON.parse(raw) as StoredCookie[]
    } catch {
      throw new Error(t('--cookie-jar {file}: não é JSON', { file: values['cookie-jar'] }))
    }
    if (!Array.isArray(stored)) throw new Error(t('--cookie-jar {file}: esperava uma lista de cookies', { file: values['cookie-jar'] }))
  }
  const cookies = new CookieJar(stored)
  return {
    client: { proxy, ...(values.insecure && { verifyTls: false }), ...(ca.length && { ca }), cookies, ...(values['require-pq-tls'] && { requirePostQuantumTls: true }) },
    saveCookies: async () => {
      if (jarFile) await writeFile(jarFile, JSON.stringify(cookies.toJSON(), null, 2), { mode: 0o600 })
    }
  }
}

/** Mostra a URL do login e tenta abrir no navegador padrão; se não abrir, a pessoa copia do terminal. */
function openInBrowser(url: string, io: Io): void {
  io.stderr(`vvpost: ${t('faça o login no navegador para continuar:')}\n  ${url}\n`)
  const [cmd, args] =
    // rundll32 no Windows: o cmd /c start interpretaria os & da query.
    process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]]
  try {
    spawn(cmd, args as string[], { stdio: 'ignore', detached: true, windowsHide: true }).on('error', () => {}).unref()
  } catch {
    // sem navegador (servidor, SSH): a URL já está no terminal
  }
}
