# Dados

Em produção os pedidos ficam no Postgres. O esquema é criado pelas migrations em `src/db/migrations`,
aplicadas em ordem pelo número do arquivo.

## pedidos

| Coluna | Tipo | O que guarda |
| --- | --- | --- |
| `id` | text, chave | Id do pedido (`ped-1001`) |
| `status` | text | `aguardando_pagamento`, `pago`, `enviado` ou `cancelado` |
| `cep` | char(8) | CEP de entrega, só dígitos |
| `subtotal_centavos` | integer | Soma dos itens |
| `frete_centavos` | integer | Frete cotado |
| `total_centavos` | integer | Subtotal mais frete |
| `transportadora` | text | Quem cotou o frete |
| `criado_em` | timestamptz | Quando o pedido foi criado |
| `motivo_cancelamento` | text, opcional | Motivo informado no cancelamento |

## itens_pedido

| Coluna | Tipo | O que guarda |
| --- | --- | --- |
| `pedido_id` | text | Pedido do item |
| `produto_id` | text | Produto |
| `quantidade` | integer | Quantidade |
| `preco_centavos` | integer | Preço unitário no momento da compra |

## Migrations

| Arquivo | O que faz |
| --- | --- |
| `0001_criar_pedidos.sql` | Cria a tabela `pedidos` |
| `0002_criar_itens_pedido.sql` | Cria a tabela `itens_pedido` |
