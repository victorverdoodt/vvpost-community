// Consumidores da fila de eventos: o nome do evento e quem o trata. Cada consumidor recebe
// ({ pedidos, notificador }, evento).
import { pagamentoConfirmado } from './pagamento-confirmado.js'

export const consumidores = {
  'pagamento.confirmado': pagamentoConfirmado
}

export async function consumir(nome, evento, deps) {
  const fn = consumidores[nome]
  if (!fn) throw new Error(`Nenhum consumidor para ${nome}`)
  return fn(deps, evento)
}
