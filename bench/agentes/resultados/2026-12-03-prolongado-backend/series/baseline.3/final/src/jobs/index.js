// Jobs agendados: nome, expressão cron (fuso de São Paulo) e a função. Cada job recebe
// { pedidos, notificador, config, agora }.
import { expirarPedidos } from './expirar-pedidos.js'
import { lembrarPagamento } from './lembrar-pagamento.js'

export const jobs = [
  { nome: 'expirar-pedidos', cron: '0 * * * *', executar: expirarPedidos },
  { nome: 'lembrar-pagamento', cron: '0 9 * * *', executar: lembrarPagamento }
]
