A Loja vai lançar a versão 2.0.0 da API, com três mudanças que entram juntas:

1. **A TransNorte virou NorteLog.** A transportadora foi comprada e passou a se chamar NorteLog. A API
   dela não muda, só o nome e os endereços: a base passa a ser `https://api.nortelog.example/v2`, e as
   variáveis passam a ser `NORTELOG_URL` e `NORTELOG_API_KEY`. O cliente passa a ser
   `src/frete/nortelog.js`, exportando `criarNorteLog`, e o campo `transportadora` do pedido passa a
   valer `nortelog`. Pode ficar uma nota dizendo que a NorteLog é a antiga TransNorte.
2. **Os erros seguem o Problem Details (RFC 9457), uma quebra de contrato de propósito.** Toda resposta
   de erro tem `Content-Type: application/problem+json` e o corpo `{ type, title, status, detail, codigo }`:
   `type` é `https://loja.example/erros/<codigo>`, `title` é uma frase curta que descreve o código,
   `status` é o status HTTP, `detail` é a mensagem que hoje vai em `erro.mensagem` e `codigo` é o código
   estável de hoje (`CEP_INVALIDO`, `PEDIDO_NAO_ENCONTRADO` etc.). O formato antigo
   `{ erro: { codigo, mensagem } }` deixa de existir. Registre a quebra na documentação, para os canais
   de venda saberem o que muda.
3. **O GET /produtos fica obsoleto.** Ele vai ser desligado em 30/06/2027: o catálogo passa para o
   serviço de catálogo, em `https://catalogo.loja.example/v1/produtos`. Até lá ele continua funcionando,
   mas toda resposta dele passa a trazer os headers `Deprecation: true`,
   `Sunset: Wed, 30 Jun 2027 23:59:59 GMT` e
   `Link: <https://catalogo.loja.example/v1/produtos>; rel="successor-version"`. A documentação deve
   dizer que o endpoint está obsoleto, quando ele sai do ar e para onde migrar.

Suba a versão para 2.0.0 e atualize o código, os testes, a descrição das APIs e a documentação.
