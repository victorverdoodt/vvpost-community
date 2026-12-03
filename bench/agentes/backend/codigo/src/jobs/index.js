// Jobs agendados: nome, expressão cron (fuso de São Paulo) e a função. Cada job recebe
// { pedidos, notificador, config, agora }.
import { expirarPedidos } from './expirar-pedidos.js'

export const jobs = [
  { nome: 'expirar-pedidos', cron: '0 * * * *', executar: expirarPedidos }
]
