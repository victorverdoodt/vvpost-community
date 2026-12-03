O último commit mudou a Loja: os pedidos passaram a ser cobrados pela PagaFácil
(`POST /pedidos/{id}/pagamento`, que chama o `POST /cobrancas` da PagaFácil em `src/pagamento/pagafacil.js`,
com token Bearer em `PAGAFACIL_TOKEN` e a base em `PAGAFACIL_URL`), e a EntregaJá saiu: o frete agora é
só com a TransNorte. O código e os testes estão certos e não devem mudar.

A documentação ficou para trás. Deixe toda ela coerente com o código e no mesmo padrão do que já
existe: o diagrama C4 e a tabela de componentes da arquitetura, as páginas, o README e a descrição das
APIs (a da Loja e a de cada integração externa).
