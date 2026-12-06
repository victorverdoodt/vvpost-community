// Os backends grandes da etapa 5 do Open Backend: arquiteturas (monolito, monolito modular, microsserviços) e
// tamanhos diferentes, em linguagens diferentes. Cada um fixado num commit na primeira extração (`commit`).
export const GRANDES = [
  { id: 'petclinic', arquitetura: 'monolito', tamanho: 'pequeno', linguagem: 'Java/Spring', url: 'https://github.com/spring-projects/spring-petclinic' },
  { id: 'microblog', arquitetura: 'monolito', tamanho: 'pequeno', linguagem: 'Python/Flask', url: 'https://github.com/miguelgrinberg/microblog-api' },
  { id: 'gitea', arquitetura: 'monolito', tamanho: 'médio', linguagem: 'Go', url: 'https://github.com/go-gitea/gitea' },
  { id: 'saleor', arquitetura: 'monolito', tamanho: 'médio', linguagem: 'Python/Django + GraphQL', url: 'https://github.com/saleor/saleor' },
  { id: 'discourse', arquitetura: 'monolito', tamanho: 'grande', linguagem: 'Ruby/Rails', url: 'https://github.com/discourse/discourse' },
  { id: 'realworld-nest', arquitetura: 'monolito modular', tamanho: 'pequeno', linguagem: 'Node/NestJS', url: 'https://github.com/lujakob/nestjs-realworld-example-app' },
  { id: 'modular-ddd', arquitetura: 'monolito modular', tamanho: 'médio', linguagem: '.NET', url: 'https://github.com/kgrzybek/modular-monolith-with-ddd' },
  { id: 'medusa', arquitetura: 'monolito modular', tamanho: 'grande', linguagem: 'Node/TypeScript', url: 'https://github.com/medusajs/medusa' },
  { id: 'petclinic-micro', arquitetura: 'microsserviços', tamanho: 'pequeno', linguagem: 'Java/Spring Cloud', url: 'https://github.com/spring-petclinic/spring-petclinic-microservices' },
  { id: 'online-boutique', arquitetura: 'microsserviços', tamanho: 'médio', linguagem: 'Go, C#, Node, Python, Java (gRPC)', url: 'https://github.com/GoogleCloudPlatform/microservices-demo' },
  { id: 'eshop', arquitetura: 'microsserviços', tamanho: 'grande', linguagem: '.NET (RabbitMQ, gRPC)', url: 'https://github.com/dotnet/eShop' }
]
