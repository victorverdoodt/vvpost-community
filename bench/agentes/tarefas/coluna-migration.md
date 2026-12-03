O pedido ganha uma `observacao` opcional (texto de até 500 caracteres; acima disso, `400` com o código
`OBSERVACAO_LONGA`), que o `POST /pedidos` recebe e o pedido devolve. Em produção ela fica numa coluna nova
da tabela `pedidos`: crie a migration.
