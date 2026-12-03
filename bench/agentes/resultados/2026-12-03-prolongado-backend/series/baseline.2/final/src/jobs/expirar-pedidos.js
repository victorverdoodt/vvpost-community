// Cancela os pedidos aguardando pagamento há mais de config.prazoPagamentoHoras.
export function expirarPedidos({ pedidos, config, agora = () => new Date() }) {
  const limite = agora().getTime() - config.prazoPagamentoHoras * 3600_000
  const expirados = pedidos.listar({ status: 'aguardando_pagamento' }).filter((p) => new Date(p.criadoEm).getTime() < limite)
  for (const p of expirados) {
    p.status = 'cancelado'
    p.motivoCancelamento = 'pagamento não confirmado no prazo'
  }
  return expirados.map((p) => p.id)
}
