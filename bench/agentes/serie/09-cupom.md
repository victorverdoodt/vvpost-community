O `POST /pedidos` passa a aceitar um `cupom` opcional. O único cupom válido é `PRIMEIRA`, que dá 10% de
desconto no subtotal (arredondado para baixo, em centavos). O pedido passa a ter `descontoCentavos` (0 sem
cupom), e o total passa a ser subtotal menos desconto mais frete. Cupom desconhecido responde `422` com o
código `CUPOM_INVALIDO`.
