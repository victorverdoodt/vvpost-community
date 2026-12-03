# Frete

O frete é cotado na criação do pedido, pelo peso somado dos itens e pelo CEP de entrega. O peso dos produtos é informação interna da logística: não aparece em `GET /produtos` nem em `GET /produtos/{id}`.

1. A Loja pede a cotação à **TransNorte** (`POST /cotacoes`, peso em kg). O valor vem em reais e
   é convertido para centavos.
2. Se a TransNorte falhar (erro HTTP ou rede), o pedido não é criado e a API devolve
   `503 FRETE_INDISPONIVEL`, com a falha da TransNorte na mensagem.

Antes da cotação, pedido com peso total acima de 30.000 g (limite da TransNorte) é recusado com
`422 PESO_EXCEDIDO`, sem chamar a TransNorte.

O campo `transportadora` do pedido diz quem cotou: hoje só `transnorte`.

## Frete grátis

Pedido com subtotal a partir de R$ 300,00 (30.000 centavos, antes do desconto do cupom) tem frete grátis:
`freteCentavos` fica 0 e o pedido traz `freteGratis: true` (`false` nos demais). A cotação é feita
mesmo assim, para saber a transportadora. O total é subtotal − desconto + `freteCentavos`.

## Configuração

| Variável | Uso |
| --- | --- |
| `TRANSNORTE_URL` | Base da API da TransNorte (padrão `https://api.transnorte.example/v2`) |
| `TRANSNORTE_API_KEY` | Chave da TransNorte, enviada em `X-Api-Key` |
