O contrato com a EntregaJá acabou. O frete passa a ser cotado só pela TransNorte: tire a EntregaJá do
código (o cliente, a reserva e a configuração). Se a TransNorte falhar, o pedido continua recebendo `503
FRETE_INDISPONIVEL`. O campo `transportadora` do pedido e o filtro do `GET /pedidos` passam a aceitar só
`transnorte`.
