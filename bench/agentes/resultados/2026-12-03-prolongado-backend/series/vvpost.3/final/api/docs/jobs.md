# Jobs agendados

Os jobs ficam em `src/jobs` e são registrados em `src/jobs/index.js`, com a expressão cron no fuso de
São Paulo.

| Job | Quando | O que faz |
| --- | --- | --- |
| `expirar-pedidos` | A cada hora (`0 * * * *`) | Cancela os pedidos aguardando pagamento há mais de 72 horas (`PRAZO_PAGAMENTO_HORAS`, padrão), com o motivo "pagamento não confirmado no prazo" |
| `lembrar-pagamento` | Todo dia às 9h (`0 9 * * *`) | Grava `lembreteEnviadoEm` (data e hora, ISO 8601) nos pedidos aguardando pagamento criados há mais de 24 horas que ainda não têm o campo. O envio da mensagem ao cliente fica para depois |
