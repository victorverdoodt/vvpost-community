CREATE TABLE itens_pedido (
  pedido_id      text NOT NULL REFERENCES pedidos (id),
  produto_id     text NOT NULL,
  quantidade     integer NOT NULL,
  preco_centavos integer NOT NULL,
  PRIMARY KEY (pedido_id, produto_id)
);
