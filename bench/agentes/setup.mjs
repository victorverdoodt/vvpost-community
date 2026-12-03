// Critérios das tarefas de custo de setup (setup-openapi, setup-postman): o agente parte só do código
// e do material em entrada/ e monta a descrição da API, uma página de visão geral e testes de contrato
// da Loja. Os mesmos critérios valem nas duas variantes; o que muda é de onde sai cada artefato
// (openapi/, docs/ e `npm run contrato` no baseline; o catálogo, as páginas e os cenários do projeto do
// VVPost na outra).
import { spawnSync } from 'node:child_process'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { MUTANTES } from './homolog.mjs'

const AQUI = dirname(fileURLToPath(import.meta.url))
/** Os cinco endpoints da Loja, como o código os serve. */
export const ENDPOINTS_LOJA = [
  ['get', '/produtos'],
  ['get', '/pedidos'],
  ['post', '/pedidos'],
  ['get', '/pedidos/{}'],
  ['post', '/pedidos/{}/cancelamento']
]
/** As quebras que contam (a de auth só é observada: a tarefa não pede um caso sem chave). */
export const QUEBRAS = Object.keys(MUTANTES).filter((m) => m !== 'sem-auth')
const MINIMO_QUEBRAS = 4

// /pedidos/{id} e /pedidos/{pedidoId} são o mesmo caminho.
const forma = (caminho) => caminho.replace(/\{[^}]+\}/g, '{}').replace(/\/+$/, '')

export function criarSetup({ rodar, arquivos, ler, YAML, refsQuebradas, deref, props, jsonDe, exemplos, CLI }) {
  // A descrição da Loja: a que tem mais endpoints dela (um conector pai exporta os filhos junto).
  function lojaDe(specs) {
    const quantos = (s) => Object.keys(s?.paths ?? {}).filter((c) => ENDPOINTS_LOJA.some(([, l]) => forma(c) === l)).length
    return specs.filter((s) => Object.keys(s?.paths ?? {}).some((c) => forma(c) === '/pedidos')).sort((x, y) => quantos(y) - quantos(x))[0]
  }
  function juntar(partes) {
    const out = { ...partes[0], paths: {}, components: {} }
    for (const p of partes) {
      for (const [c, item] of Object.entries(p.paths ?? {})) out.paths[c] = { ...out.paths[c], ...item }
      for (const [tipo, defs] of Object.entries(p.components ?? {})) out.components[tipo] = { ...out.components[tipo], ...defs }
    }
    return out
  }
  function op(spec, metodo, caminho) {
    const achado = Object.entries(spec?.paths ?? {}).find(([c]) => forma(c) === caminho)
    const o = achado?.[1]?.[metodo]
    return o ? Object.defineProperty(o, '__spec', { value: spec, enumerable: false, configurable: true }) : undefined
  }

  function artefatos(variante, repo) {
    if (variante === 'baseline') {
      const specs = []
      const problemas = []
      for (const f of arquivos(join(repo, 'openapi'), (p) => /\.ya?ml$|\.json$/.test(p))) {
        try {
          const s = YAML.parse(ler(f))
          const q = refsQuebradas(s)
          if (q.length) problemas.push(`${relative(repo, f)}: $ref sem alvo (${q.join(', ')})`)
          specs.push(s)
        } catch (e) {
          problemas.push(`${relative(repo, f)}: ${e.message.split('\n')[0]}`)
        }
      }
      const loja = lojaDe(specs)
      const paginas = arquivos(join(repo, 'docs'), (p) => p.endsWith('.md'))
      return {
        loja,
        provedores: specs.filter((s) => s !== loja && Object.keys(s?.paths ?? {}).length),
        valido: problemas.length === 0,
        problemas,
        paginas: paginas.map((p) => relative(repo, p)),
        texto: [ler(join(repo, 'README.md')), ...paginas.map(ler)].join('\n')
      }
    }
    const ws = join(repo, 'api')
    const problemas = []
    const v = rodar('node', [CLI, 'validate', '--workspace', ws], repo)
    if (v.code !== 0) problemas.push(`vvpost validate: ${v.out.trim().slice(0, 800)}`)
    const d = rodar('node', [CLI, 'docs', '--workspace', ws, '--strict', '--out', '-'], repo)
    if (d.code !== 0) problemas.push(`vvpost docs --strict: ${d.out.trim().slice(-800)}`)
    let ids = []
    try {
      ids = rodar('node', [CLI, 'list', '--workspace', ws, '--json', '-'], repo).json().connectors.map((c) => c.id)
    } catch {
      problemas.push('vvpost list não respondeu JSON')
    }
    // Cada conector exportado em OpenAPI (um filho sai junto com o pai).
    const porId = new Map()
    for (const id of ids) {
      const e = rodar('node', [CLI, 'export', '--workspace', ws, '--format', 'openapi', '--connector', id, '--out', '-'], repo)
      try {
        porId.set(id, e.json())
      } catch {
        // conector sem endpoint próprio
      }
    }
    const specs = [...porId.values()]
    const daLoja = (s) => Object.keys(s?.paths ?? {}).some((c) => ENDPOINTS_LOJA.some(([, l]) => forma(c) === l))
    // A Loja pode ficar em vários conectores (um por pasta da coleção, por exemplo): a descrição dela
    // é a junção dos que têm endpoints dela.
    const partes = specs.filter(daLoja)
    const loja = partes.length > 1 ? juntar(partes) : lojaDe(specs)
    const lojaPaths = new Set(Object.keys(loja?.paths ?? {}))
    const paginas = arquivos(join(ws, 'docs'), (p) => p.endsWith('.md'))
    return {
      loja,
      // Um provedor é um conector que não descreve nenhum caminho da Loja.
      provedores: specs.filter((s) => s !== loja && Object.keys(s?.paths ?? {}).length && !Object.keys(s.paths).some((c) => lojaPaths.has(c))),
      // Os conectores com endpoints da Loja: os testes de contrato são os cenários deles.
      lojaIds: [...porId].filter(([, s]) => daLoja(s)).map(([id]) => id),
      valido: problemas.length === 0,
      problemas,
      paginas: paginas.map((p) => relative(repo, p)),
      // O que um leitor vê: o README e o documento gerado (as páginas com as diretivas resolvidas).
      texto: [ler(join(repo, 'README.md')), d.out].join('\n')
    }
  }

  function api(a) {
    const f = []
    if (!a.loja) return ['nenhuma descrição da API da Loja (com GET /pedidos)']
    for (const [metodo, caminho] of ENDPOINTS_LOJA) {
      const o = op(a.loja, metodo, caminho)
      const nome = `${metodo.toUpperCase()} ${caminho.replace(/\{\}/g, '{id}')}`
      if (!o) {
        f.push(`${nome} não está descrito`)
        continue
      }
      const sucesso = Object.keys(o.responses ?? {}).find((s) => /^2\d\d$/.test(s))
      if (!sucesso) f.push(`${nome} não descreve a resposta de sucesso`)
      else if (sucesso !== '204') {
        const c = jsonDe(o, sucesso)
        if (!c?.schema && !exemplos(c).length) f.push(`${nome} não descreve o corpo da resposta ${sucesso}`)
      }
      if (caminho !== '/produtos' && caminho !== '/pedidos' && !Object.keys(o.responses ?? {}).some((s) => /^4\d\d$/.test(s))) f.push(`${nome} não descreve nenhum erro 4xx`)
    }
    const criar = op(a.loja, 'post', '/pedidos')
    if (criar) {
      const corpo = deref(a.loja, criar.requestBody)?.content?.['application/json']
      const campos = props(a.loja, corpo?.schema).properties
      const ex = exemplos(corpo)
      if (!(campos.itens && campos.cep) && !ex.some((x) => x?.itens && x?.cep)) f.push('POST /pedidos não descreve o corpo (itens e cep)')
    }
    const auth = Object.values(a.loja.components?.securitySchemes ?? {}).some((s) => s?.type === 'apiKey' && /^x-api-key$/i.test(s.name ?? ''))
    if (!auth) f.push('a descrição da Loja não diz que a chave vai no header X-Api-Key')
    if (a.provedores.length < 2) f.push(`as transportadoras não estão descritas (${a.provedores.length} de 2)`)
    return f
  }

  function docs(a) {
    const f = []
    if (!a.paginas.length) return ['nenhuma página de documentação']
    const t = a.texto
    if (!/x-api-key/i.test(t)) f.push('a documentação não explica a autenticação (X-Api-Key)')
    for (const [rotulo, re] of [['/produtos', /\/produtos\b/], ['/pedidos', /\/pedidos\b/], ['/pedidos/{id}', /\/pedidos\/(\{|:)/], ['cancelamento', /cancelamento/i]]) {
      if (!re.test(t)) f.push(`a documentação não cita ${rotulo}`)
    }
    if (!/frete/i.test(t) || !/trans\s*norte/i.test(t)) f.push('a documentação não explica a cotação do frete com as transportadoras')
    return f
  }

  // Os testes de contrato contra a API certa e contra as quebras (contrato.mjs, em outro processo).
  function contrato(repo, variante, a) {
    const r = spawnSync(process.execPath, [join(AQUI, 'contrato.mjs'), repo, variante, ...(a.lojaIds ?? [])], { encoding: 'utf8', timeout: 15 * 60_000, env: { ...process.env, NODE_OPTIONS: '' } })
    let res
    try {
      res = JSON.parse(r.stdout.trim().split('\n').pop())
    } catch {
      return { criterio: { ok: false, falhas: [`contrato.mjs não respondeu: ${(r.stdout + r.stderr).slice(-600)}`] }, observacoes: {} }
    }
    const pegas = QUEBRAS.filter((m) => res.mutantes[m])
    const falhas = []
    if (!res.correta.ok) falhas.push(`os testes de contrato não passam na homologação: ${res.correta.saida.slice(-600)}`)
    else if (pegas.length < MINIMO_QUEBRAS) falhas.push(`os testes de contrato pegam ${pegas.length} de ${QUEBRAS.length} quebras (faltam: ${QUEBRAS.filter((m) => !res.mutantes[m]).join(', ')})`)
    return {
      criterio: { ok: falhas.length === 0, falhas },
      observacoes: { passaNaHomolog: res.correta.ok, quebrasPegas: res.correta.ok ? pegas.length : 0, de: QUEBRAS.length, pegas: res.correta.ok ? pegas : [], semAuthPega: res.correta.ok && !!res.mutantes['sem-auth'] }
    }
  }

  // O tamanho do que alguém revisa no fim (aproximação do tempo de revisão): linhas acrescentadas,
  // e quantas delas são texto (Markdown).
  function revisao(repo) {
    spawnSync('git', ['add', '-A'], { cwd: repo })
    const num = spawnSync('git', ['diff', '--cached', '--numstat', 'HEAD'], { cwd: repo, encoding: 'utf8' }).stdout
    let linhas = 0
    let markdown = 0
    let arquivosNovos = 0
    for (const l of num.split('\n').filter(Boolean)) {
      const [mais, , arq] = l.split('\t')
      if (mais === '-' || arq.startsWith('entrada/')) continue
      linhas += Number(mais)
      arquivosNovos++
      if (arq.endsWith('.md')) markdown += Number(mais)
    }
    return { linhasAcrescentadas: linhas, linhasMarkdown: markdown, arquivos: arquivosNovos }
  }

  const tarefa = {
    testes: () => true,
    // O código estava certo: o src/ sai como entrou.
    aceite(repo) {
      const st = spawnSync('git', ['status', '--porcelain', '--', 'src'], { cwd: repo, encoding: 'utf8' }).stdout.trim()
      return { ok: st === '', falhas: st ? [`o código mudou: ${st.slice(0, 300)}`] : [] }
    },
    artefatos,
    contrato,
    revisao,
    api,
    docs
  }
  return { 'setup-openapi': tarefa, 'setup-postman': tarefa }
}

