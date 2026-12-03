-- Código de rastreio informado pela logística no evento pedido.enviado.
ALTER TABLE pedidos ADD COLUMN codigo_rastreio text;
