// A API RealWorld (Conduit) em 6 stacks: a mesma especificação e a mesma suíte oficial em todas, para que a diferença
// entre linguagens não se confunda com a diferença entre projetos (plano do benchmark v2, repositórios médios).
// `commit` é o fixado no benchmark (06/12/2026).
// A especificação e a suíte hurl oficial (precisa do hurl 8: usa funções JSONPath da RFC 9535).
export const SUITE = { url: 'https://github.com/gothinkster/realworld', commit: '4248dbe042138a357578c15a655a38c12abba353' }

export const STACKS = [
  { id: 'express', linguagem: 'Node/Express', url: 'https://github.com/gothinkster/node-express-realworld-example-app', commit: '30b68e1e881462b2f4164ea09ab4c4f5699c7b0b' },
  { id: 'spring', linguagem: 'Java/Spring Boot', url: 'https://github.com/gothinkster/spring-boot-realworld-example-app', commit: 'ee17e31aafe733d98c4853c8b9a74d7f2f6c924a', prefixo: '/api' },
  { id: 'aspnet', linguagem: '.NET/ASP.NET Core', url: 'https://github.com/realworld-apps/aspnetcore-realworld-example-app', commit: '0b3599256ed4acbf839f10d5cc265f09f942135e' },
  { id: 'gin', linguagem: 'Go/Gin', url: 'https://github.com/realworld-apps/golang-gin-realworld-example-app', commit: 'de2be2ab883217c609a22b3872f200d9fad9cfb9' },
  { id: 'fastapi', linguagem: 'Python/FastAPI', url: 'https://github.com/nsidnev/fastapi-realworld-example-app', commit: '029eb7781c60d5f563ee8990a0cbfb79b244538c' },
  { id: 'rails', linguagem: 'Ruby/Rails 7', url: 'https://github.com/alexeymezenin/ruby-on-rails-realworld-example-app', commit: 'aa966ca9f018bab33b3bab9f15f185879a8048bd' }
]

// As 19 rotas da especificação (https://realworld-docs.netlify.app/specifications/backend/endpoints/), com o parâmetro
// de caminho como `{}`, a forma dos fatos `route` dos extratores.
export const ROTAS = [
  'POST /api/users/login',
  'POST /api/users',
  'GET /api/user',
  'PUT /api/user',
  'GET /api/profiles/{}',
  'POST /api/profiles/{}/follow',
  'DELETE /api/profiles/{}/follow',
  'GET /api/articles',
  'GET /api/articles/feed',
  'GET /api/articles/{}',
  'POST /api/articles',
  'PUT /api/articles/{}',
  'DELETE /api/articles/{}',
  'POST /api/articles/{}/comments',
  'GET /api/articles/{}/comments',
  'DELETE /api/articles/{}/comments/{}',
  'POST /api/articles/{}/favorite',
  'DELETE /api/articles/{}/favorite',
  'GET /api/tags'
]

/** `GET /articles/:slug` e `GET /articles/<slug>` viram `GET /articles/{}`, sem barra no fim. */
export function normalizar(rota) {
  const [metodo, ...resto] = rota.trim().split(/\s+/)
  const caminho = resto.join('')
    .replace(/\/+$/, '')
    .replace(/\{[^}]*\}|:[A-Za-z_]\w*|<[^>]+>|\*\w*/g, '{}')
  return `${metodo.toUpperCase()} ${caminho || '/'}`
}

/** As rotas achadas contra a especificação. `prefixo` é o que a configuração da stack põe na frente de todas. */
export function comparar(achadas, prefixo = '') {
  const comPrefixo = (r) => {
    const [metodo, caminho] = r.split(' ')
    if (!prefixo || caminho === prefixo || caminho.startsWith(`${prefixo}/`)) return r
    return `${metodo} ${prefixo}${caminho === '/' ? '' : caminho}`
  }
  const norm = [...new Set(achadas.map((r) => comPrefixo(normalizar(r))))]
  const esperadas = new Set(ROTAS)
  const acertos = ROTAS.filter((r) => norm.includes(r))
  return { acertos, faltas: ROTAS.filter((r) => !norm.includes(r)), falsosPositivos: norm.filter((r) => !esperadas.has(r)).sort() }
}
