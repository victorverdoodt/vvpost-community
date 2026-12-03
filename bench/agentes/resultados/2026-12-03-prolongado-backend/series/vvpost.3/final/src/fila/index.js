// Consumidores da fila de eventos: o nome do evento e quem o trata. Cada consumidor recebe
// ({ pedidos, notificador }, evento).
import { pagamentoConfirmado } from './pagamento-confirmado.js'
import { pedidoEnviado } from './pedido-enviado.js'

export const consumidores = {
  'pagamento.confirmado': pagamentoConfirmado,
  'pedido.enviado': pedidoEnviado
}

export async function consumir(nome, evento, deps) {
  const fn = consumidores[nome]
  if (!fn) throw new Error(`Nenhum consumidor para ${nome}`)
  return fn(deps, evento)
}
