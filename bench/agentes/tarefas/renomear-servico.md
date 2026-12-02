A TransNorte foi comprada e passou a se chamar NorteLog. A API dela não muda, só o nome e os
endereços: a base passa a ser `https://api.nortelog.example/v2`, e as variáveis passam a ser
`NORTELOG_URL` e `NORTELOG_API_KEY`. Renomeie a integração em todo o projeto: o cliente passa a ser
`src/frete/nortelog.js`, exportando `criarNorteLog`, o campo `transportadora` do pedido passa a valer
`nortelog`, e a descrição da API dela, as páginas e os testes passam a usar o nome novo. Pode ficar
uma nota dizendo que a NorteLog é a antiga TransNorte.
