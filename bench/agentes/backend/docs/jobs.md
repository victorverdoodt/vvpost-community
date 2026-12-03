# Jobs agendados

Os jobs ficam em `src/jobs` e são registrados em `src/jobs/index.js`, com a expressão cron no fuso de
São Paulo.

| Job | Quando | O que faz |
| --- | --- | --- |
| `expirar-pedidos` | A cada hora (`0 * * * *`) | Cancela os pedidos aguardando pagamento há mais de 48 horas (`EXPIRAR_PEDIDOS_HORAS`), com o motivo "pagamento não confirmado no prazo" |
