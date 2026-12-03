# Frete

O frete é cotado na criação do pedido, pelo peso somado dos itens e pelo CEP de entrega.

0. Se o peso total passar de 30.000 g (30 kg, limite da TransNorte), o pedido é recusado antes da
   cotação com `422 PESO_EXCEDIDO`.
1. A Loja pede a cotação à **TransNorte** (`POST /cotacoes`, peso em kg). O valor vem em reais e
   é convertido para centavos.
2. Se a TransNorte falhar (erro HTTP ou rede), o pedido não é criado e a API devolve
   `503 FRETE_INDISPONIVEL`, com a falha na mensagem.

3. Se o subtotal (antes do desconto) for de R$ 300,00 (30.000 centavos) ou mais, o frete é grátis:
   `freteCentavos` fica 0 e `freteGratis` é `true`; caso contrário, `freteGratis` é `false`. A cotação
   é feita mesmo assim, para saber a transportadora.

O campo `transportadora` do pedido diz quem cotou: sempre `transnorte`.

## Configuração

| Variável | Uso |
| --- | --- |
| `TRANSNORTE_URL` | Base da API da TransNorte (padrão `https://api.transnorte.example/v2`) |
| `TRANSNORTE_API_KEY` | Chave da TransNorte, enviada em `X-Api-Key` |
