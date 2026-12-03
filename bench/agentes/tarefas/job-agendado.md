Crie o job `lembrar-pagamento`, que roda todo dia às 9h (`0 9 * * *`): para cada pedido aguardando
pagamento criado há mais de 24 horas, grava `lembreteEnviadoEm` (data e hora, ISO 8601) no pedido. O envio
da mensagem ao cliente fica para depois.
