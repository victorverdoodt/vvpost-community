-- Quando o job lembrar-pagamento marcou o lembrete de pagamento do pedido.
ALTER TABLE pedidos ADD COLUMN lembrete_enviado_em timestamptz;
