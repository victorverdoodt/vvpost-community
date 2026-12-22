/* Arquivo gerado por scripts/generate-types.mjs. Não edite à mão: altere o schema e rode npm run generate. */

/**
 * O que a pessoa configura no plugin, na aba dele no Hub ou por vvpost plugin settings. Os valores ficam nesta máquina, fora do workspace. file e folder são caminhos desta máquina: num plugin que traz kits (contributes.kits), cada um entra só leitura no contêiner que usa a imagem dos kits, em /opt/vvpost-config/<plugin>/<id>, e a variável VVPOST_CONFIG_<PLUGIN>_<ID> (maiúsculas, hífen vira _) diz o caminho; os outros tipos entram só pela variável. Ex.: a BIOS e a ROM do kit de PS1. Até 20.
 */
export type PluginSettings = PluginSetting[]
/**
 * Pontos que este plugin abre para outros o estenderem (contributes.extends de quem o tem em requires). O VVPost entrega a ele, por ponto, o que os plugins ligados contribuíram. Ex.: a ferramenta de engenharia reversa abre emuladores, e o kit de PS1 traz o dele.
 */
export type PluginExtensionPoints = PluginExtensionPoint[]

/**
 * Manifesto de um plugin do VVPost (vvpost-plugin.json na raiz da pasta do plugin). Declara o que o plugin contribui (tipos de nó do Flow Studio e adapters de protocolo) e os campos de configuração de cada um; o código fica no arquivo de main e roda num processo próprio, com as permissões que o manifesto declara (docs/plugins.md).
 */
export interface PluginManifest {
  /**
   * URL do schema, usada por editores para autocomplete.
   */
  $schema?: string
  /**
   * Identificador único do plugin, em minúsculas com hífens, ex.: vvpost-plugin-graphql. É também o nome da pasta onde ele é instalado.
   */
  id: string
  name: string
  /**
   * Versão semântica, ex.: 1.2.0.
   */
  version: string
  description?: string
  author?: string
  homepage?: string
  /**
   * Arquivo JavaScript de entrada, relativo à pasta do plugin e dentro dela (CommonJS .js/.cjs, ou ES module .mjs).
   */
  main: string
  /**
   * Versão da API do Plugin SDK que o plugin usa. Esta versão do VVPost aceita 1.
   */
  apiVersion: 1
  engines?: PluginEngines
  requires?: PluginRequires
  /**
   * Como o VVPost monta o plugin a partir do repositório (catálogo de plugins). none: os arquivos como estão, sem node_modules. npm: as dependências do package-lock.json por npm ci --omit=dev --ignore-scripts. bundle: as dependências como no npm e o entry (TypeScript ou JavaScript) num main só, pelo bundler do kit de build. Sem o campo: npm se houver package-lock.json, senão none.
   */
  build?: 'none' | 'npm' | 'bundle'
  /**
   * Arquivo-fonte do bundle (receita bundle), relativo à pasta do plugin: TypeScript ou JavaScript. O resultado vai para o main (CommonJS .js ou .cjs).
   */
  entry?: string
  permissions?: PluginPermissions
  contributes: PluginContributions
}
/**
 * Versões do VVPost em que o plugin roda, além do apiVersion. O app recusa instalar fora da faixa, e o catálogo esconde a versão.
 */
export interface PluginEngines {
  /**
   * Faixa de versão do VVPost: exata (0.9.0), compatível (^0.9.0), da mesma menor (~0.9.0), mínima (>=0.9.0) ou qualquer (*).
   */
  vvpost?: string
}
/**
 * Plugins de que este depende, com a faixa de versão de cada um (como engines.vvpost). Instalar este pelo catálogo instala antes os que faltam (da fonte dele ou da única fonte ligada que os tem); sem um deles ligado na faixa, o VVPost avisa. Ex.: um kit de domínio que estende uma ferramenta.
 */
export interface PluginRequires {
  [k: string]: string
}
/**
 * O que o processo do plugin pode fazer além de ler a própria pasta. Sem permissions, o plugin não abre conexões: as requisições dele saem só por ctx.http, pelo host. O Extensions Hub mostra as permissões antes de instalar.
 */
export interface PluginPermissions {
  /**
   * Hosts a que o plugin conecta por conta própria (gRPC, Kafka, um SDK): "api.example.com", "*.example.com", "10.0.0.5:9092", "connector" (o host da baseUrl do conector do nó), "config:<campo>" (os hosts escritos num campo da configuração do nó) ou "*" (qualquer host). UDP, sockets locais e servidores só com "*".
   *
   * @maxItems 64
   */
  network?: string[]
  /**
   * true: num adapter com conector, o plugin recebe em ctx.connection a conexão resolvida do conector (URL, headers com a auth, usuário e senha, mTLS), para falar um protocolo próprio (gRPC, Kafka). Só vale com network restrito a connector e config:<campo>, para as credenciais só irem aos hosts do nó.
   */
  connectorCredentials?: boolean
}
export interface PluginContributions {
  nodes?: PluginNodeContribution[]
  adapters?: PluginAdapterContribution[]
  diagrams?: PluginDiagramContribution
  exporters?: PluginExporterContribution[]
  publishers?: PluginPublisherContribution[]
  /**
   * @maxItems 50
   */
  extractors?: PluginExtractorContribution[]
  pages?: PluginPageContribution[]
  kits?: PluginContributesKits
  /**
   * Figuras geradas na montagem do documento: o {{> figura ...}} do design (capa, moldura e páginas) chama renderers[id].render(ctx) no processo do plugin, com ctx.params.attrs (os atributos da diretiva) e ctx.params.fields (os campos do cabeçalho do documento), e o plugin devolve { svg } ou { png } (base64) e inputs, os arquivos do workspace que leu. O documento escolhe o renderer no cabeçalho (figuras: <id do plugin>/<id do renderer>). O VVPost guarda a figura pelo hash das entradas e só chama de novo quando uma delas muda. Ex.: a vista em traço de um modelo OpenSCAD, gerada pela ferramenta do plugin (contributes.tools).
   *
   * @maxItems 8
   */
  renderers?:
    | []
    | [PluginRendererContribution]
    | [PluginRendererContribution, PluginRendererContribution]
    | [PluginRendererContribution, PluginRendererContribution, PluginRendererContribution]
    | [
        PluginRendererContribution,
        PluginRendererContribution,
        PluginRendererContribution,
        PluginRendererContribution
      ]
    | [
        PluginRendererContribution,
        PluginRendererContribution,
        PluginRendererContribution,
        PluginRendererContribution,
        PluginRendererContribution
      ]
    | [
        PluginRendererContribution,
        PluginRendererContribution,
        PluginRendererContribution,
        PluginRendererContribution,
        PluginRendererContribution,
        PluginRendererContribution
      ]
    | [
        PluginRendererContribution,
        PluginRendererContribution,
        PluginRendererContribution,
        PluginRendererContribution,
        PluginRendererContribution,
        PluginRendererContribution,
        PluginRendererContribution
      ]
    | [
        PluginRendererContribution,
        PluginRendererContribution,
        PluginRendererContribution,
        PluginRendererContribution,
        PluginRendererContribution,
        PluginRendererContribution,
        PluginRendererContribution,
        PluginRendererContribution
      ]
  docFiles?: PluginContributesDocFiles
  /**
   * Tipos de documento que este plugin traz (precisa de docFiles: os arquivos ficam na pasta dele). Uma página com type: <id> no cabeçalho herda a página-base do tipo sem extends escrito à mão, com as seções que a base exige (requires: no cabeçalho dela); o lint confere as figuras mínimas, e vvpost docs types lista os tipos com o guia para quem escreve.
   *
   * @maxItems 32
   */
  docTypes?: PluginDocTypeContribution[]
  commands?: PluginCommandsContribution
  /**
   * @maxItems 32
   */
  tools?: PluginToolContribution[]
  settings?: PluginSettings
  extensionPoints?: PluginExtensionPoints
  extends?: PluginExtends
}
/**
 * Tipo de nó do Flow Studio. O plugin exporta nodes[type].run(ctx), e o valor devolvido vira $nodes.<nome>.data.
 */
export interface PluginNodeContribution {
  /**
   * <namespace>.<nome>, ex.: javascript.script. Único entre os plugins ligados.
   */
  type: string
  title: string
  description?: string
  fields?: PluginField[]
}
/**
 * Campo de configuração mostrado no inspetor do Flow Studio e gravado em plugin.config do nó.
 */
export interface PluginField {
  key: string
  label: string
  /**
   * text: uma linha; textarea e code: várias linhas; json: qualquer valor JSON; number, boolean e select: o valor tipado.
   */
  type: 'text' | 'textarea' | 'code' | 'json' | 'number' | 'boolean' | 'select'
  description?: string
  placeholder?: string
  required?: boolean
  /**
   * Valor usado quando o nó não define o campo.
   */
  default?: unknown
  /**
   * Só em code: linguagem do código (javascript, graphql...), para o editor.
   */
  language?: string
  /**
   * Padrão: true, e textos com {{ $nodes... }} recebem os valores dos nós anteriores antes de chegar ao plugin. false entrega o texto como está (ex.: um script que lê nodes direto).
   */
  templates?: boolean
  /**
   * Só em select: os valores aceitos.
   *
   * @minItems 1
   */
  options?: [PluginFieldOption, ...PluginFieldOption[]]
}
export interface PluginFieldOption {
  value: string
  label: string
}
/**
 * Adapter de protocolo. O plugin exporta adapters[protocol].send(ctx), que faz a chamada (em geral por ctx.http, com a herança do conector do nó) e devolve { data, status?, headers? }.
 */
export interface PluginAdapterContribution {
  /**
   * Nome do protocolo, ex.: graphql. Único entre os plugins ligados.
   */
  protocol: string
  title: string
  description?: string
  fields?: PluginField[]
  database?: PluginDatabaseDriver
}
/**
 * O adapter é o driver de um banco de dados. O VVPost confere o SQL antes de chamar (um comando só, sem {{...}} no texto, escrita só onde o ambiente libera), troca os parâmetros com nome pelo marcador do banco, aplica o limite de linhas e o tempo do ambiente e mascara as colunas de dados pessoais do resultado. O plugin recebe tudo isso em ctx.database e devolve { data: { rows, fields, rowCount, truncated, command } }.
 */
export interface PluginDatabaseDriver {
  /**
   * O banco, ex.: postgres, mysql, sqlserver, oracle, mongodb. No mongodb o VVPost lê a consulta (a forma do shell ou o documento do comando) e ctx.database.sql chega como o documento do comando em EJSON, já com os valores dos parâmetros.
   */
  engine: string
  /**
   * Como o banco marca os parâmetros: $1, $2 (dollar, o padrão), ? (question), @p1, @p2 (at, o do SQL Server), :1, :2 na ordem em que aparecem (colon, o do Oracle) ou :nome (named).
   */
  placeholder?: 'dollar' | 'question' | 'at' | 'colon' | 'named'
  /**
   * O driver exporta o resultado inteiro aos poucos: com ctx.database.stream, ele manda os lotes por ctx.emit({ fields }) e ctx.emit({ rows }), com cada linha como lista, e o VVPost grava o arquivo sem segurar o resultado na memória.
   */
  stream?: boolean
  /**
   * O driver segura a transação de teste de um fluxo (database.rollback): com ctx.database.session, os comandos do mesmo id rodam numa conexão só, dentro de uma transação, cada um no seu savepoint (o que só lê, em modo só leitura), e session.end desfaz tudo e fecha a conexão.
   */
  sessions?: boolean
}
/**
 * Extensões do editor de diagramas da documentação: pacotes de ícones (usados como prefixo:nome nos diagramas Mermaid, ex.: aws:lambda) e blocos prontos da paleta. São só dados: nada do plugin roda para isso, e os SVG dos ícones passam pelo DOMPurify antes de entrar no diagrama.
 */
export interface PluginDiagramContribution {
  /**
   * @maxItems 16
   */
  iconPacks?:
    | []
    | [PluginIconPack]
    | [PluginIconPack, PluginIconPack]
    | [PluginIconPack, PluginIconPack, PluginIconPack]
    | [PluginIconPack, PluginIconPack, PluginIconPack, PluginIconPack]
    | [PluginIconPack, PluginIconPack, PluginIconPack, PluginIconPack, PluginIconPack]
    | [
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack
      ]
    | [
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack
      ]
    | [
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack
      ]
    | [
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack
      ]
    | [
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack
      ]
    | [
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack
      ]
    | [
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack
      ]
    | [
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack
      ]
    | [
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack
      ]
    | [
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack
      ]
    | [
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack,
        PluginIconPack
      ]
  /**
   * @maxItems 500
   */
  blocks?: PluginDiagramBlock[]
}
export interface PluginIconPack {
  /**
   * Prefixo dos ícones nos diagramas (aws em aws:lambda). Único entre os plugins ligados; vv é do VVPost.
   */
  prefix: string
  title: string
  /**
   * Arquivo JSON no formato do Iconify (icons, width, height), relativo à pasta do plugin; até 4 MB.
   */
  file: string
}
export interface PluginDiagramBlock {
  title: string
  /**
   * Grupo da paleta (ex.: AWS, Kafka).
   */
  category: string
  description?: string
  /**
   * Trecho Mermaid inserido no cursor (ou arrastado para o código).
   */
  code: string
  /**
   * Ícone mostrado na paleta, como prefixo:nome.
   */
  icon?: string
}
/**
 * Exportador da documentação para uma pasta (o "Enviar para…" e o vvpost docs export). O plugin exporta exporters[id].export(ctx): recebe em ctx.bundle as páginas já montadas e sem segredos (a mesma árvore neutra dos publicadores) e devolve { files: [{ path, text | base64, page? }] }. Quem grava os arquivos é o VVPost, só dentro da pasta de saída; o plugin não escreve em disco.
 */
export interface PluginExporterContribution {
  /**
   * O provider do destino no vvpost.publish.json (ex.: docusaurus). Único entre os plugins ligados; html e confluence-cloud são do VVPost.
   */
  id: string
  title: string
  description?: string
}
/**
 * Publicador remoto da documentação (o "Enviar para…" do app): o plugin exporta publishers[id] com plan(ctx) e publish(ctx), e session(ctx) opcional. Recebe o pacote sem segredos e fala com o destino só por ctx.http, só com os hosts declarados; o VVPost guarda a credencial da pessoa no cofre local e põe a auth em cada requisição, então o plugin nunca vê o token.
 */
export interface PluginPublisherContribution {
  /**
   * O provider do destino no vvpost.publish.json (ex.: notion). Único entre os plugins ligados, também entre os exportadores; html e confluence-cloud são do VVPost.
   */
  id: string
  title: string
  description?: string
  /**
   * Os únicos hosts a que ctx.http do publicador chega, e só por HTTPS (HTTP só para 127.0.0.1, localhost e [::1]): "api.notion.com", "*.atlassian.net" ou com porta ("docs.empresa.com:8443"). Sem porta, só a padrão.
   *
   * @minItems 1
   * @maxItems 16
   */
  hosts:
    | [string]
    | [string, string]
    | [string, string, string]
    | [string, string, string, string]
    | [string, string, string, string, string]
    | [string, string, string, string, string, string]
    | [string, string, string, string, string, string, string]
    | [string, string, string, string, string, string, string, string]
    | [string, string, string, string, string, string, string, string, string]
    | [string, string, string, string, string, string, string, string, string, string]
    | [string, string, string, string, string, string, string, string, string, string, string]
    | [
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string
      ]
    | [
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string
      ]
    | [
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string
      ]
    | [
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string
      ]
    | [
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string
      ]
  /**
   * Como a credencial da pessoa entra nas requisições. A pessoa cola o token no "Enviar para…"; ele fica no cofre local, por publicador.
   */
  auth: {
    /**
     * bearer: Authorization: Bearer <token>; basic: Authorization: Basic com o "usuário:token" que a pessoa cola; header: o token no header de header.
     */
    type: 'bearer' | 'basic' | 'header'
    /**
     * Com type header: o nome do header (ex.: X-API-Key).
     */
    header?: string
    /**
     * O que a pessoa cola, ex.: Token de integração.
     */
    label: string
    /**
     * Página que explica como gerar a credencial.
     */
    help?: string
  }
}
/**
 * Extrator de fatos do backend: lê o código do repositório e devolve objetos do contrato do backend (integration, schedule, job, o tipo que o plugin declarar), citáveis como <tipo>:<nome>. Com patterns, roda no VVPost sem processo (expressões sobre o texto). Sem patterns, o plugin exporta extractors[id].extract(ctx): recebe em ctx.files os arquivos que casam com files ({ path, text }) e devolve { objects: [{ kind, name, file, line, detail?, attributes?, links? }] }. Sem rede e sem disco: quem lê os arquivos é o VVPost.
 */
export interface PluginExtractorContribution {
  id: string
  title?: string
  /**
   * Os tipos de fato que o extrator preenche.
   *
   * @minItems 1
   * @maxItems 40
   */
  kinds: [string, ...string[]]
  /**
   * Glob dos arquivos lidos, relativo à raiz do repositório (** /*.cs, *.tf). Sem barra, vale o nome em qualquer pasta.
   */
  files: string | [string, ...string[]]
  /**
   * Quando o extrator serve: o VVPost sugere instalar o plugin no repositório que tem um destes arquivos ou dependências.
   */
  detect?: {
    /**
     * Arquivos-marca (*.csproj, package.json, *.tf).
     *
     * @maxItems 20
     */
    files?:
      | []
      | [string]
      | [string, string]
      | [string, string, string]
      | [string, string, string, string]
      | [string, string, string, string, string]
      | [string, string, string, string, string, string]
      | [string, string, string, string, string, string, string]
      | [string, string, string, string, string, string, string, string]
      | [string, string, string, string, string, string, string, string, string]
      | [string, string, string, string, string, string, string, string, string, string]
      | [string, string, string, string, string, string, string, string, string, string, string]
      | [
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string
        ]
      | [
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string
        ]
      | [
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string
        ]
      | [
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string
        ]
      | [
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string
        ]
      | [
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string
        ]
      | [
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string
        ]
      | [
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string
        ]
      | [
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          string
        ]
    /**
     * Pacotes nos manifestos (Microsoft.Extensions.Http, axios).
     *
     * @maxItems 50
     */
    dependencies?: string[]
  }
  /**
   * Padrões que rodam no VVPost: um fato por casamento, no mesmo formato do facts.patterns do vvpost.docs.json.
   *
   * @maxItems 200
   */
  patterns?: PluginExtractorPattern[]
  /**
   * Tipos novos que o extrator traz, com o título e o JSON Schema dos attributes (o contrato do projeto pode sobrescrever).
   */
  kindSchemas?: {
    [k: string]: {
      title?: string
      attributes?: {
        [k: string]: unknown
      }
    }
  }
}
export interface PluginExtractorPattern {
  kind: string
  regex: string
  name?: number | string
  detail?: string
  attributes?: {
    [k: string]: string
  }
  /**
   * @maxItems 10
   */
  links?:
    | []
    | [
        {
          rel: string
          to: string
        }
      ]
    | [
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        }
      ]
    | [
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        }
      ]
    | [
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        }
      ]
    | [
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        }
      ]
    | [
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        }
      ]
    | [
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        }
      ]
    | [
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        }
      ]
    | [
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        }
      ]
    | [
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        },
        {
          rel: string
          to: string
        }
      ]
  files?: string | [string, ...string[]]
  flags?: string
}
/**
 * Uma página do plugin em Páginas de plugins. O HTML (file) abre num iframe isolado, sem rede e sem acesso ao app: fala com o VVPost só por window.vvpost. vvpost.request(req) manda uma requisição pelo conector da página (connector), com a auth e o ambiente aplicados no VVPost; vvpost.call(method, params) roda pages[id].call(ctx) no processo do plugin, com ctx.method, ctx.params e ctx.http presos ao mesmo conector.
 */
export interface PluginPageContribution {
  /**
   * Único dentro do plugin.
   */
  id: string
  title: string
  description?: string
  editor?: PluginPageEditor
  /**
   * O HTML da página, relativo à pasta do plugin e dentro dela (até 2 MB). Scripts e estilos vão no próprio arquivo: o iframe não carrega nada de fora.
   */
  file: string
  /**
   * O id do conector do workspace com que a página fala. Sem ele, vvpost.request e ctx.http recusam. Só URLs relativas: o VVPost põe a baseUrl e a auth do conector.
   */
  connector?: string
  repo?: PluginPageRepo
  containers?: PluginPageContainers
  /**
   * Os achados do workspace aberto que a página lê (vvpost.findings), só leitura: history (testes vermelhos ou instáveis no Histórico, com o relatório como evidência), contract (o que o lint acusa no contrato: rota do código fora do .obk, rota sem cenário, backend que mudou) e docs (o que o lint acusa na documentação).
   *
   * @minItems 1
   */
  findings?: ['history' | 'contract' | 'docs', ...('history' | 'contract' | 'docs')[]]
  secrets?: PluginPageSecrets
  /**
   * O ícone da página na barra lateral do VVPost, onde ela aparece como um módulo (padrão: app-window).
   */
  icon?:
    | 'app-window'
    | 'activity'
    | 'bot'
    | 'boxes'
    | 'gauge'
    | 'git-branch'
    | 'hammer'
    | 'layout-dashboard'
    | 'rocket'
    | 'workflow'
  explorer?: PluginPageExplorer
  chat?: PluginPageChat
  status?: PluginPageStatus
  menu?: PluginPageMenu
  docs?: PluginPageDocs
  history?: PluginPageHistory
}
/**
 * A página vira o editor dos arquivos do código do projeto com estas extensões: clicar num deles no Explorador abre a página como a aba do arquivo, e vvpost.file.read()/write(text) leem e gravam só aquele arquivo (pelo mesmo caminho do editor de texto). A pessoa pode trocar para o texto. Com newFile, um arquivo novo com a extensão nasce com o modelo.
 */
export interface PluginPageEditor {
  /**
   * @minItems 1
   * @maxItems 10
   */
  extensions:
    | [string]
    | [string, string]
    | [string, string, string]
    | [string, string, string, string]
    | [string, string, string, string, string]
    | [string, string, string, string, string, string]
    | [string, string, string, string, string, string, string]
    | [string, string, string, string, string, string, string, string]
    | [string, string, string, string, string, string, string, string, string]
    | [string, string, string, string, string, string, string, string, string, string]
  newFile?: {
    /**
     * O tipo no menu Novo arquivo (ex.: Modelo OpenSCAD).
     */
    label: string
    /**
     * O texto do arquivo novo.
     */
    template: string
  }
}
/**
 * O Git do workspace aberto para a página (vvpost.repo), só com connector: info() lê o estado do repositório; send(url, { ref, since }) manda o histórico commitado de uma branch local ao conector, num bundle do Git em partes (POST url com { ref, head, since, part, parts, data em base64 }); receive(url, { branch }) traz um bundle do conector (GET url?part=n responde { parts, data }) e cria ou atualiza a branch, só com o prefixo de branches e nunca a atual. A página não vê o conteúdo, a árvore de trabalho não muda e o push fica com quem usa o VVPost.
 */
export interface PluginPageRepo {
  /**
   * Prefixo das branches que receive pode criar ou atualizar, terminado em /. Ex.: vvbuilder/.
   */
  branches: string
}
/**
 * Contêineres que a página sobe no Docker desta máquina (vvpost.containers): o VVPost acha o runtime (Docker Desktop, Docker Engine, Rancher Desktop no modo dockerd, Colima, OrbStack ou o DOCKER_HOST), gera os segredos do .env uma vez, escolhe a porta livre e roda o docker compose do arquivo do plugin, sempre com o nome de projeto declarado. Só imagens da lista, sem build, sem privileged nem rede ou PID do host, e o único caminho da máquina montado é o socket do Docker. A página vê o estado e o progresso, nunca os segredos.
 */
export interface PluginPageContainers {
  /**
   * O nome do projeto do Compose (docker compose -p); o name: do arquivo, se houver, tem que ser o mesmo.
   */
  project: string
  /**
   * O arquivo do Compose, relativo à pasta do plugin e dentro dela.
   */
  compose: string
  /**
   * As imagens que o Compose pode usar (até 10), com a tag (ou o digest): o Extensions Hub as mostra antes de instalar e o VVPost recusa o arquivo que usa outra.
   *
   * @minItems 1
   */
  images: [string, ...string[]]
  /**
   * Variáveis do .env (até 20) geradas na primeira vez (32 bytes aleatórios em hexadecimal) e nunca trocadas depois.
   */
  secrets?: string[]
  port?: PluginPageContainersPort
  login?: PluginPageContainersLogin
  socketGroup?: PluginPageContainersSocketGroup
  kits?: PluginPageContainersKits
}
/**
 * A porta publicada na máquina: a variável do .env e a preferida. Ocupada por outro programa, o VVPost tenta as 20 seguintes. Com connector, connect() cria o conector da página com a baseUrl http://127.0.0.1:<porta>.
 */
export interface PluginPageContainersPort {
  variable: string
  default: number
}
/**
 * O login das CLIs desta máquina que os contêineres podem usar (vvpost.containers.login): o VVPost confere só se cada pasta existe na home de quem usa o VVPost (nunca lê o conteúdo), mostra à página quais achou e, quando a pessoa escolhe, grava no .env a home (como o Docker a vê, com barras normais) e os ids escolhidos separados por vírgula. Nada é ligado sem a escolha.
 */
export interface PluginPageContainersLogin {
  /**
   * A variável do .env que recebe a home da máquina.
   */
  home: string
  /**
   * A variável do .env que recebe os ids escolhidos, separados por vírgula.
   */
  agents: string
  /**
   * As CLIs que a página pode oferecer (até 10).
   *
   * @minItems 1
   */
  options: [PluginPageContainersLoginOption, ...PluginPageContainersLoginOption[]]
}
export interface PluginPageContainersLoginOption {
  id: string
  /**
   * A pasta do login, relativa à home (ex.: .claude, .local/share/opencode).
   */
  dir: string
  label: string
}
/**
 * A variável do .env que recebe o grupo do socket do Docker visto de dentro do runtime (para group_add), lido por um contêiner curto da imagem indicada, que precisa ter o stat.
 */
export interface PluginPageContainersSocketGroup {
  variable: string
  image: string
}
/**
 * Kits que a pessoa monta por cima de uma imagem da lista (vvpost.containers.kits), como plugins da imagem: uma pasta escolhida por ela no VVPost com kits/<id>/kit.json e kits/<id>/Dockerfile (FROM base, o contexto de build é a pasta). O VVPost mostra os kits achados, constrói na máquina a imagem com os escolhidos (base, depois cada kit em ordem de id, cada um depois dos de depende no kit.json, com --build-arg KIT=sim) só depois da confirmação da pessoa, e na cópia do Compose troca a imagem base pela montada. A página nunca passa caminho nem Dockerfile: só escolhe ids.
 */
export interface PluginPageContainersKits {
  /**
   * A imagem da lista que recebe os kits.
   */
  base: string
}
/**
 * Segredos do cofre local que a página pode entregar cifrados (vvpost.secrets): list() devolve só os nomes dos segredos do ambiente escolhido e se têm valor; seal({ name, as, recipients }) lê o valor no cofre, pede a confirmação da pessoa no VVPost (o segredo, o ambiente e a impressão da chave de cada destinatário) e devolve só os envelopes (X25519 + ML-KEM-768 + HKDF-SHA256 + AES-256-GCM, o formato do VVBuilder), um por destinatário. A página nunca vê o valor.
 */
export interface PluginPageSecrets {
  /**
   * Liga vvpost.secrets.list e vvpost.secrets.seal.
   */
  seal: true
}
/**
 * A seção da página no Explorador do VVPost, ao lado de Conectores e Fluxos. O VVPost chama pages[id].call(ctx) no processo do plugin com ctx.method = "explorer" (e ctx.http preso ao conector da página, no ambiente escolhido) ao abrir o Explorador, ao voltar à janela e a cada refreshSeconds, e mostra o que volta: { items: [{ id, label, detail?, badge?, tone?, route?, action?, items? }], sync? } (dois níveis, até 200 itens). Clicar num item abre a página e entrega route a vvpost.onRoute; action { label, method, params? } põe um botão no item que chama pages[id].call com esse method. Com repo no manifesto, ctx.params.repo traz o Git do workspace aberto (o mesmo de vvpost.repo.info) e a resposta pode pedir sync { url, ref?, since? }: o VVPost manda sozinho os commits novos ao conector. Qualquer resposta pode pedir receive { url, branch }: o VVPost traz a branch para o repositório. Exige main e, com connector, o conector no workspace.
 */
export interface PluginPageExplorer {
  /**
   * O título da seção (padrão: o da página).
   */
  title?: string
  /**
   * De quanto em quanto tempo o VVPost relê a seção com o Explorador aberto (padrão 30).
   */
  refreshSeconds?: number
}
/**
 * O chat da página no balão do canto do VVPost (o mesmo do log do agente pelo MCP, que fica numa aba ao lado). O VVPost chama pages[id].call(ctx) com ctx.method = "chat.threads" ({ threads: [{ id, title, detail?, badge?, tone?, waiting? }] }), "chat.thread" (ctx.params.id; { title, detail?, messages: [{ id, from, to?, kind?, text, at?, attachments?, open?, replyTo? }], actions?: [{ id, label, primary?, text? }], compose?: { placeholder?, to? } }), "chat.send" (ctx.params { id, text, to?, replyTo?, attachments? }; os anexos [{ name, type, size, data em base64 }] quando compose ou create trazem attachments: true ou { accept?, max?, maxBytes? }) e "chat.action" (ctx.params { id, action, text? }; a ação pode ter confirm, a frase do segundo clique) e "chat.create" (ctx.params { text, action?, target? }, quando chat.threads devolve create { placeholder?, detail?, actions? }: a caixa de pedido novo do balão), e desenha tudo com os componentes do app. A resposta de ação, envio e pedido pode trazer tone, copy { label?, text } (um bloco com Copiar que não some) e chat (a conversa que o balão abre). Exige main.
 */
export interface PluginPageChat {
  /**
   * O nome do chat no balão (padrão: o da página).
   */
  title?: string
  /**
   * De quanto em quanto tempo o VVPost relê as conversas e a conversa aberta (padrão 10).
   */
  refreshSeconds?: number
}
/**
 * Um item na barra de status do VVPost (ao lado de Mock e MCP). O VVPost chama pages[id].call(ctx) com ctx.method = "status" a cada refreshSeconds e mostra { text, tone?, title? } (tone: success, warning, danger ou muted). Clicar abre o chat da página, se ela tem chat, ou a página. Exige main.
 */
export interface PluginPageStatus {
  /**
   * De quanto em quanto tempo o VVPost relê o item (padrão 30).
   */
  refreshSeconds?: number
}
/**
 * Um item do plugin no menu de contexto (clique direito) do Explorador: em conectores, endpoints, cenários, fluxos e páginas de documentação. O VVPost chama pages[id].call(ctx) com ctx.method = "menu" e ctx.params.target ({ kind, connectorId?, endpointId?, scenarioId?, flowId?, file?, name }) e ctx.params.draft = true: a resposta { draft } é o pedido sugerido, que o balão mostra na caixa de pedido novo para a pessoa editar e mandar (chat.create com o mesmo target); { message? } diz que o plugin já fez o pedido. Exige main.
 */
export interface PluginPageMenu {
  /**
   * O texto do item no menu (ex.: Pedir ao VVBuilder).
   */
  label: string
  /**
   * Onde o item aparece (padrão: todos).
   *
   * @minItems 1
   */
  targets?: [
    'connector' | 'endpoint' | 'scenario' | 'flow' | 'markdown',
    ...('connector' | 'endpoint' | 'scenario' | 'flow' | 'markdown')[]
  ]
}
/**
 * Páginas só leitura que o plugin mostra em Documentos, no Explorador do VVPost. O VVPost chama pages[id].call(ctx) com ctx.method = "docs" e mostra { pages: [{ id, title, group?, markdown }] } (até 100 páginas de 200 KB). O Markdown passa pelo mesmo leitor das páginas do workspace, sem HTML.
 */
export interface PluginPageDocs {
  /**
   * O nome do grupo em Documentos (padrão: o da página).
   */
  title?: string
}
/**
 * Uma origem de execuções no Histórico do VVPost, com o filtro de mesmo nome, e a história de cada endpoint no Catálogo. O VVPost chama pages[id].call(ctx) com ctx.method = "history.runs" (ctx.params.known: os ids que o Histórico já tem) e grava cada execução que volta ({ runs: [{ id, at?, title?, ref: { label, detail?, chat?, route? }, report }] }, até 20 por chamada, report é o JSON do vvpost run --json) marcada com a origem: o balão mostra de onde veio e leva ao chat (ref.chat) ou à página (ref.route). Na aba História de um endpoint, chama "history.endpoint" (ctx.params { target: { connectorId, endpointId, name, method, path }, refs }) e mostra { items: [{ id, title, detail?, state?, tone?, at?, chat?, route? }] } (até 50). Exige main.
 */
export interface PluginPageHistory {
  /**
   * O nome da origem no filtro e no selo do Histórico (ex.: VVBuilder).
   */
  label: string
  /**
   * De quanto em quanto tempo, no mínimo, o VVPost busca execuções novas com o Histórico aberto (padrão 60).
   */
  refreshSeconds?: number
}
/**
 * Kits que este plugin traz para a imagem de outro (containers.kits de uma página do plugin plugin): uma pasta dentro deste plugin com kits/<id>/kit.json e kits/<id>/Dockerfile, como a que a pessoa escolhe. Com o plugin instalado e ligado, os kits aparecem na instalação do outro já escolhidos (instalar foi a confirmação) e são montados na próxima subida, com esta pasta como contexto de build; a pessoa pode tirar cada um. Ex.: as CLIs de agente do VVBuilder, uma por plugin.
 */
export interface PluginContributesKits {
  /**
   * O id do plugin cuja página declara containers.kits.
   */
  plugin: string
  /**
   * A pasta, relativa à do plugin, que é kits/ ou que contém kits/. Padrão: kits.
   */
  folder?: string
}
export interface PluginRendererContribution {
  id: string
  title: string
  description?: string
  /**
   * Teto de cada figura (padrão 600000: a primeira vez pode montar a imagem da ferramenta).
   */
  timeoutMs?: number
}
/**
 * Uma pasta deste plugin com arquivos de design de documentação (folha de estilo, fontes, capa, moldura, ícones) para o campo design do vvpost.docs.json de qualquer workspace, sem copiar: o design cita plugin:<id deste plugin>/<caminho dentro da pasta>. Só vale com o plugin instalado e ligado; o que sai da pasta fica de fora. Ex.: o modelo de manual de um kit de prototipagem.
 */
export interface PluginContributesDocFiles {
  /**
   * A pasta, relativa à do plugin, com os arquivos do design.
   */
  folder: string
}
/**
 * Um tipo de documento: a página-base (o modelo, com as seções e o requires: dela), o guia para quem escreve e as figuras que a página do tipo precisa ter. Os caminhos são relativos à pasta de docFiles do plugin. Ex.: o manual de usuário de um kit de prototipagem.
 */
export interface PluginDocTypeContribution {
  /**
   * O valor de type: no cabeçalho da página (ou <id do plugin>/<id>, quando dois plugins trazem o mesmo). Não pode ser um tipo do VVPost (requirement, adr, proposal, guide...).
   */
  id: string
  title: string
  description?: string
  /**
   * A página-base, um .md da pasta de docFiles: a página do tipo herda dela como de um extends: plugin:<id do plugin>/<base>.
   */
  base: string
  /**
   * O guia de quem escreve uma página do tipo (a pessoa ou o agente), um .md da pasta de docFiles; sai no vvpost docs types.
   */
  guide?: string
  /**
   * As regras do lint do tipo, um ruleset (.yaml ou .json) da pasta de docFiles com rules no formato do .vvpost/ruleset.yaml em que $ é a página do tipo: given: $.numbers[*] olha só os números escritos à mão nas páginas com type: deste tipo. O nome de cada regra vira <id do plugin>/<id do tipo>/<regra>, e é por ele que o ruleset do time troca a severidade ou desliga.
   */
  rules?: string
  /**
   * O formato da saída do tipo, um .json da pasta de docFiles no formato do vvpost.docs.json com só os campos de formato (subtitle, cover, toc, numberHeadings, page, header, footer, theme e design; os caminhos do design relativos à pasta de docFiles). Quando o documento do projeto é uma página do tipo, a visualização, a Página paginada, o PDF e o export_docs saem nele sem cópia no vvpost.docs.json; o que o vvpost.docs.json escreve vale mais, campo a campo.
   */
  output?: string
  figures?: PluginDocTypeFigures
}
export interface PluginDocTypeFigures {
  /**
   * Quantas figuras de cada vista a página do tipo precisa ter ({{> figura vista=<vista>}}). Ex.: { "explodida": 1 }.
   */
  min?: {
    [k: string]: number
  }
}
/**
 * Comandos na CLI (vvpost <namespace> <comando>) e ferramentas no MCP do VVPost (<namespace>_<comando>). Cada comando roda commands[nome].run(ctx) no processo do plugin, com ctx.args e, com connector, ctx.http preso ao conector do workspace (URL relativa, a auth no host, como uma página).
 */
export interface PluginCommandsContribution {
  /**
   * O primeiro nome depois de vvpost na CLI e o prefixo das ferramentas no MCP. Não pode ser um comando do VVPost.
   */
  namespace: string
  /**
   * O conector do workspace por onde ctx.http vai. Sem ele, o comando não tem rede pelo host.
   */
  connector?: string
  /**
   * @minItems 1
   * @maxItems 48
   */
  items: [PluginCommand, ...PluginCommand[]]
}
export interface PluginCommand {
  /**
   * vvpost <namespace> <name> na CLI; <namespace>_<name> (com - trocado por _) no MCP. O plugin exporta commands[name].run(ctx).
   */
  name: string
  title?: string
  /**
   * O que o comando faz: a ajuda da CLI e a descrição da ferramenta no MCP.
   */
  description: string
  /**
   * read: CLI e MCP, só leitura. write: CLI e MCP, fora do MCP somente leitura. destructive: como write, marcada como destrutiva (o cliente do agente pede confirmação). person: só na CLI, nunca vira ferramenta do MCP.
   */
  access: 'read' | 'write' | 'destructive' | 'person'
  /**
   * O que o comando faz, para as travas da central do VVPost (docs/central.md): start abre trabalho (uma execução, uma conversa) e conta nos tetos; approve deixa uma entrega seguir e para quando a pessoa disse para esperar; reserved fica com a pessoa (teto de gasto, liberar permissões) e a central nunca chama.
   */
  effect?: 'start' | 'approve' | 'reserved'
  /**
   * @maxItems 30
   */
  args?: PluginCommandArg[]
}
export interface PluginCommandArg {
  /**
   * Na CLI, --nome (ou a posição, com positional); no MCP, o nome com - trocado por _.
   */
  name: string
  type: 'string' | 'integer' | 'number' | 'boolean'
  description?: string
  required?: boolean
  /**
   * Na CLI, pode vir sem --nome, na ordem dos posicionais (vvpost vvbuilder job 12).
   */
  positional?: boolean
  /**
   * @minItems 1
   * @maxItems 50
   */
  enum?: [string | number | number, ...(string | number | number)[]]
}
/**
 * Um programa externo que o código do plugin roda por ctx.tools.run(id, args): uma imagem montada na máquina do Dockerfile do plugin, rodada no Docker sem rede, com a pasta do workspace só leitura em /work (a pasta atual), uma pasta vazia em /out para a saída e um teto de tempo. O que o comando grava em /out volta ao plugin (até 64 arquivos e 32 MB). Ex.: o OpenSCAD fixado que gera a malha de um .scad.
 */
export interface PluginToolContribution {
  /**
   * O nome que o plugin passa a ctx.tools.run.
   */
  id: string
  /**
   * O Dockerfile, relativo à pasta do plugin. A pasta dele é o contexto do build.
   */
  dockerfile: string
  description?: string
  /**
   * Teto de cada execução (padrão 120000). O build da imagem, na primeira vez, não conta.
   */
  timeoutMs?: number
}
export interface PluginSetting {
  id: string
  title: string
  description?: string
  type: 'text' | 'file' | 'folder' | 'boolean' | 'select'
  options?: string[]
  required?: boolean
  default?: string | boolean
}
export interface PluginExtensionPoint {
  id: string
  description: string
}
/**
 * O que este plugin contribui nos pontos que outros abrem (contributes.extensionPoints): id do plugin, id do ponto e o valor. Todo plugin estendido precisa estar em requires, e todo ponto precisa existir nele.
 */
export interface PluginExtends {
  [k: string]: {}
}
