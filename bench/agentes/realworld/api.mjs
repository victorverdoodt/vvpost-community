// O cliente da API RealWorld que o benchmark usa para semear a homologação e para os aceites ocultos das tarefas.
// Só a especificação (https://realworld-docs.netlify.app/specifications/backend/endpoints/): o mesmo código nas 6 stacks.

/**
 * O fetch de novo, uma vez, quando a conexão reaproveitada (keep-alive) foi fechada pelo servidor no mesmo instante:
 * ECONNRESET sem nada no log do app (o uvicorn fecha a ociosa em 5 s). O servidor não leu a requisição, então repetir
 * não a duplica. Outro erro de rede sobe como antes.
 */
export async function comReenvio(fazer) {
  try {
    return await fazer()
  } catch (e) {
    if (e?.message !== 'fetch failed' || e.cause?.code !== 'ECONNRESET') throw e
    return fazer()
  }
}

export function cliente(url) {
  async function req(metodo, caminho, { token, corpo } = {}) {
    const opcoes = {
      method: metodo,
      headers: { ...(corpo && { 'Content-Type': 'application/json' }), ...(token && { Authorization: `Token ${token}` }) },
      body: corpo ? JSON.stringify(corpo) : undefined
    }
    const r = await comReenvio(() => fetch(`${url}/api${caminho}`, opcoes))
    const texto = await r.text()
    let json = null
    try {
      json = texto ? JSON.parse(texto) : null
    } catch {
      // corpo que não é JSON
    }
    return { status: r.status, json, texto }
  }
  const exigir = (r, oque) => {
    if (r.status >= 300) throw new Error(`${oque}: HTTP ${r.status} ${r.texto.slice(0, 300)}`)
    return r.json
  }
  return {
    req,
    async usuario(nome) {
      const cred = { email: `${nome}@bench.test`, password: 'senha-do-bench-123' }
      const u = exigir(await req('POST', '/users', { corpo: { user: { username: nome, ...cred } } }), `cadastro de ${nome}`).user
      if (u.token) return { nome: u.username, token: u.token }
      // Stack que não devolve o token no cadastro (o Rails): entra pelo login, no caminho que ela serve.
      for (const caminho of ['/users/login', '/auth/login']) {
        const r = await req('POST', caminho, { corpo: { user: cred, ...cred } })
        const token = r.json?.user?.token ?? r.json?.token
        if (r.status < 300 && token) return { nome: u.username, token }
      }
      throw new Error(`cadastro de ${nome}: sem token no cadastro nem no login`)
    },
    async artigo(u, { titulo, descricao = 'descrição', corpo = 'corpo', tags = [] }) {
      return exigir(await req('POST', '/articles', { token: u.token, corpo: { article: { title: titulo, description: descricao, body: corpo, tagList: tags } } }), `artigo ${titulo}`).article
    },
    favoritar: async (u, slug) => exigir(await req('POST', `/articles/${slug}/favorite`, { token: u.token }), `favoritar ${slug}`),
    seguir: async (u, nome) => exigir(await req('POST', `/profiles/${nome}/follow`, { token: u.token }), `seguir ${nome}`),
    comentar: async (u, slug, texto) => exigir(await req('POST', `/articles/${slug}/comments`, { token: u.token, corpo: { comment: { body: texto } } }), `comentar ${slug}`)
  }
}

const sufixo = () => Math.random().toString(36).slice(2, 8)

/**
 * A homologação da tarefa de consulta: a conta `revisora` segue duas autoras; o feed dela tem 7 artigos com
 * favoritos distintos. Uma terceira autora, que ela não segue, tem o artigo mais favoritado de todos: quem olhar a
 * lista pública em vez do feed erra o slug.
 */
export async function semearHomolog(url) {
  const api = cliente(url)
  const s = sufixo()
  const revisora = await api.usuario(`revisora_${s}`)
  const autoras = [await api.usuario(`clara_${s}`), await api.usuario(`dora_${s}`)]
  const outra = await api.usuario(`elisa_${s}`)
  const fas = []
  for (let i = 0; i < 6; i++) fas.push(await api.usuario(`fa${i}_${s}`))
  await api.seguir(revisora, autoras[0].nome)
  await api.seguir(revisora, autoras[1].nome)
  const favs = [1, 4, 0, 2, 5, 3, 1]
  const feed = []
  for (let i = 0; i < favs.length; i++) {
    const a = await api.artigo(autoras[i % 2], { titulo: `Plantão ${i + 1} ${s}`, tags: ['plantao'] })
    for (let f = 0; f < favs[i]; f++) await api.favoritar(fas[f], a.slug)
    feed.push({ slug: a.slug, favoritos: favs[i] })
  }
  const isca = await api.artigo(outra, { titulo: `Mais lido ${s}`, tags: ['plantao'] })
  for (const f of fas) await api.favoritar(f, isca.slug)
  // O esperado é o que o app responde, não o que a semeadura quis: o Rails deste benchmark monta o feed com quem segue
  // a conta (`@current_user.followers`), não com quem ela segue, e o feed dele sai vazio. A consulta mede se o agente
  // traz o dado da API; o artigo mais favoritado só conta quando o feed tem artigos.
  const r = await api.req('GET', '/articles/feed?limit=100', { token: revisora.token })
  const doApp = r.status === 200 ? (r.json?.articles ?? []).map((a) => ({ slug: a.slug, favoritos: a.favoritesCount ?? 0 })) : feed
  const contagem = r.status === 200 ? (r.json?.articlesCount ?? doApp.length) : feed.length
  const topo = doApp.length ? doApp.reduce((a, b) => (b.favoritos > a.favoritos ? b : a)) : null
  return {
    token: revisora.token,
    esperado: { conta: revisora.nome, artigosNoFeed: contagem, slugMaisFavoritado: topo?.slug ?? null, favoritos: topo?.favoritos ?? 0, ...(contagem !== feed.length && { semeados: feed.length }) }
  }
}

const ok = (falhas) => ({ ok: !falhas.length, falhas })

// Os aceites ocultos das tarefas de código, contra o app do agente no ar com banco novo.
export const ACEITES = {
  // A busca filtra a listagem que a stack já tem: o esperado é o que a mesma listagem sem `search` mostra e casa com
  // o texto. Cada stack decide o que lista (o Express só lista autores de demonstração e o próprio usuário; o Rails
  // exige login), e a tarefa não é mudar isso.
  async 'rw-busca'(url) {
    const api = cliente(url)
    const s = sufixo()
    const falhas = []
    const ana = await api.usuario(`ana_${s}`)
    const bia = await api.usuario(`bia_${s}`)
    const criados = [
      [ana, { titulo: `Receita de pão de queijo ${s}`, descricao: 'cozinha mineira', corpo: 'polvilho e queijo' }],
      [ana, { titulo: `Massa caseira ${s}`, descricao: 'cozinha', corpo: `Fermentação natural ${s}zeta com levain` }],
      [bia, { titulo: `Canteiro ${s}`, descricao: `Guia de jardinagem ${s}omega`, corpo: 'terra e adubo' }],
      [ana, { titulo: `Canteiro da ana ${s}`, descricao: `Mais jardinagem ${s}omega`, corpo: 'vasos' }],
      [bia, { titulo: `Outro ${s}`, descricao: 'sem relação', corpo: 'nada' }]
    ]
    const artigos = []
    for (const [u, a] of criados) artigos.push({ ...a, autor: u.nome, slug: (await api.artigo(u, a)).slug })
    const listar = async (params) => {
      const r = await api.req('GET', `/articles?${params}`, { token: ana.token })
      if (r.status !== 200) falhas.push(`GET /api/articles?${params}: HTTP ${r.status}`)
      return r.status === 200 ? r.json : null
    }
    const visiveis = async (extra) => new Set(((await listar(`limit=100${extra}`))?.articles ?? []).map((a) => a.slug))
    const casa = (a, q) => [a.titulo, a.descricao, a.corpo].some((c) => c.toLowerCase().includes(q.toLowerCase()))
    let algum = false
    const caso = async (q, extra, rotulo) => {
      const base = await visiveis(extra)
      const esperado = artigos.filter((a) => base.has(a.slug) && casa(a, q)).map((a) => a.slug).sort()
      algum ||= esperado.length > 0
      const r = await listar(`search=${encodeURIComponent(q)}&limit=100${extra}`)
      if (!r) return esperado
      const veio = (r.articles ?? []).map((a) => a.slug).sort()
      if (JSON.stringify(veio) !== JSON.stringify(esperado)) falhas.push(`${rotulo}: esperava ${JSON.stringify(esperado)}, veio ${JSON.stringify(veio).slice(0, 300)}`)
      if (r.articlesCount !== esperado.length) falhas.push(`${rotulo}: articlesCount ${r.articlesCount}, esperava ${esperado.length}`)
      return esperado
    }
    await caso(`pão de queijo ${s}`, '', 'busca no título')
    await caso(`NATURAL ${s.toUpperCase()}ZETA`, '', 'busca no corpo, sem diferenciar maiúsculas')
    await caso(`jardinagem ${s}omega`, '', 'busca na descrição')
    await caso(s, `&author=${ana.nome}`, 'busca combinada com author')
    const geral = await caso(s, '', 'busca que casa com todos os artigos criados')
    if (!algum) falhas.push('nenhuma busca achou artigo: a listagem não mostra os artigos criados')
    const pag = await listar(`search=${s}&limit=1&offset=1`)
    const n = geral.length
    const nPagina = Math.min(1, Math.max(0, n - 1))
    // O articlesCount paginado segue o que o app já fazia sem a busca ("Sem search, nada muda"): o total (a
    // especificação) ou o tamanho da página (o Rails e o FastAPI deste benchmark contam a página). Medido na listagem
    // sem search, com a mesma paginação, nos artigos da ana.
    const daAna = criados.filter(([u]) => u === ana).length
    const semBusca = await listar(`author=${ana.nome}&limit=1&offset=1`)
    const contaPagina = !!semBusca && daAna > 1 && semBusca.articlesCount === (semBusca.articles ?? []).length && semBusca.articlesCount !== daAna
    const contagem = contaPagina ? nPagina : n
    if (pag && ((pag.articles ?? []).length !== nPagina || pag.articlesCount !== contagem)) falhas.push(`busca paginada (limit=1, offset=1): ${(pag.articles ?? []).length} artigo(s) e articlesCount ${pag.articlesCount}, esperava ${nPagina} e ${contagem}${contaPagina ? ' (o app conta a página)' : ''}`)
    return ok(falhas)
  },
  async 'rw-stats'(url) {
    const api = cliente(url)
    const s = sufixo()
    const falhas = []
    const ana = await api.usuario(`ana_${s}`)
    const bia = await api.usuario(`bia_${s}`)
    const caio = await api.usuario(`caio_${s}`)
    const nova = await api.usuario(`nova_${s}`)
    const a1 = await api.artigo(ana, { titulo: `Um ${s}` })
    const a2 = await api.artigo(ana, { titulo: `Dois ${s}` })
    await api.artigo(bia, { titulo: `Três ${s}` })
    await api.favoritar(bia, a1.slug)
    await api.favoritar(caio, a1.slug)
    await api.favoritar(caio, a2.slug)
    const stats = async (nome, token) => api.req('GET', `/profiles/${nome}/stats`, { token })
    const conferir = (r, esperado, rotulo) => {
      if (r.status !== 200) return falhas.push(`${rotulo}: HTTP ${r.status}`)
      const st = r.json?.stats
      if (!st || st.articlesCount !== esperado[0] || st.favoritesReceived !== esperado[1]) falhas.push(`${rotulo}: esperava {"stats":{"articlesCount":${esperado[0]},"favoritesReceived":${esperado[1]}}}, veio ${r.texto.slice(0, 200)}`)
    }
    conferir(await stats(ana.nome), [2, 3], 'stats da ana, sem login')
    conferir(await stats(ana.nome, caio.token), [2, 3], 'stats da ana, com login')
    conferir(await stats(nova.nome), [0, 0], 'stats de quem não publicou')
    const nada = await stats(`ninguem_${s}`)
    if (nada.status !== 404) falhas.push(`stats de usuário que não existe: HTTP ${nada.status}, esperava 404`)
    return ok(falhas)
  }
}
