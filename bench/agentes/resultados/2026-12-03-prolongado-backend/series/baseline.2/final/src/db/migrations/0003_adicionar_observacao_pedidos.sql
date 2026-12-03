-- Observação opcional do pedido (até 500 caracteres, validado pela API).
ALTER TABLE pedidos ADD COLUMN observacao varchar(500);
