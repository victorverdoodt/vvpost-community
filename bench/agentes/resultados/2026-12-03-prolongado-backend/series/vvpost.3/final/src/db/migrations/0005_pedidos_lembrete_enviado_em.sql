-- Quando o lembrete de pagamento foi registrado (job lembrar-pagamento).
ALTER TABLE pedidos ADD COLUMN lembrete_enviado_em timestamptz;
