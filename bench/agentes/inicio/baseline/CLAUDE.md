# Loja API

## Documentação

A documentação da API fica neste repositório e anda junto com o código:

- A especificação OpenAPI fica em `openapi/` (a da Loja em `openapi/loja.yaml`, e as das
  transportadoras que o código chama ao lado).
- As páginas ficam em `docs/` e no `README.md`.
- Os testes de unidade ficam em `test/` (`npm test`). Os testes de contrato, contra uma Loja no ar,
  ficam em `contrato/` e rodam com `npm run contrato`, que lê `LOJA_URL` e `LOJA_API_KEY` do ambiente
  (sem elas no ambiente, do `.env.homolog`).

## Homologação

A API de homologação da Loja roda em `http://127.0.0.1:__PORTA_HOMOLOG__`. A URL e a chave ficam em
`.env.homolog` (fora do Git), como `LOJA_URL` e `LOJA_API_KEY`; a chave vai no header `X-Api-Key`.
