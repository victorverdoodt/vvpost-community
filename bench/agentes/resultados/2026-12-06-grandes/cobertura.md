# Backends grandes: o que os extratores acham e o tamanho do contrato

Gerado por `bench/agentes/grandes/cobertura.mjs`, com os extratores oficiais da stack de cada repositório instalados por `vvpost plugin install --detect` (coluna Extratores). Tokens aproximados (4 caracteres por token). A referência conta o padrão de cada framework no código (`referencia.mjs`), sem os extratores do VVPost: é aproximada (não segue prefixo de grupo, conta declarações).

| Repositório | Arquitetura | Linguagem | Extratores | Arquivos | Objetos | Tipos | Rotas e operações / referência | Tabelas / referência | JSON (caracteres) | Open Backend | OB / JSON |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| petclinic | monolito, pequeno | Java/Spring | contratos, java | 134 | 104 | config 16, dependency 37, path 10, route 17, route-access 17, table 7 | 17 / 19 | 7 / 12 | 28.334 | 14.306 | 50% |
| microblog | monolito, pequeno | Python/Flask | contratos, python | 50 | 156 | config 23, dependency 53, migration 5, path 18, route 27, route-access 27, table 3 | 27 / 28 | 3 / 3 | 36.355 | 14.307 | 39% |
| gitea | monolito, médio | Go | contratos, go, node, python | 6.475 | 4.105 | config 51, database 2, dependency 278, migration 42, path 844, route 1387, route-access 1387, table 114 | 1.387 / 1.069 | 114 / 118 | 1.145.721 | 566.170 | 49% |
| saleor | monolito, médio | Python/Django + GraphQL | contratos, node, python | 4.736 | 2.262 | config 168, database 1, dependency 129, job 33, migration 1418, operation 449, path 7, schedule 6, table 51 | 449 / 416 | 51 / 58 | 552.618 | 249.074 | 45% |
