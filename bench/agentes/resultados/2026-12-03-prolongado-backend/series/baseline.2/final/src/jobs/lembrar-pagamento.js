// Marca com lembreteEnviadoEm os pedidos aguardando pagamento criados há mais de 24 horas que
// ainda não têm lembrete. O envio da mensagem ao cliente fica para depois.
export function lembrarPagamento({ pedidos, agora = () => new Date() }) {
  const limite = agora().getTime() - 24 * 3600_000
  const pendentes = pedidos
    .listar({ status: 'aguardando_pagamento' })
    .filter((p) => new Date(p.criadoEm).getTime() < limite && !p.lembreteEnviadoEm)
  for (const p of pendentes) p.lembreteEnviadoEm = agora().toISOString()
  return pendentes.map((p) => p.id)
}
