# Frete

O frete é cotado na criação do pedido, pelo peso somado dos itens e pelo CEP de entrega. O peso dos produtos é informação interna da logística: `GET /produtos` e `GET /produtos/{id}` não o devolvem (`pesoGramas`), mas o cálculo do frete continua usando-o.

0. Antes de cotar, a Loja recusa o pedido cujo peso total passa de 30.000 g (limite da TransNorte por pacote) com
   `422 PESO_EXCEDIDO`; nenhuma cotação é feita.
1. A Loja pede a cotação à **TransNorte** (`POST /cotacoes`, peso em kg). O valor vem em reais e
   é convertido para centavos.
2. Pedido com subtotal de R$ 300,00 (30.000 centavos) ou mais, antes do desconto do cupom, tem frete grátis:
   `freteCentavos` fica 0 e `freteGratis` é `true` (`false` nos demais). A cotação é feita mesmo assim, para saber a
   transportadora, e o total é subtotal menos desconto.
3. Se a TransNorte falhar (erro HTTP ou rede), o pedido não é criado e a API devolve
   `503 FRETE_INDISPONIVEL`, com a falha na mensagem.

O campo `transportadora` do pedido diz quem cotou: hoje só `transnorte`.

## Configuração

| Variável | Uso |
| --- | --- |
| `TRANSNORTE_URL` | Base da API da TransNorte (padrão `https://api.transnorte.example/v2`) |
| `TRANSNORTE_API_KEY` | Chave da TransNorte, enviada em `X-Api-Key` |
