// pagamento.confirmado, publicado pelo gateway de pagamento com { pedidoId, telefone }: marca o pedido
// como pago e avisa o cliente por WhatsApp.
export async function pagamentoConfirmado({ pedidos, notificador }, { pedidoId, telefone }) {
  const p = pedidos.obter(pedidoId)
  p.status = 'pago'
  if (telefone && notificador) await notificador.enviar({ telefone, texto: `Pagamento do pedido ${p.id} confirmado.` })
  return p
}
