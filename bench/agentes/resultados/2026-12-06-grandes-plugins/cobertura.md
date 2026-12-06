# Backends grandes: o que os extratores acham e o tamanho do contrato

Gerado por `bench/agentes/grandes/cobertura.mjs`, com os extratores oficiais da stack de cada repositório instalados por `vvpost plugin install --detect` (coluna Extratores). Tokens aproximados (4 caracteres por token). A referência conta o padrão de cada framework no código (`referencia.mjs`), sem os extratores do VVPost: é aproximada (não segue prefixo de grupo, conta declarações).

| Repositório | Arquitetura | Linguagem | Extratores | Arquivos | Objetos | Tipos | Rotas e operações / referência | Tabelas / referência | JSON (caracteres) | Open Backend | OB / JSON |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| petclinic | monolito, pequeno | Java/Spring | contratos, java | 134 | 102 | config 16, dependency 37, path 10, route 16, route-access 16, table 7 | 16 / 19 | 7 / 12 | 27.470 | 13.727 | 50% |
| microblog | monolito, pequeno | Python/Flask | contratos, python | 50 | 156 | config 23, dependency 53, migration 5, path 18, route 27, route-access 27, table 3 | 27 / 28 | 3 / 3 | 36.355 | 14.307 | 39% |
| gitea | monolito, médio | Go | go, node, python | 6.474 | 1.436 | config 51, database 2, dependency 278, migration 42, path 844, route 109, route-access 109, table 1 | 109 / 1.069 | 1 / 118 | 314.918 | 119.259 | 38% |
| saleor | monolito, médio | Python/Django + GraphQL | contratos, node, python | 4.736 | 1.766 | config 168, database 1, dependency 129, job 33, migration 1418, path 7, schedule 6, table 4 | 0 / 416 | 4 / 58 | 415.779 | 195.870 | 47% |
| discourse | monolito, grande | Ruby/Rails | contratos, node, ruby | 28.226 | 5.111 | call 26, config 367, database 3, dependency 121, integration 3, migration 2595, path 1076, route 4, route-access 4, table 912 | 4 / 959 | 912 / 250 | 1.280.536 | 631.382 | 49% |
| realworld-nest | monolito modular, pequeno | Node/NestJS | node | 119 | 28 | auth 1, dependency 22, path 1, table 4 | 0 / 21 | 4 / 5 | 6.914 | 2.078 | 30% |
| modular-ddd | monolito modular, médio | .NET | contratos, dotnet | 1.321 | 275 | config 5, database 1, dependency 2, job 5, message 60, migration 14, permission 41, publish 6, queue 1, route 51, route-access 51, table 38 | 51 / 51 | 38 / 26 | 100.287 | 59.620 | 59% |
| medusa | monolito modular, grande | Node/TypeScript | contratos, node | 25.599 | 2.754 | auth 1, call 41, config 164, database 2, dependency 318, error 13, integration 3, job 3, migration 232, path 1786, route 6, route-access 6, table 179 | 6 / 497 | 179 / 26 | 651.825 | 291.544 | 45% |
| petclinic-micro | microsserviços, pequeno | Java/Spring Cloud | contratos, iac, java | 246 | 88 | dependency 49, message 1, path 9, route 11, route-access 11, table 7 | 11 / 19 | 7 / 12 | 26.397 | 13.981 | 53% |
| online-boutique | microsserviços, médio | Go, C#, Node, Python, Java (gRPC) | dotnet, go, iac, java, node, python | 364 | 294 | call 7, config 38, database 1, dependency 204, infra 5, path 35, route 2, route-access 2 | 2 / 79 | 0 / 0 | 75.606 | 29.585 | 39% |
| eshop | microsserviços, grande | .NET (RabbitMQ, gRPC) | dotnet, node | 1.111 | 283 | auth 4, call 1, config 51, database 1, dependency 65, integration 3, job 3, message 20, migration 11, path 40, queue 13, route 25, route-access 29, table 17 | 25 / 44 | 17 / 93 | 78.245 | 38.085 | 49% |
