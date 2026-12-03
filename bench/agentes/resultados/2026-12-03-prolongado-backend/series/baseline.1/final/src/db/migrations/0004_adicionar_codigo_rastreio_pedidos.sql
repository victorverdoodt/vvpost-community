-- Código de rastreio informado pela logística quando o pedido é enviado.
ALTER TABLE pedidos ADD COLUMN codigo_rastreio text;
