import type { Connector, Flow, Hint, PluginField, PluginPageContainers, QueryParam, RequestPayload, RequestScripts, ResponseExample } from '@vvpost/schemas'

export type { RequestPayload, RequestScripts } from '@vvpost/schemas'

/**
 * Tipos do motor (requisições, auth, cenários, fluxos, catálogo, plugins), usados pelo
 * core e por todos os clientes dele. O app os reexporta em src/shared/ipc.ts, onde
 * viajam pelo IPC até o renderer.
 */

export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const
export type HttpMethod = (typeof HTTP_METHODS)[number]

/** Cabeçalho como par ordenado: a mesma chave pode aparecer mais de uma vez. */
export interface HttpHeader {
  name: string
  value: string
}

export interface HttpRequestInput {
  /** Gerado pelo renderer; permite cancelar com `cancelRequest(id)`. */
  id: string
  method: HttpMethod
  url: string
  headers: HttpHeader[]
  /** Corpo em texto. Ignorado em GET e HEAD. */
  body?: string
  /**
   * Corpo estruturado (form urlencoded, multipart com arquivos, binário), no lugar de `body`.
   * Caminhos de arquivo absolutos no dispatcher; relativos ao workspace na auth headless.
   */
  payload?: RequestPayload
  /** Padrão: 30 s. */
  timeoutMs?: number
  /** Padrão: true (até 5 redirecionamentos). */
  followRedirects?: boolean
  /**
   * Conector do workspace: a URL pode ser relativa à baseUrl dele, e
   * headers, auth e mTLS herdados são aplicados no main process.
   */
  connectorId?: string
  /** Ambiente cujas variáveis resolvem os {{VAR}} da requisição e do conector. */
  environmentId?: string
  /**
   * Fluxo de preparação: roda em segundo plano antes da requisição, sem abrir o
   * canvas, e a requisição lê a saída dos nós dele com {{ $nodes.Nome.data.campo }}.
   */
  prepareFlowId?: string
  /**
   * A preparação dada inline, no lugar de prepareFlowId: os nós anteriores do fluxo que a aba é
   * (a visão Simples de um fluxo que termina nesta requisição).
   */
  prepareFlow?: Flow
  /** Endpoint do conector de onde a requisição veio: os scripts dele também rodam. */
  endpointId?: string
  /** Scripts pre e post desta requisição, além dos herdados do conector e do endpoint (fase 13). */
  scripts?: RequestScripts
  /**
   * Num endpoint público (`requiresAuth: false`), manda a auth do conector mesmo assim. Sem ele, o
   * Quick Request chama o público sem credencial, como o `vvpost run` e o MCP.
   */
  withAuth?: boolean
  /**
   * true: não verifica o certificado do servidor (autoassinado, expirado, de outro host); false:
   * verifica mesmo com tls.insecure no conector. Ausente: vale o insecureTls do endpoint e o
   * tls.insecure herdado do conector.
   */
  insecureTls?: boolean
}

/** Chamada pelo adapter de um plugin no Quick Request, no lugar de uma requisição HTTP. */
export interface PluginRequestInput {
  /** Gerado pelo renderer; permite cancelar com `cancelRequest(id)`. */
  id: string
  /** Protocolo do adapter, ex.: grpc, kafka. */
  adapter: string
  /** Valores dos campos do adapter (manifesto do plugin). */
  config?: Record<string, unknown>
  /** Conector cuja herança (baseUrl, headers, auth, mTLS) vale para o adapter. */
  connectorId?: string
  environmentId?: string
  timeoutMs?: number
  /** Consulta salva do conector (banco): o SQL vem dela, e config leva só params e rowLimit. */
  query?: string
}

/** Uma página de plugin ligado (contributes.pages): o HTML abre num iframe isolado, que fala com o VVPost por window.vvpost. */
export interface PluginPageEntry {
  pluginId: string
  pluginName: string
  /** A versão do plugin: a página aberta se recarrega quando ela muda (o plugin foi atualizado). */
  pluginVersion?: string
  id: string
  title: string
  description?: string
  /** O conector do workspace com que a página fala (vvpost.request e o ctx.http do vvpost.call). */
  connector?: string
  /** vvpost.repo: o Git do workspace aberto, com o prefixo das branches que a página pode criar. */
  repo?: { branches: string }
  /** vvpost.findings: os achados do workspace que a página lê (Histórico, contrato, documentação). */
  findings?: ('history' | 'contract' | 'docs')[]
  /** vvpost.containers: o Compose que a página sobe no Docker desta máquina (src/main/containers). */
  containers?: PluginPageContainers
  /** vvpost.secrets: a página entrega segredos do cofre local cifrados para chaves públicas, com a confirmação da pessoa. */
  secrets?: { seal: true }
  /** O ícone da página na barra lateral (o nome do ícone, de uma lista fixa). */
  icon?: string
  /** A seção da página no Explorador: o VVPost chama pages[id].call com method "explorer". */
  explorer?: { title?: string; refreshSeconds?: number }
  /** O chat da página no balão do canto: pages[id].call com method "chat.threads", "chat.thread", "chat.send" e "chat.action". */
  chat?: { title?: string; refreshSeconds?: number }
  /** Páginas só leitura em Documentos: pages[id].call com method "docs". */
  docs?: { title?: string }
  /** Um item no menu de contexto do Explorador: pages[id].call com method "menu" e params.target. */
  menu?: { label: string; targets?: PluginMenuTargetKind[] }
  /** O editor dos arquivos do código com estas extensões (vvpost.file.read/write presos ao arquivo da aba). */
  editor?: { extensions: string[]; newFile?: { label: string; template: string } }
  /** Um item na barra de status: pages[id].call com method "status". */
  status?: { refreshSeconds?: number }
  /** Uma origem no Histórico e a história dos endpoints: pages[id].call com method "history.runs" e "history.endpoint". */
  history?: { label: string; refreshSeconds?: number }
}

/** Uma execução que o plugin devolve em "history.runs", já conferida: vira uma entrada do Histórico com a origem. */
export interface PluginHistoryRun {
  /** O id da execução no plugin (único por página): o Histórico não grava o mesmo duas vezes. */
  id: string
  /** Epoch em ms (padrão: o startedAt do relatório). */
  at?: number
  title?: string
  /** De onde veio, como a tela mostra: "job #12", e para onde leva (a conversa no chat do balão ou a rota da página). */
  ref: { label: string; detail?: string; chat?: string; route?: string }
  /** O JSON do `vvpost run --json` (version 1). */
  report: Record<string, unknown>
}

/** Um item da história de um endpoint vindo do plugin ("history.endpoint"): uma execução que mexeu nele, com o estado. */
export interface PluginEndpointHistoryItem {
  id: string
  title: string
  detail?: string
  /** O estado como o plugin diz ("entregue", "rodando"). */
  state?: string
  tone?: PluginTone
  /** ISO 8601 ou epoch em ms, como texto. */
  at?: string
  chat?: string
  route?: string
}

/** O item de uma página de plugin na barra de status (method "status"). */
export interface PluginStatusItem {
  pluginId: string
  pageId: string
  text: string
  tone?: PluginTone
  title?: string
  refreshSeconds: number
  /** A página tem chat: o clique abre o chat no balão. */
  chat?: boolean
}

/** Um arquivo da revisão pedida por um plugin (review), contra a base. */
export interface PluginReviewFile {
  path: string
  kind: 'added' | 'modified' | 'deleted' | 'renamed'
  /** O caminho na base, num rename. */
  origPath?: string
}

/** Um commit da proposta, da base até o head. */
export interface PluginReviewCommit {
  hash: string
  subject: string
  author: string
  date: string
}

/**
 * Uma revisão aberta no painel Git a pedido de um plugin (review na resposta): a branch proposta numa ref escondida,
 * comparada com a base, e as ações que o plugin oferece (review.action).
 */
export interface PluginReview {
  id: string
  pluginId: string
  pageId: string
  environmentId?: string
  title: string
  detail?: string
  key?: string
  /** O commit proposto. */
  head: string
  /** A branch local de comparação (ou HEAD). */
  base: string
  /** O ponto comum da base com a proposta; sem ele (histórias sem ponto comum), tudo aparece como novo. */
  mergeBase?: string
  files: PluginReviewFile[]
  commits: PluginReviewCommit[]
  actions: PluginChatAction[]
  /** O plugin aceita notas presas a uma linha do diff (`notes: true` no review): vão em params.notes de review.action. */
  notes?: boolean
}

/** Uma nota presa a uma linha do diff da revisão: `head` é a linha na proposta, `base` a linha na base. */
export interface PluginReviewNote {
  path: string
  line: number
  side: 'head' | 'base'
  text: string
  /** A linha como a pessoa a leu (até 400), para achar de novo se o arquivo mudar. */
  excerpt?: string
}

/** O que a tela recebe de uma chamada ao processo do plugin pelo app (ação, chat, menu, revisão). */
export interface PluginNativeOutcome {
  message?: string
  /** O tom do aviso (padrão: sucesso). */
  tone?: PluginTone
  /** Um texto para a pessoa copiar (a linha do terminal): o app mostra num bloco com Copiar, que não some sozinho. */
  copy?: { label?: string; text: string }
  /** A conversa do chat da página que a resposta pede para abrir (o pedido virou "job:12"). */
  chat?: string
  /** Resposta ao "menu": o pedido sugerido, que o balão mostra na caixa de pedido novo para a pessoa editar e mandar (chat.create com o alvo). */
  draft?: string
  received?: unknown
  /** A resposta pediu uma revisão: o painel Git a abre. */
  review?: PluginReview
}

/** Uma ação da revisão (review.action no processo do plugin). */
export interface PluginReviewActionInput {
  id: string
  action: string
  text?: string
  /** As notas na linha do diff, quando a revisão aceita notas. */
  notes?: PluginReviewNote[]
}

export type PluginMenuTargetKind = 'connector' | 'endpoint' | 'scenario' | 'flow' | 'markdown'

/** O item do Explorador em que a pessoa clicou com o botão direito (params.target do method "menu"). */
export interface PluginMenuTarget {
  kind: PluginMenuTargetKind
  name: string
  connectorId?: string
  endpointId?: string
  scenarioId?: string
  flowId?: string
  file?: string
}

/** Os itens de plugin no menu de contexto do Explorador. */
export interface PluginMenuInfo {
  pluginId: string
  pageId: string
  label: string
  targets: PluginMenuTargetKind[]
}

/** Um item de plugin no menu de contexto foi escolhido. */
export interface PluginMenuInput {
  pluginId: string
  pageId: string
  target: PluginMenuTarget
  environmentId?: string
}

/**
 * O tom de um item de plugin (Explorador, chat, barra de status, história do endpoint). `running` é o que está em
 * andamento: tem cor própria para não se confundir com o resultado bom (`success`).
 */
export type PluginTone = 'success' | 'warning' | 'danger' | 'muted' | 'running'

/** Um item da seção de uma página de plugin no Explorador (o que pages[id].call com method "explorer" devolve). */
export interface PluginExplorerItem {
  id: string
  label: string
  detail?: string
  badge?: string
  tone?: PluginTone
  /** Entregue a vvpost.onRoute quando o item é clicado. */
  route?: string
  /** Um botão no item: chama pages[id].call com este method (e params). */
  action?: { label: string; method: string; params?: unknown }
  items?: PluginExplorerItem[]
}

/** A seção de uma página de plugin no Explorador, com os itens ou o erro de quando foi lida. */
export interface PluginExplorerSection {
  pluginId: string
  pageId: string
  title: string
  connector?: string
  refreshSeconds: number
  items: PluginExplorerItem[]
  error?: string
  /** O que o VVPost fez sozinho nesta leitura: os commits mandados ao conector (sync da resposta). */
  synced?: { head: string }
  /** O envio dos commits que a resposta pediu falhou: os itens continuam, com o aviso. */
  syncError?: string
}

/** Uma conversa no chat de uma página de plugin (method "chat.threads"). */
export interface PluginChatThread {
  id: string
  title: string
  detail?: string
  badge?: string
  tone?: PluginTone
  /** Espera alguém (aprovar, responder): conta no balão. */
  waiting?: boolean
}

/**
 * Um passo para a integração funcionar (o que chat.threads devolve em `setup`): enquanto algum não está feito, o balão
 * mostra a lista no lugar das conversas, cada linha com o estado e o que fazer. `doc` abre uma página do plugin em
 * Documentos, `route` abre a página do plugin nessa rota, `import` abre a importação de contrato do app e `workspace`
 * pede a pasta de trabalho, como o Abrir pasta do VS Code.
 */
export interface PluginChatSetupStep {
  id: string
  label: string
  done: boolean
  detail?: string
  action?: { label: string; doc?: string; route?: string; import?: true; workspace?: true }
}

/** Uma etapa da execução no topo da conversa (chat.thread em `steps`): a posição na esteira e há quanto tempo roda. */
export interface PluginChatStep {
  label: string
  state: 'done' | 'current' | 'failed' | 'todo'
  /** ISO 8601: desde quando a etapa atual roda (ou espera). */
  since?: string
}

export interface PluginChatMessage {
  id: string
  /** Quem escreveu, como o plugin quer mostrar ("Planner", "Você"); `me` põe a mensagem do lado de quem usa o app. */
  from: string
  me?: boolean
  to?: string
  /** Um rótulo curto (pergunta, achado...). */
  kind?: string
  text: string
  at?: string
  attachments?: { name: string; size?: number }[]
  /** Pergunta ainda sem resposta: ganha destaque e o botão Responder. */
  open?: boolean
  replyTo?: string
  /** O trecho da mensagem respondida, para mostrar a citação. */
  quote?: string
  /** As reações (👍, ✅, 👀): quem reage em vez de escrever uma resposta, como no Claude Code. */
  reactions?: { emoji: string; from: string }[]
}

export interface PluginChatAction {
  id: string
  label: string
  primary?: boolean
  /** O texto que a ação leva: obrigatório, opcional ou nenhum (padrão). */
  text?: 'required' | 'optional' | 'none'
  /** Ação cara ou sem volta (recusar, cancelar): o botão pede um segundo clique com esta frase ("Clique de novo para recusar"). */
  confirm?: string
}

/** O pedido novo no chat de uma página (method "chat.create"), que vem na resposta de "chat.threads". */
export interface PluginChatCreate {
  /** O texto de dentro da caixa vazia. */
  placeholder?: string
  /** Uma linha acima da caixa ("No repositório vvpost-community"). */
  detail?: string
  /** Os botões de enviar (até 3): o id volta em params.action. Sem nenhum, um botão Enviar. */
  actions?: { id: string; label: string; primary?: boolean }[]
  /** Os seletores acima da caixa (CLI, modelo, esforço): a escolha vai em params.options do chat.create. */
  options?: PluginChatOption[]
  /** Arquivos junto do pedido: a caixa ganha o clipe, e eles vão em params.attachments. */
  attachments?: PluginChatAttachSpec
}

/**
 * Um seletor do chat (`options` de chat.thread e de `create`), como o de modelo do Claude Code: o valor atual e as
 * escolhas. `when` mostra a escolha só quando outro seletor tem aquele valor (o modelo que depende da CLI). A escolha vai
 * em params.options de send e create, e mudar o seletor numa conversa manda a ação `options` na hora.
 */
export interface PluginChatOption {
  id: string
  label: string
  value: string
  choices: { value: string; label: string; when?: Record<string, string> }[]
}

/** O que a caixa do chat aceita anexar (o clipe, colar e soltar uma imagem): vai em params.attachments como { name, type, size, data em base64 }. */
export interface PluginChatAttachSpec {
  /** O accept do seletor de arquivos ("image/*,.log,.txt"); sem ele, qualquer arquivo. */
  accept?: string
  /** Quantos por mensagem (até 10). */
  max: number
  /** O tamanho máximo de cada um, em bytes (até 25 MB). */
  maxBytes: number
}

/** Uma conversa aberta (method "chat.thread"). */
export interface PluginChatView {
  title: string
  detail?: string
  route?: string
  messages: PluginChatMessage[]
  actions: PluginChatAction[]
  compose?: { placeholder?: string; to?: { value: string; label: string }[]; attachments?: PluginChatAttachSpec }
  steps?: PluginChatStep[]
  /** O que a conversa está fazendo agora (o agente trabalhando): uma linha que o balão mostra fixa acima da caixa. */
  live?: PluginChatLive
  /** Os seletores da conversa (CLI, modelo, esforço), que valem só para ela. */
  options?: PluginChatOption[]
}

/** O agora de uma conversa: o que acontece neste momento e os arquivos que o trabalho já mexeu. */
export interface PluginChatLive {
  /** "Coder: editando src/app.js". */
  text: string
  /** ISO 8601: quando aconteceu. */
  at?: string
  /** Os arquivos mexidos até aqui, do mais recente (até 30). */
  files?: string[]
}

/** Os chats das páginas de plugin, para o balão do canto. */
export interface PluginChatInfo {
  pluginId: string
  pageId: string
  title: string
  refreshSeconds: number
}

/** Uma página só leitura de plugin em Documentos (method "docs"). */
export interface PluginDocPage {
  id: string
  title: string
  group?: string
  markdown: string
}

export interface PluginDocsSection {
  pluginId: string
  pageId: string
  title: string
  /** O conector da página: com ele no workspace, as páginas ficam debaixo do conector no Explorador. */
  connector?: string
  pages: PluginDocPage[]
  error?: string
}

/** vvpost.request de uma página: o pedido como o HTML mandou, conferido no host (plugins/pages.ts). */
export interface PluginPageRequestInput {
  /** A página aberta (gerado pelo renderer): os limites e o cancelamento valem para ela. */
  session: string
  pluginId: string
  pageId: string
  environmentId?: string
  request: unknown
}

/** vvpost.call de uma página: roda pages[id].call(ctx) no processo do plugin. */
/** vvpost.repo de uma página: info, send ou receive no Git do workspace aberto (src/main/workspace/page-repo.ts). */
/** O chat de uma página de plugin pelo app (o balão do canto). */
export interface PluginChatInput {
  pluginId: string
  pageId: string
  environmentId?: string
  op: 'threads' | 'thread' | 'send' | 'action' | 'create'
  /** thread: { id }; send: { id, text, to?, replyTo? }; action: { id, action, text? }; create: { text, action?, target? }. */
  params?: Record<string, unknown>
}

/** Um botão de item do Explorador (action do item). */
export interface PluginExplorerActionInput {
  pluginId: string
  pageId: string
  method: string
  params?: unknown
  environmentId?: string
}

export interface PluginPageRepoInput {
  session: string
  pluginId: string
  pageId: string
  environmentId?: string
  /**
   * projects: o Git do Compartilhado e de cada projeto; init: inicia o Git (options.project, options.pasta); newProject:
   * cria um projeto no workspace (options.name, options.git "raiz" ou "novo", options.pasta).
   */
  op: 'info' | 'send' | 'receive' | 'init' | 'projects' | 'newProject'
  /** send e receive: a URL relativa ao conector da página. */
  url?: string
  /** send: { ref, since }; receive: { branch }; todas: project (o Git do projeto, em vez do da raiz). */
  options?: Record<string, unknown>
}

/** vvpost.containers de uma página que declara containers (src/main/containers). */
export interface PluginPageContainersInput {
  session: string
  pluginId: string
  pageId: string
  /**
   * relayUp, relayStatus, relayDown: o relay do ChatGPT (só a página do VVBuilder): sobe o VVBuilder com o kit do relay,
   * o hub e o túnel (src/main/containers/gpt-relay.ts, o mesmo do --gpt-relay); relayTunnel escolhe o túnel.
   * relayDecide aprova (relayApprove) ou recusa o pedido de acesso do ChatGPT com o código relayCode.
   */
  op: 'detect' | 'status' | 'up' | 'stop' | 'down' | 'reset' | 'connect' | 'login' | 'kits' | 'kitsSource' | 'kitsChoose' | 'relayUp' | 'relayStatus' | 'relayDown' | 'relayDecide'
  relayTunnel?: 'auto' | 'devtunnel' | 'cloudflare'
  relayCode?: string
  relayApprove?: boolean
  /** connect: a URL de um orquestrador que já roda em outro lugar (http ou https), no lugar da porta local. */
  url?: string
  /** login: os ids das CLIs escolhidas (do login do manifesto); vazio desliga. */
  agents?: string[]
  /** kitsChoose: os ids dos kits escolhidos (da pasta que a pessoa escolheu); vazio volta à imagem como veio. */
  kits?: string[]
  /** kitsSource: true esquece a pasta (sem diálogo). */
  clear?: boolean
}

/**
 * vvpost.secrets de uma página que declara secrets no manifesto: list (os nomes dos segredos do ambiente, sem valor) ou
 * seal (o valor de `name` cifrado para cada destinatário, depois da confirmação da pessoa no VVPost).
 */
export interface PluginPageSecretsInput {
  session: string
  pluginId: string
  pageId: string
  environmentId?: string
  op: 'list' | 'seal'
  /** seal: o segredo do ambiente (o nome da variável). */
  name?: string
  /** seal: o nome com que o valor vai dentro do envelope ({ [as]: valor }); padrão: name. */
  as?: string
  /** seal: os destinatários (até 50), com as chaves públicas cruas em base64. */
  recipients?: { id: string; publicKey: string; publicKeyPq?: string }[]
}

/** vvpost.findings de uma página: a lista dos achados ou a evidência de um do Histórico (workspace/page-findings.ts). */
export interface PluginPageFindingsInput {
  session: string
  pluginId: string
  pageId: string
  op: 'list' | 'evidence'
  /** list: os tipos pedidos (dentro dos que o manifesto declara). */
  kinds?: string[]
  /** evidence: o id do achado (a chave do teste) e a execução dele. */
  id?: string
  runId?: number
}

export interface PluginPageCallInput {
  session: string
  pluginId: string
  pageId: string
  environmentId?: string
  method: string
  params?: unknown
}

/** A resposta de vvpost.request como chega à página: sem nada da auth além do que o servidor devolveu. */
export type PluginPageResponse =
  | { ok: true; response: { status: number; statusText: string; headers: Record<string, string>; body: string; truncated: boolean; durationMs: number } }
  | { ok: false; error: { code: string; message: string } }

/** Exportar o resultado de uma consulta (editor de consultas): o app pergunta onde salvar e grava aos poucos. */
export interface DatabaseExportInput {
  /** Gerado pelo renderer: o progresso chega com ele, e `cancelRequest(id)` para. */
  id: string
  adapter: string
  connectorId: string
  environmentId?: string
  config: Record<string, unknown>
  /** Consulta salva do conector (banco): o SQL vem dela, e config leva só params e rowLimit. */
  query?: string
  format: 'csv' | 'tsv' | 'json' | 'jsonl' | 'xlsx' | 'sql' | 'markdown'
  /** Nome sugerido do arquivo, sem a extensão. */
  name?: string
  table?: string
  delimiter?: string
  bom?: boolean
}

export interface DatabaseExportResult {
  file: string
  rows: number
  masked: string[]
  durationMs: number
}

export interface HttpTimings {
  /** Do disparo até os cabeçalhos da resposta chegarem (time to first byte). */
  ttfbMs: number
  /** Leitura do corpo. */
  downloadMs: number
  totalMs: number
}

export interface HttpResponseData {
  status: number
  statusText: string
  headers: HttpHeader[]
  /** Corpo decodificado como UTF-8, cortado em `bodyLimitBytes`. */
  body: string
  /**
   * Os mesmos bytes em base64, só quando o corpo é binário (imagem, PDF, áudio, arquivo), para o
   * ResponseViewer mostrar a prévia, o hex e salvar o arquivo sem perder bytes.
   */
  bodyBase64?: string
  /** Tamanho real do corpo recebido, em bytes. */
  sizeBytes: number
  truncated: boolean
  timings: HttpTimings
  /** A conexão TLS que levou a requisição (https); ausente em http e quando o undici não disse o socket. */
  tls?: TlsInfo
}

/**
 * Protocolo, cifra e o grupo da troca de chaves de uma conexão TLS. `postQuantum`: o grupo usa
 * ML-KEM (X25519MLKEM768 e afins), e o tráfego gravado hoje não se decifra com um computador
 * quântico amanhã.
 */
export interface TlsInfo {
  /** "TLSv1.3", "TLSv1.2". */
  protocol?: string
  /** Nome padrão da cifra, ex.: TLS_AES_128_GCM_SHA256. */
  cipher?: string
  /** Grupo da troca de chaves, ex.: X25519MLKEM768, X25519, prime256v1. */
  group?: string
  postQuantum: boolean
}

export type HttpErrorCode =
  | 'INVALID_URL'
  | 'ABORTED'
  | 'TIMEOUT'
  | 'CONNECTION_REFUSED'
  | 'DNS_FAILURE'
  | 'TLS_FAILURE'
  | 'INVALID_REQUEST'
  | 'NETWORK_ERROR'
  /** O fluxo de auth do conector falhou (credencial recusada, token ausente...). */
  | 'AUTH_FAILED'
  /** Conector, ambiente ou variável do workspace com problema. */
  | 'CONFIG_ERROR'
  /** A política de quem dispara (IA pelo MCP, plugin) recusou: método, origem, ambiente ou limite. */
  | 'POLICY_DENIED'
  /** O fluxo de preparação da requisição falhou: a requisição não foi enviada. */
  | 'PREPARE_FAILED'
  /** O protocolo de plugin (adapter) não está instalado, ligado ou carregado. */
  | 'PLUGIN_UNAVAILABLE'
  /** O código do plugin lançou um erro (ou devolveu algo que não é JSON). */
  | 'PLUGIN_ERROR'
  /** O processo do plugin caiu (exceção sem tratamento, memória) ou foi encerrado por outra chamada travada. */
  | 'PLUGIN_CRASHED'
  /** Um script pre-request falhou (erro no código, plugin JavaScript desligado): a requisição não foi enviada. */
  | 'SCRIPT_ERROR'

/**
 * Onde se corrige um erro de configuração: o app mostra o atalho para a tela certa (ErrorNotice), e
 * o CLI e o MCP seguem com a mensagem, que já diz o arquivo e o campo.
 *
 * - environment: o ambiente (database.allowWrite, database.credentials, protected...), no Secrets.
 * - variable: a variável ou o segredo do ambiente, no Secrets.
 * - connector: o conector (baseUrl, auth), no Catálogo.
 * - plugins: um plugin desligado, proibido ou que falta, em Extensões.
 * - policy: a política da organização (VVPost Enterprise), em Configurações.
 * - network: a rede do cliente HTTP (exigir TLS pós-quântico, proxy, certificados), em Configurações › Rede.
 */
export type ConfigFix =
  | { kind: 'environment'; environmentId: string; field?: string }
  | { kind: 'variable'; name: string; environmentId?: string; secret?: boolean }
  | { kind: 'connector'; connectorId: string; field?: string }
  | { kind: 'plugins'; pluginId?: string }
  | { kind: 'policy' }
  | { kind: 'network' }

export interface HttpError {
  code: HttpErrorCode
  message: string
  /** Onde corrigir, quando o erro é de configuração e dá para saber. */
  fix?: ConfigFix
}

/** Como a auth do conector foi resolvida para esta requisição. */
export interface AuthUsage {
  type: 'bearer' | 'apiKey' | 'basic' | 'oauth2' | 'login' | 'digest' | 'ntlm' | 'awsSigV4' | 'oauth1'
  /** Conector da cadeia que define a auth. */
  from: string
  /** static: credencial fixa; cache: token em memória; fetched/refreshed: fluxo rodou agora. */
  source: 'static' | 'cache' | 'fetched' | 'refreshed'
  /** Tempo gasto obtendo a credencial. */
  ms: number
  /** Epoch em ms em que o token expira, quando o servidor informa. */
  expiresAt?: number
  /** O token em cache foi recusado (401) e a requisição foi repetida com um novo. */
  retried?: boolean
}

/** Erros de rede voltam como valor, não como exceção: o IPC perde o tipo de exceções. */
/** O que foi para a rede (URL final, headers herdados e da auth), com as credenciais mascaradas. */
export interface SentRequest {
  method: HttpMethod
  url: string
  headers: HttpHeader[]
}

/** Como o fluxo de preparação rodou antes da requisição (o tempo dele não entra nos timings da resposta). */
export interface PrepareUsage {
  flowId: string
  flowName: string
  outcome: 'success' | 'failed' | 'canceled'
  durationMs: number
  /** Nós que rodaram com sucesso: o que a requisição pode ler em $nodes. */
  nodes: string[]
  /** Primeiro nó que falhou, com o erro. */
  failed?: { nodeId: string; name: string; code: string; message: string }
}

/** Requisição feita pelo adapter de um plugin (gRPC, Kafka...), no lugar do HTTP. */
export interface PluginUsage {
  adapter: string
  /** console.* e ctx.log do plugin. */
  logs?: string
}

/**
 * O que acompanha toda resposta. `insecureTls`: a requisição foi a um https sem verificar o
 * certificado do servidor (tls.insecure do conector, insecureTls do endpoint ou da requisição, ou
 * a verificação desligada nas configurações / --insecure); quem mostra o resultado avisa.
 */
interface HttpResultMeta {
  auth?: AuthUsage
  sent?: SentRequest
  prepare?: PrepareUsage
  plugin?: PluginUsage
  scripts?: ScriptUsage
  insecureTls?: true
}

export type HttpResult =
  | ({ ok: true; response: HttpResponseData } & HttpResultMeta)
  | ({ ok: false; error: HttpError; timings: Pick<HttpTimings, 'totalMs'> } & HttpResultMeta)

/** Um teste declarado por vv.test num script da requisição. */
export interface ScriptTestResult {
  name: string
  passed: boolean
  message: string
  /** De onde veio o script: o id do conector, "endpoint" ou "request" (o do Quick Request). */
  from: string
}

/** O que os scripts da requisição fizeram (fase 13), ao lado da resposta. */
export interface ScriptUsage {
  /** Os scripts que rodaram, na ordem, como "pre:<origem>" e "post:<origem>". */
  ran: string[]
  tests: ScriptTestResult[]
  /** console.* dos scripts, com o nó de cada linha. */
  logs?: string
  /** Variáveis definidas pelos scripts (valem para as próximas requisições do mesmo ambiente). */
  variables: Record<string, string>
  /** Um script post que falhou; a resposta continua valendo. */
  error?: { script: string; message: string }
  durationMs: number
}

/** Conector com a herança aplicada, como o Quick Request mostra. Nunca traz valores de segredo. */
export interface CatalogConnector {
  id: string
  name: string
  /** Origem do conector compartilhado (catálogo corporativo), somente leitura; ausente nos do workspace. */
  shared?: string
  /** Ids da raiz até o conector. */
  chain: string[]
  /** Arquivo que define o conector, relativo ao workspace. */
  file?: string
  /** Definido num fluxo-base (docs/flows.md, Herança), não num .connector.vvpost.json. */
  asFlow?: true
  /** Modelo da URL base com basePath, ainda com {{VAR}}. */
  baseUrl?: string
  /** Headers herdados, como escritos nos arquivos (com {{VAR}}, sem valores). */
  headers: HttpHeader[]
  auth?: { type: AuthUsage['type']; from: string; summary: string }
  /** Conector que define o certificado mTLS herdado. */
  tlsFrom?: string
  /** O tls herdado (de tlsFrom) tem insecure: o certificado do servidor não é verificado. */
  insecureTls?: true
  /**
   * Variáveis que toda requisição do conector usa: baseUrl, headers herdados, mTLS e as que os
   * scripts da cadeia citam. A auth fica em authVariables, porque endpoint público vai sem ela.
   */
  variables?: string[]
  /** Variáveis da auth herdada (o login, o token, a chave), inclusive a requisição de login. */
  authVariables?: string[]
  /** Scripts pre e post da cadeia (fase 13), da raiz ao conector: rodam em toda requisição dele. */
  scripts?: { from: string; pre?: string; post?: string }[]
  endpoints: {
    id: string
    name: string
    /** Fluxo de requisição que define o endpoint (herda do conector); ausente nos do .connector.vvpost.json. */
    flowFile?: string
    description?: string
    /** Consulta de banco num .sql (databases/<conector>/...), não no .connector.vvpost.json. */
    sqlFile?: string
    method: HttpMethod
    path: string
    /** true: exige credencial; false: público; ausente: não declarado (requiresAuth do arquivo). */
    requiresAuth?: boolean
    /** true: obsoleto (ainda funciona, mas vai sair). */
    deprecated?: boolean
    /** true: sem verificar o certificado do servidor; false: verifica mesmo com o insecure do conector. */
    insecureTls?: boolean
    headers: HttpHeader[]
    body?: string
    /** JSON Schema do corpo (o do OpenAPI importado): o Quick Request e o Flow Studio montam o formulário dele. */
    bodySchema?: Record<string, unknown>
    /** Corpo estruturado (form, multipart, binário), como no arquivo (caminhos relativos ao workspace). */
    payload?: RequestPayload
    /** Endpoint chamado pelo adapter de um plugin (gRPC, Kafka...): config como escrita no arquivo. */
    plugin?: { adapter: string; config?: Record<string, unknown>; timeoutMs?: number }
    /** Scripts pre e post do endpoint, depois dos do conector. */
    scripts?: RequestScripts
    scenarios: CatalogScenario[]
    /** Exemplos de resposta, como no arquivo: o que o mock server devolve. */
    examples?: ResponseExample[]
    /** Dicas vivas do endpoint (seções da documentação), como no arquivo. */
    hints?: Hint[]
  }[]
  /** Herança quebrada (pai ausente, ciclo): o conector não pode ser usado. */
  error?: string
}

/** Conectores e ambientes do workspace aberto, para o Quick Request. */
export interface ConnectorCatalog {
  dir: string
  connectors: CatalogConnector[]
  /**
   * `protected`: ambiente protegido (policy/protected.ts), em que o app pede confirmação antes de disparar.
   * `variables`: os nomes que o ambiente declara (com o Compartilhado mesclado), para o aviso do que falta.
   */
  environments: { id: string; name: string; missingSecrets: string[]; protected: boolean; variables?: string[] }[]
  /** Arquivos ignorados por JSON ou schema inválido. */
  issues: { file: string; message: string }[]
  /** Arquivos de fluxo que viraram conectores e endpoints: o explorador mostra pela herança, não na lista de fluxos. */
  flowFiles?: string[]
  /** Conectores do projeto ainda no formato antigo (.connector.vvpost.json), que "Converter para fluxos" troca. */
  legacy?: number
  /** Arquivos do projeto ainda em JSON, que "Converter para .obk" (vvpost migrate --obk) troca pelo par em Open Backend. */
  jsonFiles?: number
}

export type AssertionOperator =
  | 'equals'
  | 'notEquals'
  | 'lessThan'
  | 'lessThanOrEqual'
  | 'greaterThan'
  | 'greaterThanOrEqual'
  | 'contains'
  | 'matches'
  | 'exists'
  | 'notExists'
  | 'matchesSchema'
  | 'matchesExample'

/** Asserção declarativa de um cenário. */
export interface ScenarioAssertion {
  /** status, responseTimeMs, body, body.<caminho> ou headers.<nome>. */
  target: string
  operator: AssertionOperator
  expected?: unknown
}

/** Cenário table-driven de um endpoint, como escrito no arquivo do conector (com {{VAR}}). */
export interface CatalogScenario {
  id: string
  name: string
  description?: string
  /** Grupos do teste (vvpost run --tag, filtro de tag na tela de Testes). */
  tags?: string[]
  overrides?: {
    body?: unknown
    payload?: RequestPayload | null
    headers?: Record<string, string | null> | null
    query?: Record<string, string | null>
    pathParams?: Record<string, string>
    /** pathParams que vão como estão, sem codificar (valor já codificado, como %E0). */
    rawPathParams?: string[]
  }
  assertions: ScenarioAssertion[]
}

/** Disparo em lote dos cenários de um conector: cada cenário roda uma vez por ambiente. */
export interface ScenarioRunInput {
  /** Gerado pelo renderer; permite cancelar com `cancelScenarios(runId)`. */
  runId: string
  connectorId: string
  /** Só estes endpoints (padrão: todos os do conector). */
  endpointIds?: string[]
  /** Só estes cenários, como "<endpoint>/<cenário>" (padrão: todos). */
  scenarioKeys?: string[]
  /** Ambientes da matriz; "" roda sem ambiente. Padrão: [""]. */
  environmentIds?: string[]
  /**
   * Execução orientada a dados: cada linha é uma iteração do lote inteiro (em cada ambiente),
   * com as colunas em {{coluna}} e {{$data.coluna}}, por cima das variáveis do ambiente.
   */
  data?: { name?: string; rows: Record<string, string>[] }
  /**
   * O gate de acesso dos endpoints com requiresAuth (cenário $sem-credencial, scenarios/access.ts).
   * Padrão: entra; false tira. Com scenarioKeys, entra só se pedido pelo nome.
   */
  accessCheck?: boolean
  /** Perfil de execução que escolheu o lote: só para o Histórico (filtro e comparação com a execução anterior do perfil). */
  profileId?: string
}

export interface AssertionResult extends ScenarioAssertion {
  passed: boolean
  /**
   * Valor encontrado na resposta, com o tipo dela (número, booleano, texto, objeto). Texto
   * longo é cortado em ~200 caracteres, e objeto ou lista maior que isso vira o resumo em JSON.
   */
  actual?: unknown
  message: string
}

/** Uma dica viva que casou com um resultado: o título e a seção da documentação (arquivo.md#seção). */
export interface HintMatch {
  title: string
  doc: string
  /** A linha da tabela que casou (as células), quando a seção tem uma tabela. */
  row?: string
  /** Prévia em Markdown: o cabeçalho e a linha da tabela, ou a seção (cortada). */
  preview?: string
}

export interface ScenarioResult {
  endpointId: string
  scenarioId: string
  /** "" quando rodou sem ambiente. */
  environmentId: string
  /** Linha do arquivo de dados (a partir de 1); ausente sem `data`. */
  iteration?: number
  /** Linha da massa do próprio cenário (scenario.data, a partir de 1). */
  row?: number
  /** Id da requisição no dispatcher (`<runId>:<n>`); ausente quando nem chegou a ser montada. */
  requestId?: string
  /** Quantas vezes foi repetida depois de um 429 (ou 503 com Retry-After); ausente sem repetição. */
  retries?: number
  /** passed: todas as asserções passaram; failed: alguma falhou; error: a requisição não chegou a ter resposta. */
  outcome: 'passed' | 'failed' | 'error'
  /** Método e URL como montados a partir do endpoint e dos overrides (ainda com {{VAR}}). */
  request: { method: HttpMethod; url: string }
  status?: number
  /** Tempo de rede da resposta (o mesmo do alvo responseTimeMs), ou até o erro. */
  durationMs: number
  /** DEPENDENCY_FAILED: um cenário de dependsOn não passou, e este nem foi enviado. */
  error?: { code: HttpErrorCode | 'DEPENDENCY_FAILED'; message: string }
  auth?: AuthUsage
  /** A requisição foi a um https sem verificar o certificado do servidor (insecureTls, tls.insecure). */
  insecureTls?: true
  /** Só as asserções que valem no ambiente (as de outros ambientes ficam de fora). */
  assertions: AssertionResult[]
  /** Valores de capture tirados da resposta, para os cenários que dependem deste. */
  captures?: Record<string, string>
  /** Começo do corpo da resposta, para o detalhe da célula. */
  bodyPreview?: string
  responseHeaders?: HttpHeader[]
  /** Dicas vivas do endpoint (endpoint.hints) que casaram com o resultado. */
  hints?: HintMatch[]
}

export interface ScenarioRunReport {
  runId: string
  connectorId: string
  /** Epoch em ms. */
  startedAt: number
  durationMs: number
  results: ScenarioResult[]
  totals: { passed: number; failed: number; error: number }
  /** O lote foi cancelado: cenários que não chegaram a rodar ficam de fora. */
  canceled: boolean
  /** Workspace ou conector com problema: nada rodou. */
  error?: string
  /** Com arquivo de dados: quantas iterações o lote teve e de que arquivo. */
  data?: { name?: string; iterations: number }
  /** Parou no primeiro que não passou (stopOnFailure): quantos ficaram sem rodar. */
  skipped?: number
  /** O prazo do lote (deadlineMs) acabou: o que estava em voo voltou ABORTED e o resto não rodou. */
  timedOut?: boolean
}

/** Fluxos do workspace aberto. */
export interface FlowCatalog {
  dir: string
  /** file: caminho relativo ao workspace, com "/". */
  flows: { file: string; flow: Flow; version?: string | null }[]
  /** Arquivos ignorados por JSON ou schema inválido. */
  issues: { file: string; message: string }[]
  /** Os fluxos em JSON, que o VVPost não abre mais (projeto só `.obk`): só a conversão. */
  retiredJson?: string[]
}

export interface FlowRunInput {
  /** Gerado pelo renderer; identifica os eventos e permite cancelar com `cancelFlow(runId)`. */
  runId: string
  /** O fluxo como está no canvas (pode ter edições ainda não salvas). */
  flow: Flow
  /** Ambiente que resolve os {{VAR}}; "" ou ausente roda sem ambiente. */
  environmentId?: string
  /** Roda o fluxo como este caso de `flow.cases`: as variáveis do caso nos nós e o resultado conferido pelo caso. */
  caseId?: string
  /** Perfil de execução que escolheu o fluxo: só para o Histórico. */
  profileId?: string
}

export type FlowNodeStatus = 'running' | 'success' | 'error' | 'skipped'

export type FlowErrorCode =
  | HttpErrorCode
  /** A resposta veio com status 4xx/5xx (e o nó não tem ignoreHttpErrors). */
  | 'HTTP_STATUS'
  /** O nó tem expectStatus e a resposta veio com outro status. */
  | 'UNEXPECTED_STATUS'
  /** Uma referência {{ $nodes... }} não pôde ser resolvida. */
  | 'EXPRESSION_ERROR'
  | 'PYTHON_NOT_FOUND'
  | 'PYTHON_ERROR'
  /** Uma condição com failWhenFalse não valeu. */
  | 'ASSERTION_FAILED'
  /** O polling da requisição esgotou o tempo ou as tentativas sem a condição valer. */
  | 'POLL_TIMEOUT'
  /** Nenhum evento aceito pelo nó webhook chegou no tempo limite. */
  | 'WEBHOOK_TIMEOUT'
  /** O nó webhook roda onde não há servidor de webhooks (ou ele não pôde ligar). */
  | 'WEBHOOK_UNAVAILABLE'

/** Resultado de um nó; `output` é exatamente o que entrou em $nodes.<nome>. */
export interface FlowNodeResult {
  nodeId: string
  name: string
  status: Exclude<FlowNodeStatus, 'running'>
  durationMs: number
  output?: { data: unknown; status?: number; headers?: Record<string, string>; durationMs?: number }
  /**
   * `property`: o campo do nó que causou o erro, como no arquivo do fluxo (`request.url`,
   * `request.headers.Authorization`, `python.code`), quando dá para saber.
   */
  error?: { code: FlowErrorCode; message: string; property?: string; fix?: ConfigFix }
  /** Requisição como montada, com a baseUrl do conector (ainda com {{VAR}}: valores do ambiente não voltam ao renderer). */
  request?: { method: HttpMethod; url: string }
  /** Tentativas feitas por uma requisição com polling. */
  attempts?: number
  auth?: AuthUsage
  /** A requisição foi a um https sem verificar o certificado do servidor (insecureTls, tls.insecure). */
  insecureTls?: true
  /** print() e stderr do nó Python; console.* e ctx.log de um nó de plugin. */
  logs?: string
  /** Versão do Python que rodou o nó Python (ex.: "3.12.3"). */
  python?: string
  /** Por que o nó foi pulado (ramo não escolhido, nó anterior com erro). */
  reason?: string
  /** Testes dos scripts do endpoint e do conector que rodaram em volta do nó de requisição. */
  tests?: ScriptTestResult[]
  /** Dicas vivas (do endpoint do nó e do fluxo) que casaram com o resultado do nó. */
  hints?: HintMatch[]
}

export type FlowRunEvent =
  | { runId: string; type: 'node'; nodeId: string; status: 'running' }
  | { runId: string; type: 'node'; nodeId: string; status: FlowNodeResult['status']; result: FlowNodeResult }

export interface FlowRunReport {
  runId: string
  flowId: string
  startedAt: number
  durationMs: number
  /** Na ordem em que os nós terminaram. */
  results: FlowNodeResult[]
  outcome: 'success' | 'failed' | 'canceled'
  /** Fluxo inválido ou workspace com problema: nada rodou. */
  error?: string
  /**
   * Execução de um caso do fluxo: o outcome é o do caso. `failures` diz o que o caso conferiu e
   * não valeu (asserções, erro esperado que não veio); `expectedError` é o nó que devia falhar.
   */
  case?: { id: string; name: string; failures: string[]; expectedError?: string }
  /**
   * O fluxo (ou o caso) nem rodou porque um fluxo do dependsOn não passou: outcome 'failed',
   * results vazio. `dependency` é a linha que falhou ("<fluxo>" ou "<fluxo>#<caso>").
   */
  skipped?: { code: 'DEPENDENCY_FAILED'; dependency: string; message: string }
  /** Transação de teste (database.rollback): os conectores de banco desfeitos no fim, e os que não desfizeram. */
  database?: { rolledBack: string[]; failed?: { connector: string; message: string }[] }
}

/** Problema de validação: JSON Pointer do campo ("" é a raiz) e a mensagem. */
export interface SchemaIssue {
  path: string
  message: string
}

/** Campo do bodySchema achatado para a tabela da documentação (ex.: items[].sku). */
export interface SchemaField {
  path: string
  type: string
  required: boolean
  description?: string
  /** Valores aceitos (enum ou const), como JSON. */
  values?: string[]
}

/** Um corpo guardado no conector (o padrão do endpoint ou o de um cenário) conferido com o bodySchema. */
export interface BodyCheck {
  /** "body" para o corpo padrão, ou o id do cenário. */
  source: string
  label: string
  issues: SchemaIssue[]
  /** O cenário espera 4xx: o corpo fora do schema é de propósito, e o validate não avisa. */
  expectsError?: true
}

export interface RegistryEndpoint {
  id: string
  name: string
  /** Markdown. */
  description?: string
  method: HttpMethod
  path: string
  /** baseUrl + basePath herdados + path, ainda com {{VAR}}. Ausente sem baseUrl na cadeia. */
  url?: string
  /** true: exige credencial; false: público (requiresAuth do arquivo). */
  requiresAuth?: boolean
  /** true: obsoleto (ainda funciona, mas vai sair). */
  deprecated?: boolean
  /** Dia em que sai do ar (AAAA-MM-DD). */
  sunset?: string
  /** Para onde migrar: <conector>/<endpoint> ou URL. */
  successor?: string
  headers: HttpHeader[]
  query: HttpHeader[]
  /** Parâmetros de query que a API aceita e o pedido não envia (os opcionais sem valor). */
  queryParams?: QueryParam[]
  bodySchema?: Record<string, unknown>
  /** O corpo é um schema compartilhado ({"$ref": "schema:<nome>"}): o bodySchema vem resolvido. */
  sharedSchema?: { name: string; file: string }
  fields: SchemaField[]
  /** Corpo padrão formatado. */
  body?: string
  /** Seção do arquivo de documentação marcada com {#id do endpoint}. */
  docs?: string
  /** Só com bodySchema: o corpo padrão e o de cada cenário com overrides.body. */
  checks: BodyCheck[]
  /** Só os exemplos de resposta com schema: o corpo de cada um conferido com o schema dele. */
  exampleChecks?: ExampleCheck[]
  scenarios: { id: string; name: string }[]
}

/** Uma resposta de exemplo conferida com o próprio schema; fora dele, o vvpost validate reprova. */
export interface ExampleCheck {
  id: string
  name: string
  status: number
  issues: SchemaIssue[]
}

/** Conector como o Connector Registry mostra: a camada do próprio arquivo e o resultado da herança. */
export interface RegistryConnector {
  id: string
  name: string
  version: string
  /** Markdown. */
  description?: string
  /** Arquivo do conector, relativo ao workspace. */
  file: string
  extends?: string
  /** Filhos diretos (que fazem extends deste), por nome. */
  children: string[]
  /** Ids da raiz até o conector (só o próprio quando a herança está quebrada). */
  chain: string[]
  /** O que o próprio arquivo define em config. */
  own: {
    baseUrl?: string
    basePath?: string
    headers: HttpHeader[]
    auth?: { type: string; summary: string }
    tls: boolean
  }
  /** Config efetiva depois da herança; ausente quando a herança está quebrada. */
  resolved?: {
    baseUrl?: { value: string; from: string }
    basePath: string
    /** Cada header com o conector que o define e os ancestrais cujo valor ele substitui. */
    headers: (HttpHeader & { from: string; overrides: string[] })[]
    auth?: { type: string; summary: string; from: string }
    /** Conector mais próximo com auth { "type": "none" }, que desliga a auth herdada. */
    authDisabledBy?: string
    tlsFrom?: string
  }
  endpoints: RegistryEndpoint[]
  /** Arquivo de documentação ao lado do conector (*.connector.vvpost.md) e a parte que não é de endpoint. */
  docs?: { file: string; overview: string }
  /** Diagramas Mermaid gerados a partir do conector. */
  diagrams: { hierarchy: string; auth?: string }
  /** Herança quebrada (pai ausente, ciclo). */
  error?: string
  /** Spec OpenAPI de onde o conector (ou o ancestral `from`) foi importado: dá para reimportar. */
  source?: { location: string; version?: string; from: string }
}

/** Catálogo de conectores do workspace aberto. */
export interface ConnectorRegistry {
  dir: string
  /** Ordenados por nome. */
  connectors: RegistryConnector[]
  /** Arquivos ignorados e seções de documentação sem endpoint. */
  issues: { file: string; message: string }[]
}

export type BodyValidation =
  | { ok: true }
  | { ok: false; issues: SchemaIssue[] }
  /** Sem bodySchema no endpoint, ou o texto não é JSON. */
  | { ok: false; message: string }

/** Tipo de nó (kind node) ou adapter de protocolo (kind adapter) que um plugin contribui. */
export interface PluginContribution {
  kind: 'node' | 'adapter'
  /** Tipo do nó (ex.: javascript.script) ou protocolo do adapter (ex.: graphql). */
  name: string
  title: string
  description?: string
  fields: PluginField[]
  /** Só em adapters: o adapter é o driver de um banco (docs/databases.md). */
  database?: import('@vvpost/schemas').PluginDatabaseDriver
}

/** O que o processo de um plugin pode fazer, além de ler a própria pasta (docs/plugins.md). */
export interface PluginPermissionsInfo {
  /** permissions.network do manifesto; vazio: sem rede própria (só ctx.http, pelo host). */
  network: string[]
  /** O adapter recebe a conexão resolvida do conector (credenciais incluídas). */
  connectorCredentials: boolean
  /** As regras em texto, para a interface. */
  summary: string[]
}

/** Plugin como o Extensions Hub mostra. */
export interface PluginInfo {
  id: string
  name: string
  version: string
  description?: string
  author?: string
  homepage?: string
  /** official: vem com o app (só pode ser desligado); user: instalado de uma pasta. */
  source: 'official' | 'user'
  /** Pasta do plugin. */
  dir: string
  enabled: boolean
  /** Processo do plugin: sobe no primeiro uso e para depois de um tempo sem uso. */
  state: 'stopped' | 'starting' | 'running'
  /** Impede o uso (ex.: conflito de tipo de nó com outro plugin ligado). */
  error?: string
  /** Última falha do processo (não carregou, caiu, memória): o próximo uso tenta de novo. */
  lastError?: string
  contributions: PluginContribution[]
  /** Extensões do editor de diagramas (contributes.diagrams): pacotes de ícones e blocos da paleta. */
  diagrams?: { iconPacks: { prefix: string; title: string }[]; blocks: number }
  /** Exportadores da documentação (contributes.exporters): o provider de um destino do vvpost.publish.json. */
  exporters?: { id: string; title: string; description?: string }[]
  /** Publicadores remotos da documentação (contributes.publishers), com os hosts a que publicam. */
  publishers?: { id: string; title: string; description?: string; hosts: string[] }[]
  /** Páginas do plugin (contributes.pages), com o conector com que cada uma fala. */
  pages?: { id: string; title: string; description?: string; connector?: string; repo?: { branches: string }; findings?: ('history' | 'contract' | 'docs')[]; containers?: boolean; secrets?: boolean; editor?: string[]; explorer?: boolean; chat?: boolean; docs?: boolean; menu?: boolean; history?: boolean }[]
  /** contributes.commands: vvpost <namespace> <comando> na CLI e <namespace>_<comando> no MCP. */
  commands?: { namespace: string; connector?: string; items: { name: string; description: string; access: 'read' | 'write' | 'destructive' | 'person' }[] }
  /** contributes.tools: programas que o plugin roda no Docker desta máquina (ctx.tools.run). */
  tools?: { id: string; description?: string }[]
  /** requires: os plugins de que este depende, com a faixa de versão de cada um. */
  requires?: Record<string, string>
  /** Só nos instalados e ligados: os de requires que não estão ligados na faixa ("id faixa"). */
  missingRequires?: string[]
  /** contributes.extensionPoints: os pontos que este abre para outros o estenderem. */
  extensionPoints?: { id: string; description: string }[]
  /** contributes.extends: os plugins que este estende. */
  extends?: string[]
  /** contributes.settings: o que a pessoa configura no plugin. */
  settings?: { id: string; title: string; description?: string; type: 'text' | 'file' | 'folder' | 'boolean' | 'select'; options?: string[]; required?: boolean; default?: string | boolean }[]
  /** As configurações obrigatórias sem valor. */
  missingSettings?: string[]
  permissions: PluginPermissionsInfo
  /** Só nos instalados: a assinatura conferida na instalação, contra as chaves confiáveis de agora. */
  signature?: PluginSignatureInfo
  /** Só nos instalados: de onde veio. */
  origin?: PluginOrigin
}

/**
 * Assinatura de um plugin (docs/plugins.md, "Assinatura"): unsigned (sem
 * vvpost-plugin.sig.json), invalid (não confere: impede a instalação), trusted (válida, de uma
 * chave confiável ou fixada pelo registro) ou untrusted (válida, de uma chave desconhecida).
 */
export interface PluginSignatureInfo {
  status: 'unsigned' | 'invalid' | 'trusted' | 'untrusted'
  publicKey?: string
  /** SHA-256 da chave, 16 bytes em grupos de 4 hex. */
  fingerprint?: string
  /** Impressão digital da chave ML-DSA-65, quando o plugin traz a assinatura pós-quântica. */
  fingerprintPq?: string
  /** Nome da chave confiável, ou "registro <nome>" quando o registro fixa a chave. */
  signer?: string
  /** Por que não confere (status invalid). */
  reason?: string
}

export interface PluginOrigin {
  kind: 'folder' | 'archive' | 'registry' | 'catalog'
  /** Pasta, arquivo, URL do pacote ou, do catálogo, repositório@commit. */
  location: string
  /** URL do índice, quando veio de um registro ou de uma fonte do catálogo. */
  registry?: string
  /** Do catálogo: o nome da fonte, o repositório do autor e o commit montado. */
  source?: string
  repository?: string
  commit?: string
  /** Do catálogo: o SHA-256 do pacote canônico, conferido com o índice na instalação. */
  artifactSha256?: string
}

/** Uma fonte do catálogo de plugins: o índice da Comunidade ou um índice que a pessoa acrescentou. */
export interface PluginCatalogSource {
  name: string
  /** index.json publicado (https) ou o repositório Git do índice (https, git@). */
  url: string
  /** A fonte Comunidade, que vem com o app: pode ser desligada, não removida. */
  builtin: boolean
  enabled: boolean
  /** Imposta ou desligada pela política da organização (o motivo): não sai, não liga nem desliga. */
  locked?: string
}

/** Um plugin de uma fonte do catálogo, como a aba Extensões e Plugins mostra. */
export interface PluginCatalogItem {
  source: { name: string; url: string; builtin: boolean }
  id: string
  name: string
  summary: string
  author: { name: string; github?: string }
  repository: string
  homepage?: string
  license: string
  categories: string[]
  /** A versão estável mais nova que roda neste VVPost; sem ela, `incompatible` diz por quê. */
  latest?: string
  incompatible?: string
  versions: string[]
  /** Da versão `latest` (ou da mais nova): rede declarada e se recebe as credenciais do conector. */
  network: string[]
  connectorCredentials: boolean
  contributes: Record<string, string[]>
  /** A entrada fixa a chave do autor: toda versão vem assinada por ela. */
  signed: boolean
  unmaintained?: boolean
  /** Versão instalada (de qualquer origem) e se veio desta fonte. */
  installed?: string
  installedFromHere?: boolean
  /** O id é de um plugin que vem com o app e não pode ser instalado. */
  official?: boolean
  /** Plugin oficial do catálogo: mantido pela equipe do VVPost (official/ do vvpost-plugins), assinado pela curadoria. */
  team?: boolean
  /** A versão instalada foi revogada por esta fonte: o motivo. */
  revoked?: string
  /** A política da organização não deixa instalar: o motivo. */
  blocked?: string
  /** A matriz noturna do índice carregou a versão mostrada nesta release do VVPost (o selo "testado com"). */
  tested?: string
  /** A matriz noturna viu a versão mostrada quebrar na próxima versão do VVPost (a main): qual e por quê. */
  breaksNext?: { vvpost: string; reason: string }
}

/** O que uma fonte oferece (ou o erro ao lê-la). */
export interface PluginCatalogListing {
  source: PluginCatalogSource
  /** pinned: assinado pela chave que o app fixa; valid: assinado, chave não fixada; unsigned: sem assinatura. */
  indexSignature: 'pinned' | 'valid' | 'unsigned'
  error?: string
  /** A lista veio da cópia do índice em disco: quando ela foi baixada. */
  cachedAt?: string
  /** A rede falhou e a cópia em disco entrou no lugar: o motivo. */
  offline?: string
  /** Leitura só do disco e a fonte ainda não tem cópia: a lista vem na leitura pela rede. */
  notCached?: boolean
  plugins: PluginCatalogItem[]
}

/** Chave pública em que o usuário confia para assinaturas de plugins. */
export interface TrustedPluginKey {
  publicKey: string
  fingerprint: string
  /** Pública ML-DSA-65 que acompanha a chave: com ela, só vale a assinatura que traz também a pós-quântica. */
  publicKeyPq?: string
  name: string
  addedAt: string
}

/** Um registro de plugins com o que ele oferece (ou o erro ao lê-lo). */
export interface PluginRegistryListing {
  url: string
  name: string
  error?: string
  plugins: {
    id: string
    name: string
    description?: string
    author?: string
    homepage?: string
    latest: string
    versions: string[]
    /** A versão mais nova exige a assinatura de uma chave fixada pelo registro. */
    signed: boolean
    /** Versão instalada, se houver (de qualquer origem). */
    installed?: string
    /** official: o id é de um plugin oficial e não pode ser instalado. */
    official?: boolean
  }[]
}

export interface PluginCatalog {
  plugins: PluginInfo[]
  /** Pastas ignoradas: sem manifesto, manifesto inválido, id repetido. */
  issues: { dir: string; message: string }[]
  /** Onde ficam os plugins instalados pelo usuário. */
  userDir: string
  /** kernelNetwork: plugins sem rede declarada rodam num namespace de rede vazio (Linux com user namespaces). */
  sandbox: { kernelNetwork: boolean }
  /** Chaves de assinatura em que o usuário confia. */
  trustedKeys: TrustedPluginKey[]
  /** URLs dos registros de plugins configurados. */
  registries: string[]
  /** Fontes do catálogo de plugins (a Comunidade primeiro). */
  sources: PluginCatalogSource[]
}

/** O que a instalação (de pasta, arquivo ou registro) vai copiar, mostrado antes de o usuário confirmar. */
export interface PluginInstallPreview {
  /** Identifica a prévia na chamada de `installPlugin`. */
  id: string
  sourceDir: string
  origin: PluginOrigin
  signature: PluginSignatureInfo
  plugin?: Omit<PluginInfo, 'source' | 'dir' | 'enabled' | 'state' | 'error' | 'lastError'>
  /** Versão já instalada que será substituída. */
  replaces?: string
  /** Contribuições que já vêm de outro plugin ligado. */
  conflicts?: string[]
  /** Impedem a instalação (manifesto inválido, id de um plugin oficial...). */
  problems: string[]
  canInstall: boolean
  files: number
  sizeBytes: number
  /** Do catálogo: como foi montado da fonte. */
  build?: PluginBuildInfo
}

/** O README de um plugin do catálogo, no commit fixado da versão. */
export interface PluginCatalogReadme {
  id: string
  version: string
  commit: string
  repository: string
  /** null: nem o índice nem o repositório (fora do GitHub) servem o README; a aba mostra o link. */
  markdown: string | null
  /** index: publicado pelo índice; repository: o arquivo no commit; cache: guardado de antes (o commit não muda). */
  from?: 'index' | 'repository' | 'cache'
}

/** Etapas da instalação pelo catálogo, na ordem. */
export type PluginCatalogStep = 'index' | 'fetch' | 'build' | 'verify'

/** Como um plugin do catálogo foi montado: receita, commit e o hash conferido com o índice. */
export interface PluginBuildInfo {
  recipe: 'none' | 'npm' | 'bundle'
  commit: string
  artifactSha256: string
  /** Pacotes que pediam scripts de instalação (não rodaram: o npm roda com --ignore-scripts). */
  installScripts: string[]
  /** A fonte revogou esta versão: o motivo. */
  revoked?: string
}

/** Conector do workspace como escrito no arquivo, para o editor. */
export interface ConnectorSource {
  /** Caminho relativo ao workspace, com "/". */
  file: string
  connector: Connector
  /** Versão do que foi lido (o arquivo, ou a base e os fluxos dela), para salvar sem passar por cima de outra gravação. */
  version?: string | null
}

/**
 * Evento recebido pelo servidor local de webhooks (docs/webhooks.md). Fica só em memória;
 * o corpo vem como o das respostas: texto UTF-8 e, se binário, os bytes em base64.
 */
export interface WebhookEvent {
  /** Sequencial no servidor, crescente: também é o cursor dos nós que esperam eventos. */
  id: number
  /** ISO 8601. */
  receivedAt: string
  method: string
  /** Caminho sem a query. */
  path: string
  /** Caminho com a query, como chegou. */
  url: string
  query: Record<string, string | string[]>
  headers: HttpHeader[]
  body: string
  bodyBase64?: string
  sizeBytes: number
  truncated: boolean
  /** Endereço de quem mandou (loopback, ou o túnel). */
  remoteAddress?: string
  /** Hook de .vvpost/webhooks.json que atendeu; ausente quando nenhum casou. */
  hookId?: string
  /** Assinatura HMAC conferida pelo hook. */
  signature?: 'valid' | 'invalid' | 'missing' | 'unconfigured'
  /** Por que o evento foi recusado (assinatura, método, Origin, Host, tamanho): recusados não disparam nada nem servem a nós. */
  rejected?: string
  /** O que o servidor respondeu. */
  response: { status: number; durationMs: number }
  /** O disparo do hook (fluxo ou cenários), quando há. */
  trigger?: WebhookTriggerResult
}

export interface WebhookTriggerResult {
  kind: 'flow' | 'scenarios'
  /** Id do fluxo ou do conector. */
  target: string
  environmentId: string
  status: 'queued' | 'running' | 'passed' | 'failed' | 'error' | 'skipped'
  message?: string
  durationMs?: number
  /** Execução no histórico do app, para abrir dali. */
  historyRunId?: number
}

/** Onde os nós webhook de um fluxo esperam os eventos (o servidor local, no app e no CLI). */
export interface WebhookSource {
  /** Id que o próximo evento vai ter: o que chegar daqui em diante. */
  cursor(): number
  /**
   * Raiz pública do servidor, para {{$webhookUrl}} nos nós do fluxo: a URL do túnel (Dev
   * Tunnels) quando há um aberto, senão a local (http://127.0.0.1:4480). null: ainda sem endereço.
   */
  baseUrl?(): string | null
  /**
   * O primeiro evento não recusado com id >= `since`, fora de `skip`, em que `accept` vale;
   * espera até `timeoutMs`. null no tempo limite.
   */
  wait(
    accept: (event: WebhookEvent) => boolean,
    options: { since: number; timeoutMs: number; skip?: ReadonlySet<number>; signal?: AbortSignal }
  ): Promise<WebhookEvent | null>
}

/** Um ícone no formato do Iconify: o miolo do SVG e o tamanho, quando foge do padrão do pacote. */
export interface DiagramIcon {
  body: string
  width?: number
  height?: number
  left?: number
  top?: number
}

/** Pacote de ícones dos diagramas (Iconify JSON), usado como prefixo:nome no Mermaid. */
export interface DiagramIconPack {
  prefix: string
  title: string
  pluginId: string
  pluginName: string
  icons: { prefix: string; icons: Record<string, DiagramIcon>; aliases?: Record<string, { parent: string }>; width?: number; height?: number }
}

/** Bloco pronto da paleta do editor de diagramas. */
export interface DiagramBlock {
  title: string
  category: string
  code: string
  description?: string
  icon?: string
  pluginId?: string
  pluginName?: string
}

/** O que os plugins ligados trazem para o editor de diagramas. */
export interface DiagramCatalog {
  iconPacks: DiagramIconPack[]
  blocks: DiagramBlock[]
  /** Pacotes que não carregaram (arquivo ausente, grande demais, JSON fora do formato). */
  issues: { pluginId: string; message: string }[]
}
