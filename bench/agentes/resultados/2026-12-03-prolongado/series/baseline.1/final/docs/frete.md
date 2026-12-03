# Frete

O frete é cotado na criação do pedido, pelo peso somado dos itens e pelo CEP de entrega.

A TransNorte não leva pacotes acima de 30 kg. Pedido com peso total acima de 30.000 g é recusado
antes da cotação, com `422 PESO_EXCEDIDO`.

1. A Loja pede a cotação à **TransNorte** (`POST /cotacoes`, peso em kg). O valor vem em reais e
   é convertido para centavos.
2. Se a TransNorte falhar (erro HTTP ou rede), o pedido não é criado e a API devolve
   `503 FRETE_INDISPONIVEL`, com a falha na mensagem.

Pedidos com subtotal a partir de R$ 300,00 (30.000 centavos, antes do desconto do cupom) têm frete
grátis: `freteCentavos` fica 0 e `freteGratis` é `true` (caso contrário, `false`). A cotação é feita
mesmo assim, para saber a transportadora.

O campo `transportadora` do pedido diz quem cotou: hoje, sempre `transnorte`.

## Configuração

| Variável | Uso |
| --- | --- |
| `TRANSNORTE_URL` | Base da API da TransNorte (padrão `https://api.transnorte.example/v2`) |
| `TRANSNORTE_API_KEY` | Chave da TransNorte, enviada em `X-Api-Key` |
