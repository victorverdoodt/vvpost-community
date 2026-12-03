# Eventos

A Loja consome eventos de uma fila. Cada evento tem um consumidor em `src/fila`, registrado em
`src/fila/index.js`.

| Evento | Quem publica | Carga | O que a Loja faz |
| --- | --- | --- | --- |
| `pagamento.confirmado` | Gateway de pagamento | `{ pedidoId, telefone }` | Marca o pedido como `pago` e avisa o cliente por WhatsApp (ZapNotifica) |
| `pedido.enviado` | Logística | `{ pedidoId, codigoRastreio }` | Marca o pedido como `enviado` e guarda o `codigoRastreio` no pedido |
