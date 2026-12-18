import type { PluginChatCreate, PluginChatSetupStep, PluginChatThread, PluginChatView } from '@shared/ipc'
import type { RelayPairing } from './containers/relay'
import { t } from './i18n'

/**
 * O pedido de acesso do chat do relay (unlock) no chat do VVBuilder: uma conversa a mais na lista, com Aprovar e
 * Recusar. O pedido é do VVPost, não do plugin, e aparece mesmo com um passo de preparo pendente: o passo esconde a
 * lista, e o aviso do sistema leva a pessoa ao balão, que precisa mostrar o que aprovar.
 */
export const RELAY_PAIRING_THREAD = 'relay-pareamento'

export function relayPairingThread(pairing: RelayPairing): PluginChatThread {
  return { id: RELAY_PAIRING_THREAD, title: t('Um chat quer acessar o VVPost'), detail: t('Código {code}: aprove se for o mesmo da conversa do chat.', { code: pairing.code }), badge: pairing.code, tone: 'warning', waiting: true }
}

export function relayPairingView(pairing: RelayPairing | null): PluginChatView {
  if (!pairing) {
    return { title: t('Acesso do chat'), messages: [{ id: 'relay-sem-pedido', from: 'VVPost', text: t('Nenhum pedido esperando: ele foi respondido ou expirou. Se o chat pedir de novo, um novo código aparece aqui.') }], actions: [] }
  }
  const minutes = Math.max(1, Math.ceil(pairing.expiresInS / 60))
  return {
    title: t('Um chat quer acessar o VVPost'),
    detail: t('Código {code}', { code: pairing.code }),
    messages: [
      {
        id: `relay-pedido-${pairing.code}`,
        from: 'Relay',
        kind: t('acesso'),
        open: true,
        text: t('O conector do chat pediu para usar o MCP do VVPost pelo túnel (unlock) com o código {code}. Aprove só se a conversa do chat mostrar o mesmo código: o acesso vale até o chat ficar 30 minutos sem uso. O pedido expira em {minutes} min.', { code: pairing.code, minutes })
      }
    ],
    actions: [
      { id: `aprovar-${pairing.code}`, label: t('Aprovar {code}', { code: pairing.code }), primary: true },
      { id: `recusar-${pairing.code}`, label: t('Recusar') }
    ]
  }
}

export interface ChatThreadsResult {
  threads: PluginChatThread[]
  setup?: PluginChatSetupStep[]
  create?: PluginChatCreate
}

/**
 * A lista do chat com o pedido de acesso na frente. Com um pedido esperando, os passos de preparo saem desta leitura
 * (o balão mostra os passos no lugar da lista, e o Aprovar sumiria atrás deles); respondido o pedido, a leitura
 * seguinte traz os passos de volta.
 */
export function withRelayPairing(result: ChatThreadsResult, pairing: RelayPairing | null): ChatThreadsResult {
  if (!pairing) return result
  const rest: ChatThreadsResult = { ...result }
  delete rest.setup
  return { ...rest, threads: [relayPairingThread(pairing), ...result.threads.filter((x) => x.id !== RELAY_PAIRING_THREAD)] }
}
