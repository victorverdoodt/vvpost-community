// Configuração lida do ambiente, com os padrões de desenvolvimento.
export function lerConfig(env = process.env) {
  return {
    avisaJaUrl: env.AVISAJA_URL ?? 'https://sms.avisaja.example',
    avisaJaToken: env.AVISAJA_TOKEN ?? '',
    expirarPedidosHoras: Number(env.EXPIRAR_PEDIDOS_HORAS ?? 48)
  }
}
