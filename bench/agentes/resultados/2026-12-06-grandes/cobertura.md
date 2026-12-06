# Backends grandes: o que os extratores acham e o tamanho do contrato

Gerado por `bench/agentes/grandes/cobertura.mjs`. Tokens aproximados (4 caracteres por token). A referência conta o padrão de cada framework no código (`referencia.mjs`), sem os extratores do VVPost: é aproximada (não segue prefixo de grupo, conta declarações).

| Repositório | Arquitetura | Linguagem | Arquivos | Objetos | Tipos | JSON (caracteres) | Open Backend | OB / JSON |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| petclinic | monolito, pequeno | Java/Spring | 134 | 87 | config 16, dependency 37, path 10, route 17, table 7 | 17 / 19 | 7 / 12 | 19.737 | 8.508 | 43% |
| microblog | monolito, pequeno | Python/Flask | 50 | 129 | config 23, dependency 53, migration 5, path 18, route 27, table 3 | 27 / 28 | 3 / 3 | 26.090 | 8.471 | 32% |
| gitea | monolito, médio | Go | 6.474 | 1.898 | config 51, database 2, dependency 278, migration 42, path 844, route 567, table 114 | 567 / 1.069 | 114 / 118 | 388.036 | 134.634 | 35% |
| saleor | monolito, médio | Python/Django + GraphQL | 4.736 | 1.813 | config 168, database 1, dependency 129, job 33, migration 1418, path 7, schedule 6, table 51 | 0 / 416 | 51 / 58 | 428.635 | 200.548 | 47% |
| discourse | monolito, grande | Ruby/Rails | 28.226 | 6.744 | call 26, config 367, database 3, dependency 121, integration 3, migration 2595, path 1076, route 1641, table 912 | 1.641 / 959 | 912 / 250 | 1.617.230 | 769.042 | 48% |
| realworld-nest | monolito modular, pequeno | Node/NestJS | 119 | 49 | auth 1, dependency 22, path 1, route 21, table 4 | 21 / 21 | 4 / 5 | 11.165 | 3.746 | 34% |
| modular-ddd | monolito modular, médio | .NET | 1.321 | 224 | config 5, database 1, dependency 2, job 5, message 60, migration 14, permission 41, publish 6, queue 1, route 51, table 38 | 51 / 51 | 38 / 26 | 69.728 | 37.402 | 54% |
| medusa | monolito modular, grande | Node/TypeScript | 25.599 | 3.283 | auth 1, call 41, config 164, database 2, dependency 318, error 13, integration 3, job 3, migration 232, path 1787, route 540, table 179 | 540 / 497 | 179 / 26 | 780.018 | 355.470 | 46% |
| petclinic-micro | microsserviços, pequeno | Java/Spring Cloud | 246 | 95 | dependency 49, message 1, path 24, route 14, table 7 | 14 / 19 | 7 / 12 | 24.526 | 11.690 | 48% |
| online-boutique | microsserviços, médio | Go, C#, Node, Python, Java (gRPC) | 364 | 308 | call 7, config 38, database 1, dependency 204, infra 5, path 35, route 18 | 18 / 79 | 0 / 0 | 78.087 | 30.562 | 39% |
| eshop | microsserviços, grande | .NET (RabbitMQ, gRPC) | 1.111 | 257 | auth 4, call 1, config 51, database 1, dependency 65, integration 3, job 3, message 20, migration 11, path 40, queue 13, route 28, table 17 | 28 / 44 | 17 / 93 | 66.421 | 30.650 | 46% |
