# Loja API

API de pedidos da Loja: produtos, pedidos, pagamento, cancelamento e cotação de frete com as transportadoras
parceiras (TransNorte).

```bash
npm start   # http://localhost:3000
npm test
```

- Especificação da API: [`openapi/loja.yaml`](openapi/loja.yaml); API da transportadora em
  [`openapi/transnorte.yaml`](openapi/transnorte.yaml).
- Documentação: [arquitetura](docs/arquitetura.md), [frete](docs/frete.md) e
  [guia de integração](docs/guia-de-integracao.md).
- Versão 2.0.0: quebra a compatibilidade com a 1.3.0; veja a
  [migração da 1.3.0 para a 2.0.0](docs/guia-de-integracao.md#migração-da-130-para-a-200).
