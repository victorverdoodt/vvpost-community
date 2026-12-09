import { t } from '../../i18n'
/** Categoria do erro no padrão da spec. */
/** Categoria do erro, já no idioma da interface (Configuração, Rede, Política…). */
export type ErrorCategory = string

export interface ErrorDescription {
  category: ErrorCategory
  /** danger: não executou ou falhou; neutral: o usuário cancelou. */
  tone: 'danger' | 'neutral'
  /** Próxima ação, uma frase. */
  hint: string
}

const BY_CODE: Record<string, ErrorDescription> = {
  CONFIG_ERROR: {
    category: t('Configuração'),
    tone: 'danger',
    hint: t('Confira o ambiente escolhido e as variáveis e segredos pendentes em Secrets.')
  },
  AUTH_FAILED: {
    category: t('Autenticação'),
    tone: 'danger',
    hint: t('Confira as credenciais do conector no ambiente e renove o token.')
  },
  POLICY_DENIED: {
    category: t('Política'),
    tone: 'danger',
    hint: t('A política do projeto bloqueou a chamada; ajuste a política ou rode pelo app.')
  },
  PREPARE_FAILED: {
    category: t('Preparação'),
    tone: 'danger',
    hint: t('O fluxo de preparação parou antes da requisição; abra o fluxo no Flow Studio e veja o nó que falhou.')
  },
  INVALID_URL: {
    category: t('Requisição'),
    tone: 'danger',
    hint: t('Corrija a URL; variáveis {{VAR}} precisam de um ambiente.')
  },
  INVALID_REQUEST: { category: t('Requisição'), tone: 'danger', hint: t('Revise método, headers e corpo da requisição.') },
  TIMEOUT: {
    category: t('Rede'),
    tone: 'danger',
    hint: t('O servidor não respondeu a tempo; confira se ele está no ar ou aumente o timeout.')
  },
  CONNECTION_REFUSED: {
    category: t('Rede'),
    tone: 'danger',
    hint: t('Nada respondeu nesse endereço; confira a URL base e se o serviço está no ar.')
  },
  DNS_FAILURE: {
    category: t('Rede'),
    tone: 'danger',
    hint: t('O nome do host não foi encontrado; confira a URL base do ambiente.')
  },
  TLS_FAILURE: {
    category: t('Rede'),
    tone: 'danger',
    hint: t('O certificado foi recusado; confira o host e o mTLS do conector.')
  },
  NETWORK_ERROR: { category: t('Rede'), tone: 'danger', hint: t('Confira a conexão, o proxy e a URL base.') },
  ABORTED: { category: t('Cancelado'), tone: 'neutral', hint: t('A execução foi cancelada; rode de novo quando quiser.') },
  HTTP_STATUS: {
    category: t('Resposta'),
    tone: 'danger',
    hint: t('O servidor respondeu com erro; veja o corpo da resposta no nó.')
  },
  UNEXPECTED_STATUS: {
    category: t('Resposta'),
    tone: 'danger',
    hint: t('O passo esperava outro status (expectStatus); veja a resposta no nó.')
  },
  EXPRESSION_ERROR: {
    category: t('Expressão'),
    tone: 'danger',
    hint: t('Uma referência {{ $nodes... }} não foi resolvida; confira o nome do nó e o caminho.')
  },
  PYTHON_NOT_FOUND: {
    category: 'Python',
    tone: 'danger',
    hint: t('Instale o Python 3 ou ajuste o caminho nas configurações.')
  },
  PYTHON_ERROR: { category: 'Python', tone: 'danger', hint: t('O script falhou; veja os logs do nó.') },
  PLUGIN_UNAVAILABLE: { category: t('Plugin'), tone: 'danger', hint: t('Instale ou ligue o plugin em Extensões e Plugins.') },
  PLUGIN_ERROR: { category: t('Plugin'), tone: 'danger', hint: t('O plugin devolveu um erro; veja a mensagem e os logs.') },
  PLUGIN_CRASHED: {
    category: t('Plugin'),
    tone: 'danger',
    hint: t('O plugin caiu; rode de novo ou desligue-o em Extensões e Plugins.')
  },
  SCRIPT_ERROR: {
    category: t('Preparação'),
    tone: 'danger',
    hint: t('Um script pre-request falhou e a requisição não saiu; veja a mensagem e os logs na aba Scripts.')
  },
  ASSERTION_FAILED: {
    category: t('Resposta'),
    tone: 'danger',
    hint: t('A asserção do fluxo não valeu; veja o valor recebido no nó.')
  },
  DEPENDENCY_FAILED: {
    category: t('Resposta'),
    tone: 'danger',
    hint: t('Um cenário ou fluxo do dependsOn não passou; corrija-o primeiro.')
  },
  POLL_TIMEOUT: {
    category: t('Resposta'),
    tone: 'danger',
    hint: t('A condição do polling não valeu a tempo; veja a última resposta ou aumente o tempo limite.')
  },
  WEBHOOK_TIMEOUT: {
    category: t('Resposta'),
    tone: 'danger',
    hint: t('O evento não chegou a tempo; veja no módulo Webhooks o que chegou e confira o caminho, o hook e a condição do nó.')
  },
  GIT_ERROR: {
    category: 'Git',
    tone: 'danger',
    hint: t('Confira o remoto, as credenciais do Git e se há merge em andamento; a causa acima vem do próprio git.')
  },
  SCHEMA_INVALID: {
    category: t('Schema'),
    tone: 'danger',
    hint: t('Corrija o arquivo para o JSON Schema v1 (o MCP mostra o schema em get_schema); até lá, ele fica fora do workspace.')
  },
  MCP_ERROR: {
    category: 'MCP',
    tone: 'danger',
    hint: t('Confira se outra instância do VVPost já usa a porta do servidor MCP e ligue de novo.')
  },
  RUNNER_ERROR: {
    category: t('Configuração'),
    tone: 'danger',
    hint: t('O runner não terminou a execução; veja a saída do CLI no runner e os segredos que ele precisa resolver.')
  },
  RUNNER_LOST: {
    category: t('Rede'),
    tone: 'danger',
    hint: t('O runner parou de responder ao Control Plane no meio da execução; rode de novo.')
  },
  WEBHOOK_UNAVAILABLE: {
    category: t('Configuração'),
    tone: 'danger',
    hint: t('O servidor de webhooks não está ligado; ligue-o na barra de status ou libere a porta 4480.')
  }
}

/** Categoria, tom e próxima ação para um código de erro do motor. Código desconhecido vira um erro genérico. */
export function describeError(code: string): ErrorDescription {
  return BY_CODE[code] ?? { category: t('Requisição'), tone: 'danger', hint: t('Veja a mensagem acima e tente de novo.') }
}

/**
 * Por que um teste não passou, cada um com a sua aparência: a
 * asserção não valeu (a API respondeu), a rede não entregou, o projeto está mal configurado
 * (ambiente, segredo, conector, auth) ou a política bloqueou.
 */
export type FailureKind = 'assertion' | 'transport' | 'config' | 'policy' | 'canceled'

export const FAILURE_LABEL: Record<FailureKind, string> = {
  assertion: t('Falha de asserção'),
  transport: t('Falha de transporte'),
  config: t('Erro de configuração'),
  policy: t('Bloqueio de política'),
  canceled: t('Cancelado')
}

/** Texto curto da célula da matriz para quem não chegou a ter resposta. */
export const FAILURE_SHORT: Record<FailureKind, string> = {
  assertion: t('asserção'),
  transport: t('rede'),
  config: t('config'),
  policy: t('política'),
  canceled: t('cancelado')
}

/** O tipo de falha de um código de erro do motor; sem código, a asserção falhou. */
export function failureKind(code?: string | null): FailureKind {
  if (!code || code === 'ASSERTION_FAILED') return 'assertion'
  const { category } = describeError(code)
  // A categoria já vem no idioma da interface.
  if (category === t('Rede')) return 'transport'
  if (category === t('Política')) return 'policy'
  if (category === t('Cancelado')) return 'canceled'
  return 'config'
}

/** A variável que faltou num erro do motor: o segredo sem valor no cofre ou a variável fora do ambiente. */
export interface MissingVariable {
  name: string
  /** true: segredo declarado sem valor no cofre local; false: variável que o ambiente não define. */
  secret: boolean
}

const MISSING_SECRET = /segredo \{\{\s*([^{}]+?)\s*\}\} (?:sem valor|não tem valor)/
const MISSING_VARIABLE = /variável \{\{\s*([^{}$]+?)\s*\}\} (?:não definida|sem ambiente ativo)/

/**
 * Lê na mensagem de um erro de configuração qual variável faltou ("segredo {{X}} sem valor no cofre
 * local", "variável {{X}} não definida no ambiente ativo"), para o erro levar ao Secrets nela.
 */
export function missingVariable(code: string, message: string): MissingVariable | null {
  if (code !== 'CONFIG_ERROR' && code !== 'RUNNER_ERROR' && code !== 'PREPARE_FAILED' && code !== 'AUTH_FAILED') return null
  const secret = MISSING_SECRET.exec(message)
  if (secret) return { name: secret[1]!, secret: true }
  const variable = MISSING_VARIABLE.exec(message)
  return variable ? { name: variable[1]!, secret: false } : null
}

