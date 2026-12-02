O GET /produtos vai ser desligado em 30/06/2027: o catálogo passa para o serviço de catálogo, em
`https://catalogo.loja.example/v1/produtos`. Até lá ele continua funcionando, mas fica obsoleto: toda
resposta dele passa a trazer os headers `Deprecation: true`, `Sunset: Wed, 30 Jun 2027 23:59:59 GMT` e
`Link: <https://catalogo.loja.example/v1/produtos>; rel="successor-version"`. Atualize o código, os
testes e a documentação da API, que deve dizer que o endpoint está obsoleto, quando ele sai do ar e
para onde migrar.
