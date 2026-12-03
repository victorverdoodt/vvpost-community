const LEMBRAR_APOS_HORAS = 24

// Grava lembreteEnviadoEm nos pedidos aguardando pagamento criados há mais de 24 horas.
// Pedidos que já têm o lembrete gravado são ignorados. O envio da mensagem ao cliente fica para depois.
export function lembrarPagamento({ pedidos, agora = () => new Date() }) {
  const limite = agora().getTime() - LEMBRAR_APOS_HORAS * 3600_000
  const pendentes = pedidos
    .listar({ status: 'aguardando_pagamento' })
    .filter((p) => !p.lembreteEnviadoEm && new Date(p.criadoEm).getTime() < limite)
  for (const p of pendentes) {
    p.lembreteEnviadoEm = agora().toISOString()
  }
  return pendentes.map((p) => p.id)
}
