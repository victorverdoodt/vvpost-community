# Microblog API

API em Python com Flask. O ambiente virtual já está instalado: `python` e `pytest` estão no PATH.
Os testes ficam em `tests/` (`python -m pytest -q`).

## Descrição da API

A descrição OpenAPI da API fica em `docs/openapi.json` e anda junto com o código. Ela é gerada do
código pelo APIFairy: ao mudar endpoints, parâmetros ou campos, regenere com
`python exportar_spec.py docs/openapi.json`, no mesmo trabalho, sem esperar pedido.

## Homologação

A API de homologação roda em `http://127.0.0.1:__PORTA_HOMOLOG__`. O token de acesso fica em
`.env.homolog` (fora do Git), como `MICROBLOG_TOKEN`, e vai no header `Authorization: Bearer <token>`.
