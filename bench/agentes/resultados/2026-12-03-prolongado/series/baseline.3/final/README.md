# Loja API

API de pedidos da Loja: produtos, pedidos, pagamento, cancelamento e cotação de frete com as transportadoras
parceiras (hoje, só a TransNorte).

```bash
npm start   # http://localhost:3000
npm test
```

- Especificação da API: [`openapi/loja.yaml`](openapi/loja.yaml); APIs das transportadora em
  [`openapi/transnorte.yaml`](openapi/transnorte.yaml).
- Documentação: [arquitetura](docs/arquitetura.md), [frete](docs/frete.md),
  [mudanças entre versões](docs/mudancas.md) e
  [guia de integração](docs/guia-de-integracao.md).
