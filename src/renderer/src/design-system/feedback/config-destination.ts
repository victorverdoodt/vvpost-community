import type { ConfigFix } from '@shared/ipc'
import type { NavigateTarget } from '../../lib/navigate'
import { missingVariable, type MissingVariable } from './errors'
import { t } from '../../i18n'

/** Para onde um erro de configuração leva: o destino da navegação e o texto do botão. */
export interface ConfigDestination {
  target: NavigateTarget
  /** Texto do botão ("Liberar escrita no ambiente"). */
  label: string
  /** O que muda na tela de destino: o título do botão. */
  title: string
  /** Próxima ação no lugar da dica da categoria, quando o destino a diz melhor. */
  hint?: string
}

/** A dica do erro pelo campo do ambiente: a política genérica ("ajuste a política") não diz onde. */
const ENVIRONMENT_HINT: Record<string, () => string> = {
  'database.allowWrite': () => t('O ambiente decide se o banco aceita escrita: libere nas configurações do ambiente, ou rode num ambiente que libera.'),
  protected: () => t('Ambiente protegido (produção): o banco só lê. Tire a proteção só se o ambiente não for produção.'),
  'database.credentials': () => t('A credencial dinâmica do banco vem do ambiente: confira a referência ou tire database.credentials.')
}

/** Rótulo do campo do ambiente, como aparece em Secrets › Configurações do ambiente. */
const ENVIRONMENT_FIELD: Record<string, () => string> = {
  'database.allowWrite': () => t('Liberar escrita no ambiente'),
  'database.credentials': () => t('Abrir as credenciais do banco no ambiente'),
  'database.rowLimit': () => t('Abrir o limite de linhas do ambiente'),
  'database.timeoutMs': () => t('Abrir o tempo máximo do ambiente'),
  protected: () => t('Abrir a proteção do ambiente')
}

/**
 * Todo erro de configuração tem um lugar onde se corrige: o motor diz qual (`fix`), e sem ele o
 * código e a mensagem ainda apontam (a variável que faltou, o plugin, o servidor MCP). null quando
 * o erro não é de configuração (rede, resposta, cancelado).
 */
export function configDestination(code: string, message: string, fix?: ConfigFix, environmentId?: string): ConfigDestination | null {
  if (fix) {
    switch (fix.kind) {
      case 'environment':
        return {
          target: { module: 'secrets', environmentId: fix.environmentId, section: 'settings', ...(fix.field && { field: fix.field }) },
          label: ENVIRONMENT_FIELD[fix.field ?? '']?.() ?? t('Abrir as configurações do ambiente'),
          title: t('Secrets › Configurações do ambiente {env}', { env: fix.environmentId }),
          ...(ENVIRONMENT_HINT[fix.field ?? ''] && { hint: ENVIRONMENT_HINT[fix.field ?? '']!() })
        }
      case 'variable':
        return variableDestination({ name: fix.name, secret: !!fix.secret }, fix.environmentId ?? environmentId)
      case 'connector':
        return {
          target: { module: 'catalog', connectorId: fix.connectorId },
          label: t('Abrir o conector {id}', { id: fix.connectorId }),
          title: fix.field ? t('Catálogo › {id} › {field}', { id: fix.connectorId, field: fix.field }) : t('Catálogo › {id}', { id: fix.connectorId })
        }
      case 'plugins':
        return { target: { module: 'extensions' }, label: t('Abrir Extensões e Plugins'), title: fix.pluginId ?? t('Extensões e Plugins') }
      case 'network':
        return {
          target: { module: 'settings' },
          label: t('Abrir a rede nas Configurações'),
          title: t('Configurações › Rede e cookies'),
          hint: t('Exigir TLS pós-quântico está ligado: peça ao dono da API o TLS 1.3 com X25519MLKEM768, ou desligue a exigência em Configurações › Rede (a da organização, só quem administra o VVPost Enterprise).')
        }
      case 'policy':
        return {
          target: { module: 'settings' },
          label: t('Ver a política da organização'),
          title: t('Configurações › Política da organização'),
          hint: t('A política da organização decide isto, não o projeto: veja o que ela libera e peça a mudança a quem administra o VVPost Enterprise.')
        }
    }
  }
  const missing = missingVariable(code, message)
  if (missing) return variableDestination(missing, environmentId)
  switch (code) {
    case 'PLUGIN_UNAVAILABLE':
    case 'PLUGIN_CRASHED':
      return { target: { module: 'extensions' }, label: t('Abrir Extensões e Plugins'), title: t('Extensões e Plugins') }
    case 'MCP_ERROR':
      return { target: { module: 'mcp' }, label: t('Abrir MCP & IA'), title: t('MCP & IA') }
    case 'WEBHOOK_UNAVAILABLE':
      return { target: { module: 'settings' }, label: t('Abrir os serviços locais'), title: t('Configurações › Serviços locais') }
    case 'PYTHON_NOT_FOUND':
      return { target: { module: 'settings' }, label: t('Abrir as configurações'), title: t('Configurações') }
    case 'CONFIG_ERROR':
    case 'AUTH_FAILED':
      // Sem saber o campo, o ambiente da execução é onde ficam variáveis, segredos e credenciais.
      return environmentId
        ? { target: { module: 'secrets', environmentId }, label: t('Abrir o ambiente em Secrets'), title: t('Secrets › {env}', { env: environmentId }) }
        : null
    default:
      return null
  }
}

function variableDestination(missing: MissingVariable, environmentId: string | undefined): ConfigDestination {
  return {
    target: { module: 'secrets', ...(environmentId && { environmentId }), variable: missing.name },
    label: missing.secret ? t('Abrir no cofre') : t('Definir em Secrets'),
    title: missing.secret ? t('Abrir {name} no cofre', { name: missing.name }) : t('Definir {name} em Secrets', { name: missing.name })
  }
}
