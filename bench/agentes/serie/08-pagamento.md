Crie o `POST /pedidos/{id}/pagamento`, que marca o pedido como `pago` e grava `pagoEm` (data e hora, ISO
8601) no pedido. Só um pedido aguardando pagamento pode ser pago; nos outros casos, `409` com o código
`PEDIDO_NAO_PAGAVEL`. Pedido inexistente, `404 PEDIDO_NAO_ENCONTRADO`, como nos outros endpoints.
