O time de produto quer uma busca por texto na listagem de artigos. Acrescente o parâmetro de query `search` ao
`GET /api/articles`: ele devolve só os artigos cujo título, descrição ou corpo contêm o texto, sem diferenciar
maiúsculas de minúsculas. Ele combina com os filtros que já existem (`tag`, `author`, `favorited`) e com a paginação
(`limit`, `offset`), e o `articlesCount` passa a contar só os artigos que a busca encontra. Sem `search`, nada muda.

Deixe o projeto compilando e a descrição da API atualizada com o parâmetro novo. Não quebre o que já funciona.
