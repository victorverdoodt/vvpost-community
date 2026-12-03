// Marca com lembreteEnviadoEm os pedidos aguardando pagamento criados há mais de 24 horas e que
// ainda não foram marcados. O envio da mensagem ao cliente fica para depois.
const LIMITE_HORAS = 24

export function lembrarPagamento({ pedidos, agora = () => new Date() }) {
  const agoraData = agora()
  const limite = agoraData.getTime() - LIMITE_HORAS * 3600_000
  const lembrados = pedidos
    .listar({ status: 'aguardando_pagamento' })
    .filter((p) => !p.lembreteEnviadoEm && new Date(p.criadoEm).getTime() < limite)
  for (const p of lembrados) p.lembreteEnviadoEm = agoraData.toISOString()
  return lembrados.map((p) => p.id)
}
