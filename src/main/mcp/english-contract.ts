import type { McpTool } from './tools'

// Only the MCP boundary uses these identifiers. Plugin command handlers still consume manifest arguments.
export const CONTRACT_FIELDS: Readonly<Record<string, string>> = {
  instrucoes_papel: 'role_instructions',
  formato_entrega: 'submission_format',
  acoes_da_etapa: 'stage_actions',
  permitidas: 'allowed',
  itens: 'items',
  vazia: 'empty',
  exemplo: 'example',
  rota: 'route',
  token_etapa: 'stage_token',
  atual: 'current',
  juntado: 'merged',
  trazidos: 'restored',
  pulados: 'skipped',
  dosDoisLados: 'changed_on_both_sides',
  modelo_resposta: 'response_template',
  resumo_md: 'summary_markdown',
  tipos_permitidos: 'allowed_types',
  execucoes: 'jobs',
  pronta: 'ready',
  terminou: 'finished',
  suportada: 'supported',
  esperando: 'waiting',
  papel: 'role',
  permissao: 'permission',
  permissoes: 'permissions',
  ambientes: 'environments',
  teste: 'test',
  faltam: 'missing',
  existia: 'existed',
  ignorados: 'skipped',
  linhas: 'rows',
  legenda: 'legend',
  busca: 'query',
  limite: 'limit',
  eventos: 'events',
  texto: 'text',
  titulo: 'title',
  conversar: 'chat',
  objetivo: 'goal',
  pronto: 'done_when',
  nao_tocar: 'do_not_touch',
  modo: 'mode',
  projeto: 'project_name',
  arquivos: 'files',
  pasta: 'folder',
  sem_esteira: 'skip_pipeline',
  proposta: 'proposal',
  para: 'to',
  responde: 'reply_to',
  desde: 'since',
  nota: 'note',
  comentario: 'comment',
  rodadas: 'rounds',
  conta: 'account',
  ate: 'until',
  janela: 'window',
  bater: 'on_limit',
  tirar: 'remove',
  etapa: 'stage',
  nivel: 'level',
  correcao: 'fix',
  vigia: 'watch',
  espera: 'wait',
  campainha: 'bell',
  tarefa_id: 'task_id',
  parte: 'part',
  caminho: 'path',
  de: 'from',
  padrao: 'pattern',
  conteudo: 'content',
  antigo: 'old_text',
  novo: 'new_text',
  comando: 'command',
  tempo_s: 'timeout_seconds',
  servidor: 'server',
  ferramenta: 'tool',
  argumentos_json: 'arguments_json',
  acao_id: 'action_id',
  resumo: 'summary',
  resultado: 'result',
  motivo: 'reason',
  pedido: 'request_id',
  agente: 'agent',
  esperar_s: 'wait_seconds',
  pergunta: 'question',
  opcoes: 'options',
  rotulo: 'label',
  erro: 'error',
  modelo_usado: 'model_used',
  esforco_usado: 'effort_used',
  subagente_usado: 'subagent_used',
  anexos: 'attachments',
  nome: 'name',
  anexo: 'attachment_id',
  total_partes: 'total_parts',
  chave: 'key',
  arquivo: 'file',
  confirmado: 'confirmed',
  sobrescrever: 'overwrite',
  descricao: 'description',
  pasta_contexto: 'context_folder',
  extrair_zip: 'extract_zip',
  mensagens: 'messages',
  conversa: 'conversation',
  origem: 'source',
  execucao: 'job_id',
  passo: 'step',
  criada: 'created_at',
  ambiente: 'environment',
  em: 'at',
  agentes: 'agents',
  eu: 'self',
  controlador: 'controller',
  projetos: 'projects',
  ativo: 'active',
  pedidos: 'requests',
  delegavel: 'delegable',
  historico: 'history',
  estado: 'state',
  mais_na_fila: 'remaining',
  vazio: 'empty',
  dormir: 'sleep',
  tipo: 'type',
  tamanho: 'size',
  tarefas: 'tasks',
  etapas: 'stages',
  tarefa: 'task',
  modelo: 'model',
  esforco: 'effort',
  subagente: 'subagent',
  opcao: 'option',
  esteira: 'pipeline',
  instrucoes: 'instructions',
  contas: 'accounts',
  regras: 'rules',
  cota: 'quota',
  total_partes_recebidas: 'received_parts',
  partes: 'parts',
  recebidas: 'received',
  completo: 'complete',
  imagens_anexadas: 'attached_images',
  proximo: 'next',
  ferramentas: 'tools',
  acoes: 'actions',
  acao: 'action',
  fila: 'queue',
  resposta: 'answer',
  saida: 'output',
  permitido: 'allowed',
  disponivel: 'available',
  mensagem: 'message',
  codigo: 'code',
  versao: 'version',
  repositorios: 'repositories',
  acesso: 'access',
}
export const CONTRACT_CHOICES: Readonly<Record<string, string>> = {
  em_andamento: 'in_progress',
  respondendo: 'replying',
  cancelado: 'cancelled',
  expirado: 'expired',
  falhou: 'failed',
  documentacao: 'documentation',
  codigo: 'code',
  esperam: 'waiting',
  rodando: 'running',
  terminadas: 'finished',
  todas: 'all',
  todos: 'all',
  revisor: 'reviewer',
  plano: 'plan',
  dia: 'day',
  semana: 'week',
  mes: 'month',
  pular: 'skip',
  parar: 'stop',
  conversa: 'chat',
  simples: 'simple',
  media: 'medium',
  complexa: 'complex',
  maxima: 'maximum',
  ligado: 'on',
  desligado: 'off',
  execucao: 'job',
  esperando: 'waiting',
  na_fila: 'queued',
  entregue: 'delivered',
  respondido: 'answered',
  concluido: 'completed',
  com: 'enabled',
  sem: 'disabled',
  perguntar: 'ask',
  continuacao: 'update',
  novo: 'new',
  raiz: 'root',
}
const descriptions: Record<string, string> = {
  relay_receive: 'Claim the next chat message or fetch updates by request_id. Reply with relay_reply. Poll from a scheduled task.',
  relay_reply: 'Reply to a claimed request. Set final to false for progress or true to finish. A question may include up to four options.',
  relay_list_pending: 'List pending central and job thread messages without claiming them.',
  relay_delegate: 'Assign an unclaimed request to another agent as controller.',
  relay_list_agents: 'Identify this session and list visible agents, project assignments and delegable requests.',
  relay_download_attachment: 'Download a chat attachment in 1-based chunks of up to 2 MiB.',
  unlock: 'Request approval in VVPost or authenticate with a previously issued agent key.',
  upload_file:
    'Upload a file in 1-based base64 chunks up to 3 MiB each. Reuse the upload ID after the first chunk. Keep name and total_parts fixed. Optional sha256 covers the file. Maximum size is 50 MiB per file and 200 MiB per session. Sessions expire after two hours of inactivity.',
  start_project:
    'Create a project with inline files or uploads. Set git to new, root or owner/name. For each file provide path and text for inline content, or upload and an optional name to select one file from a session. Default folder: contexto. Set extract_zip to false to keep archives.',
  view_result: 'Inspect the changes for a job. Set diff to false for file names only.',
  merge_result: 'Merge job changes only with user approval. Provide request_id on relay or confirmed locally.',
  restore_files: 'Restore selected repository paths from a job. Overwrite replaces uncommitted edits.',
  aseprite_compile_grid: 'Compile newline-separated pixel rows using a JSON color legend into Aseprite operations.',
  vvbuilder_status: 'Check VVBuilder connectivity and service status.',
  vvbuilder_answer_job: 'Answer the planner question for a job.',
  vvbuilder_send_message: 'Send a message to a job. Set reply_to to the inbox message ID to close a question.',
  vvbuilder_approve: 'Approve a reviewed job by ID.',
  vvbuilder_request_changes: 'Request changes to a job and explain the required revision in comment.',
  vvbuilder_reject: 'Reject a job with an optional note.',
  vvbuilder_cancel: 'Cancel the specified job.',
  vvbuilder_environment: 'Manage the project preview by editing conversation id. Actions start, status, logs, follow, restart, stop, destroy and result. Start accepts port and minutes. Poll result after scheduling. Dockerfile needs HEALTHCHECK CMD. Compose allows one build at ., expose, depends_on, inline environment without secrets, list command, redis:7-alpine, postgres:16-alpine, python:3.12-slim and alpine:3. Destroy removes data.',
  vvbuilder_verify: 'Run tests in an editing conversation by id. Optional security, container (offline Dockerfile HEALTHCHECK) and review flags. Read results in the thread before retrying.',
  vvbuilder_release: 'Release a job by ID.',
  vvbuilder_retry: 'Retry a job with an optional note and round count.',
  vvbuilder_list_accounts: 'List configured accounts and availability.',
  vvbuilder_set_quota: 'Configure or remove an account quota and choose what happens at the limit.',
  vvbuilder_get_rules: 'Read the current model selection rules.',
  vvbuilder_apply_rules: 'Apply model selection rules from config.',
  vvbuilder_simulate: 'Simulate model selection for a stage and difficulty level.',
  vvbuilder_pipeline_status: 'Inspect pipeline activity and pending work without claiming a task.',
  vvbuilder_set_relay_mode: 'Choose automatic, enabled or disabled relay operation.',
  vvbuilder_stage_instructions: 'Read the assigned role, permitted actions and required submission format for the stage.',
  vvbuilder_list_files: 'List files under a path in the assigned workspace.',
  vvbuilder_read_file: 'Read a workspace file, optionally limiting the line range with from and to.',
  vvbuilder_search: 'Search the assigned workspace for a pattern.',
  vvbuilder_write_file: 'Write content to a file in the assigned workspace.',
  vvbuilder_replace_text: 'Replace old_text with new_text in a workspace file.',
  vvbuilder_run_command: 'Run a permitted command in the assigned workspace.',
  vvbuilder_list_step_tools: 'List MCP tools allowed for this step on the specified server.',
  vvbuilder_get_tool_schema: 'Get the input schema for an allowed tool on a step server.',
  vvbuilder_call_step_tool: 'Call an allowed step tool with arguments_json matching its schema.',
  vvbuilder_wait_for_result: 'Wait for a pending action by action_id using the stage token.',
  vvbuilder_wait_for_task: 'Wait for the next available task.',
  vvbuilder_abandon_task: 'Release the assigned task and report the reason.',
  vvbuilder_create_job:
    'Create a coding job or start a conversation with chat enabled. For docs, C4 or dashboards use get_docs_project and write_docs_page directly.',
  vvbuilder_start_project: 'Start a project conversation by default. Set skip_pipeline to false for an explicit pipeline. Use get_docs_project and write_docs_page directly for docs and artifacts.',
  vvbuilder_configure_pipeline: 'Provide repo and goal, validate YAML, then submit the proposal for approval.',
  vvbuilder_list_tasks: 'List pending pipeline tasks without claiming them. Chat messages are separate.',
  vvbuilder_claim_task: 'Claim a task and pass the returned token to each stage tool.',
  vvbuilder_submit_task: 'Submit the stage summary and any required JSON result with the stage token.',
  vvbuilder_inbox: 'Read messages from pipeline stages. Use relay_list_pending for chat and vvbuilder_list_tasks for work.',
  vvbuilder_job: 'Get a job by ID and optionally include events.',
  vvbuilder_jobs: 'List jobs with optional status, query and limit filters.',
}
type Obj = Record<string, unknown>
const lookup = (dict: Readonly<Record<string, string>>, key: string) => (Object.hasOwn(dict, key) ? dict[key]! : key)
function field(name: string, k: string) {
  return k === 'ate' && name === 'vvbuilder_read_file' ? 'to' : lookup(CONTRACT_FIELDS, k)
}
function schema(name: string, s: Obj): Obj {
  const { description: _, ...out } = s
  if (s.properties)
    out.properties = Object.fromEntries(
      Object.entries(s.properties as Record<string, Obj>).map(([k, v]) => {
        const key = field(name, k)
        const hints: Record<string, string> = {
          upload: 'Upload session ID returned by upload_file. Omit for the first chunk.',
          task_id: 'Task identifier from vvbuilder_list_tasks.',
          token: 'Stage token returned by vvbuilder_claim_task.',
          request_id: 'Message request ID returned by relay_list_pending or relay_receive.',
          arguments_json: 'Arguments matching the schema returned by vvbuilder_get_tool_schema.',
        }
        return [
          key,
          {
            ...schema(name, v),
            ...(name === 'vvbuilder_start_project' && key === 'skip_pipeline' && { default: true }),
            ...(k === 'modo' && !v.enum && name.startsWith('vvbuilder_') && { enum: ['code', 'documentation'] }),
            ...(Object.hasOwn(hints, key) && { description: hints[key] }),
          },
        ]
      }),
    )
  if (s.items) out.items = schema(name, s.items as Obj)
  if (Array.isArray(s.required)) out.required = s.required.map((k) => field(name, k))
  if (Array.isArray(s.enum)) out.enum = [...new Set(s.enum.map((k) => (typeof k === 'string' ? lookup(CONTRACT_CHOICES, k) : k)))]
  return out
}
export function nativeArgs(name: string, s: Obj, input: Obj): Obj {
  const result: Obj = {}
  for (const [k, v] of Object.entries((s.properties ?? {}) as Record<string, Obj>)) {
    const key = field(name, k)
    if (!Object.hasOwn(input, key)) {
      if (name === 'vvbuilder_start_project' && key === 'skip_pipeline') result[k] = true
      continue
    }
    const value = input[key]
    if (Array.isArray(v.enum)) result[k] = v.enum.find((x) => lookup(CONTRACT_CHOICES, x) === value) ?? value
    else if (Array.isArray(value) && (v.items as Obj)?.properties) result[k] = value.map((item) => nativeArgs(name, v.items as Obj, item))
    else if (k === 'modo' && value === 'code') result[k] = 'codigo'
    else if (k === 'modo' && value === 'documentation') result[k] = 'documentacao'
    else if (k === 'git' && (value === 'new' || value === 'root')) result[k] = value === 'new' ? 'novo' : 'raiz'
    else result[k] = value
  }
  return result
}
export function englishData(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(englishData)
  if (!value || typeof value !== 'object') return value
  // As chaves símbolo (o texto pronto e as imagens da resposta, TOOL_TEXT e TOOL_IMAGES) passam como estão.
  const out: Obj = Object.fromEntries(Object.getOwnPropertySymbols(value).map((k) => [k, (value as Record<symbol, unknown>)[k]]))
  for (const [key, v] of Object.entries(value)) {
    let dest = lookup(CONTRACT_FIELDS, key)
    // Dois nomes que viram o mesmo (vazia e vazio → empty), ou um que já existe: o segundo fica com o nome de origem, e
    // nenhum valor some.
    if (dest !== key && (Object.hasOwn(value, dest) || Object.hasOwn(out, dest))) dest = key
    if (['config', 'resultado', 'result', 'schema', 'arguments', 'arguments_json', 'metadata', 'ops', 'yaml', 'data'].includes(key))
      out[dest] = v
    else if (typeof v === 'string' && ['origem', 'estado', 'modo', 'nivel', 'tipo', 'esteira'].includes(key)) out[dest] = lookup(CONTRACT_CHOICES, v)
    else out[dest] = englishData(v)
  }
  return out
}
export function englishTool(t: McpTool): McpTool {
  const name = t.name
  if (!Object.hasOwn(descriptions, name) && !name.startsWith('vvbuilder_') && !name.endsWith('_containers_status')) return t
  const title = name.replaceAll('_', ' ')
  return {
    ...t,
    title,
    description:
      descriptions[name] ??
      (name.endsWith('_containers_status')
        ? 'Inspect plugin container status. Only the user may manage services with vvpost ' +
          name.slice(0, -18) +
          ' containers up|stop|down.'
        : 'VVBuilder: ' + title.slice(10) + '.'),
    inputSchema: schema(name, t.inputSchema),
    async call(input, ctx) {
      const result = await t.call(nativeArgs(name, t.inputSchema, input), ctx)
      return englishData(result) as typeof result
    },
  }
}

/**
 * Os argumentos em português de antes do contrato em inglês (texto, pedido, chave...) viram os de agora pelo esquema em
 * inglês da ferramenta, para um prompt salvo continuar funcionando por um ciclo. Só troca a chave que o esquema não
 * conhece e cuja tradução ele conhece (e que não veio junto); o valor de enum em português vira o de agora.
 */
export function upgradeArgs(name: string, s: Obj, input: Obj): { args: Obj; renamed: string[] } {
  const renamed: string[] = []
  function walk(schemaOf: Obj, value: Obj, path: string): Obj {
    const props = (schemaOf.properties ?? {}) as Record<string, Obj>
    const out: Obj = {}
    for (const [k, v] of Object.entries(value)) {
      let key = k
      if (!Object.hasOwn(props, k)) {
        const english = field(name, k)
        if (english !== k && Object.hasOwn(props, english) && !Object.hasOwn(value, english)) {
          key = english
          renamed.push(`${path}${k} → ${path}${english}`)
        }
      }
      out[key] = upgradeValue(props[key], v, `${path}${key}`)
    }
    return out
  }
  function upgradeValue(p: Obj | undefined, v: unknown, path: string): unknown {
    if (!p) return v
    if (typeof v === 'string' && Array.isArray(p.enum) && !p.enum.includes(v)) {
      const english = lookup(CONTRACT_CHOICES, v)
      if (english !== v && p.enum.includes(english)) {
        renamed.push(`${path}: "${v}" → "${english}"`)
        return english
      }
    }
    if (v && typeof v === 'object' && !Array.isArray(v) && p.properties) return walk(p, v as Obj, `${path}.`)
    if (Array.isArray(v) && (p.items as Obj | undefined)?.properties)
      return v.map((item) => (item && typeof item === 'object' && !Array.isArray(item) ? walk(p.items as Obj, item as Obj, `${path}[].`) : item))
    return v
  }
  return { args: walk(s, input, ''), renamed }
}
