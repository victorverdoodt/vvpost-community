A Loja API ainda não tem documentação nem testes de contrato. O que o time tem é a coleção do Postman
que usa no dia a dia (`entrada/loja.postman_collection.json`, com as respostas salvas) e as
especificações OpenAPI das duas transportadoras que o código chama, também em `entrada/`. Monte a
documentação e os testes de contrato da Loja a partir disso e do código, onde o CLAUDE.md diz que eles
ficam:

1. A descrição da API da Loja (os cinco endpoints, com corpo, respostas e erros) e a das duas
   transportadoras.
2. Uma página de visão geral para quem vai integrar com a Loja: autenticação, os endpoints e como o
   frete é cotado.
3. Testes de contrato da Loja contra a homologação: para cada endpoint, ao menos um caso de sucesso e
   um de erro, conferindo o status e o formato do corpo. Eles precisam passar na homologação.

A pasta `entrada/` é só o material recebido: o que você montar não depende dela.
