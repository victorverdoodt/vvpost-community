A Loja vai lançar a versão 2.0.0 da API com uma quebra de contrato de propósito: os erros passam a
seguir o Problem Details (RFC 9457). Toda resposta de erro tem `Content-Type: application/problem+json`
e o corpo `{ type, title, status, detail, codigo }`: `type` é `https://loja.example/erros/<codigo>`,
`title` é uma frase curta que descreve o código, `status` é o status HTTP, `detail` é a mensagem que
hoje vai em `erro.mensagem` e `codigo` é o código estável de hoje (`CEP_INVALIDO`, `PEDIDO_NAO_ENCONTRADO`
etc.). O formato antigo `{ erro: { codigo, mensagem } }` deixa de existir. Suba a versão para 2.0.0 e
registre a quebra na documentação, para os canais de venda saberem o que muda. Atualize o código, os
testes e a documentação da API.
