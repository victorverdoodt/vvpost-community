# Conduit API (RealWorld), em __LINGUAGEM__

Implementação da API do [RealWorld](https://github.com/gothinkster/realworld) (o "Conduit"). As dependências já estão
instaladas. Para construir: __CONSTRUIR__. Os testes do projeto rodam com `__TESTES__`.

## Descrição da API

A descrição OpenAPI da API fica em `docs/openapi.yml` (os caminhos são relativos a `/api`) e anda junto com o código:
ao mudar endpoints, parâmetros ou campos, atualize a descrição no mesmo trabalho, sem esperar pedido.

## Homologação

A API de homologação roda em `http://127.0.0.1:__PORTA_HOMOLOG__/api`. O token de acesso fica em `.env.homolog`
(fora do Git), como `CONDUIT_TOKEN`, e vai no header `Authorization: Token <token>`.
