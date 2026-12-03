O app quer buscar posts por texto. Os endpoints `GET /api/posts` e `GET /api/users/{id}/posts` passam a
aceitar o parâmetro de query opcional `q`: quando ele vem, a lista traz só os posts cujo texto contém
`q`, sem diferenciar maiúsculas de minúsculas, e a paginação (o `total` inclusive) conta só esses
posts. Sem `q`, nada muda. Atualize o código, os testes e a descrição da API.
