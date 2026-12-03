// Marca com lembreteEnviadoEm (ISO 8601) os pedidos aguardando pagamento criados há mais de 24 horas
// que ainda não têm lembrete. O envio da mensagem ao cliente fica para depois.
const LEMBRAR_APOS_HORAS = 24

export function lembrarPagamento({ pedidos, agora = () => new Date() }) {
  const hora = agora()
  const limite = hora.getTime() - LEMBRAR_APOS_HORAS * 3600_000
  const pendentes = pedidos
    .listar({ status: 'aguardando_pagamento' })
    .filter((p) => !p.lembreteEnviadoEm && new Date(p.criadoEm).getTime() < limite)
  for (const p of pendentes) p.lembreteEnviadoEm = hora.toISOString()
  return pendentes.map((p) => p.id)
}
