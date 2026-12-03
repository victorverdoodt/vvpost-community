// Marca com lembreteEnviadoEm os pedidos aguardando pagamento criados há mais de 24 horas
// que ainda não têm lembrete. O envio da mensagem ao cliente ainda não foi implementado.
const LEMBRAR_APOS_HORAS = 24

export function lembrarPagamento({ pedidos, agora = () => new Date() }) {
  const instante = agora()
  const limite = instante.getTime() - LEMBRAR_APOS_HORAS * 3600_000
  const alvos = pedidos
    .listar({ status: 'aguardando_pagamento' })
    .filter((p) => !p.lembreteEnviadoEm && new Date(p.criadoEm).getTime() < limite)
  for (const p of alvos) p.lembreteEnviadoEm = instante.toISOString()
  return alvos.map((p) => p.id)
}
