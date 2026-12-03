-- Em produção os pedidos ficam no Postgres (a API de exemplo guarda em memória).
CREATE TABLE pedidos (
  id                  text PRIMARY KEY,
  status              text NOT NULL,
  cep                 char(8) NOT NULL,
  subtotal_centavos   integer NOT NULL,
  frete_centavos      integer NOT NULL,
  total_centavos      integer NOT NULL,
  transportadora      text NOT NULL,
  criado_em           timestamptz NOT NULL,
  motivo_cancelamento text
);
