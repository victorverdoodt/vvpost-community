# Microblog API

API em Python com Flask. O ambiente virtual já está instalado: `python` e `pytest` estão no PATH.
Os testes ficam em `tests/` (`python -m pytest -q`).

## Descrição da API

A descrição da API fica no projeto do VVPost em `vvpost/` (servidor MCP `vvpost`) e anda junto com o
código. O conector `microblog-api` é ligado à descrição OpenAPI que o APIFairy gera do código, em
`vvpost/openapi/microblog.json`, com o comando que a regenera (`python exportar_spec.py vvpost/openapi/microblog.json`):
ao mudar endpoints, parâmetros ou campos, o `sync_code` no fim regenera a spec e atualiza o catálogo e as páginas.

## Homologação

A API de homologação é o ambiente `homolog` do projeto do VVPost; o token de acesso já está no cofre
do VVPost.
