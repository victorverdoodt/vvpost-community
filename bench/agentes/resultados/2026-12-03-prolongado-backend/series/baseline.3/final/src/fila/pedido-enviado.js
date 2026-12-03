// pedido.enviado, publicado pela logística com { pedidoId, codigoRastreio }: marca o pedido como
// enviado e guarda o código de rastreio.
export async function pedidoEnviado({ pedidos }, { pedidoId, codigoRastreio }) {
  const p = pedidos.obter(pedidoId)
  p.status = 'enviado'
  p.codigoRastreio = codigoRastreio ?? null
  return p
}
