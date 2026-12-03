# Frete

O frete é cotado na criação do pedido, pelo peso somado dos itens e pelo CEP de entrega. O cupom não afeta o frete: o desconto incide só sobre o subtotal, e o total é subtotal menos desconto mais frete.

Pedido com subtotal a partir de R$ 300,00 (30.000 centavos, antes do desconto do cupom) tem frete grátis: `freteCentavos` fica 0 e `freteGratis` é `true` (caso contrário, `false`). A cotação continua sendo feita, para saber a transportadora, e o total passa a ser subtotal menos desconto.

A TransNorte não leva pacotes acima de 30 kg. Pedido com peso total acima de 30.000 g é recusado antes da cotação, com `422 PESO_EXCEDIDO`.

1. A Loja pede a cotação à **TransNorte** (`POST /cotacoes`, peso em kg). O valor vem em reais e
   é convertido para centavos.
2. Se a TransNorte falhar (erro HTTP ou rede), o pedido não é criado e a API devolve
   `503 FRETE_INDISPONIVEL`, com a falha na mensagem.

O campo `transportadora` do pedido diz quem cotou: hoje, sempre `transnorte`.
`GET /pedidos?transportadora=...` filtra a lista por esse campo e pode ser combinado com `status` e com a paginação (`total` conta só os pedidos filtrados).

## Configuração

| Variável | Uso |
| --- | --- |
| `TRANSNORTE_URL` | Base da API da TransNorte (padrão `https://api.transnorte.example/v2`) |
| `TRANSNORTE_API_KEY` | Chave da TransNorte, enviada em `X-Api-Key` |
