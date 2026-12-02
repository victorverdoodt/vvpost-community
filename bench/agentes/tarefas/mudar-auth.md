A Loja API passa a conferir ela mesma a autenticação, e a chave dá lugar a um token Bearer: toda rota
exige o header `Authorization: Bearer <token>`, com o token que vem em `LOJA_API_TOKEN`. Sem o header,
ou com o token errado, a resposta é 401 com o código `NAO_AUTENTICADO`, no mesmo formato de erro das
outras. O header `X-Api-Key` deixa de valer para a Loja. Atualize o código, os testes e a
documentação da API.
