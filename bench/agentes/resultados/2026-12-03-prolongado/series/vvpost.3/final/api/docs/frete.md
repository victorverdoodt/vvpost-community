# Frete

O frete é cotado na criação do pedido, pelo peso somado dos itens e pelo CEP de entrega.

1. Antes de cotar, a Loja confere o peso total: acima de **30.000 g (30 kg)**, limite da TransNorte, o pedido
   é recusado com `422 PESO_EXCEDIDO` e a TransNorte nem é chamada.
2. A Loja pede a cotação à **TransNorte** (`POST /cotacoes`, peso em kg). O valor vem em reais e
   é convertido para centavos.
3. Com subtotal (antes do desconto) a partir de **R$ 300,00 (30.000 centavos)**, o frete é grátis: a cotação
   continua sendo feita (para saber a transportadora), mas o `freteCentavos` do pedido fica 0 e o total não
   soma frete. O pedido ganha `freteGratis` (`true` ou `false`).
4. Se a TransNorte falhar (erro HTTP ou rede), o pedido não é criado e a API devolve
   `503 FRETE_INDISPONIVEL`, com a falha na mensagem.

O campo `transportadora` do pedido diz quem cotou: só `transnorte`.

## Configuração

| Variável | Uso |
| --- | --- |
| `TRANSNORTE_URL` | Base da API da TransNorte (padrão `https://api.transnorte.example/v2`) |
| `TRANSNORTE_API_KEY` | Chave da TransNorte, enviada em `X-Api-Key` |
