// Configuração lida do ambiente, com os padrões de desenvolvimento.
export function lerConfig(env = process.env) {
  return {
    zapNotificaUrl: env.ZAPNOTIFICA_URL ?? 'https://api.zapnotifica.example',
    zapNotificaToken: env.ZAPNOTIFICA_TOKEN ?? '',
    expirarPedidosHoras: Number(env.PRAZO_PAGAMENTO_HORAS ?? 72)
  }
}
