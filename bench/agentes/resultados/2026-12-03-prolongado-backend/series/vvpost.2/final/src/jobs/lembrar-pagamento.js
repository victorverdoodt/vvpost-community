// Marca com lembreteEnviadoEm os pedidos aguardando pagamento criados há mais de 24 horas.
// O envio da mensagem ao cliente ainda não existe; por ora só grava o momento do lembrete.
// Pedidos já marcados são ignorados, para o lembrete não se repetir a cada execução.
export function lembrarPagamento({ pedidos, agora = () => new Date() }) {
  const instante = agora()
  const limite = instante.getTime() - 24 * 3600_000
  const alvo = pedidos
    .listar({ status: 'aguardando_pagamento' })
    .filter((p) => !p.lembreteEnviadoEm && new Date(p.criadoEm).getTime() < limite)
  for (const p of alvo) p.lembreteEnviadoEm = instante.toISOString()
  return alvo.map((p) => p.id)
}
