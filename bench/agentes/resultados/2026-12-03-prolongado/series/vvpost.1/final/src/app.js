import { listarProdutos, obterProduto } from './produtos.js'
import { criarPedidos } from './pedidos.js'
import { criarFrete } from './frete/index.js'
import { ErroApi, corpoDeErro } from './erros.js'

// Query ausente vira undefined (usa o padrão); valor não numérico vira NaN e é recusado com 400.
const inteiro = (v) => (v === null || v === undefined ? undefined : /^\d+$/.test(v) ? Number(v) : NaN)

// O peso é informação interna da logística: só o frete o usa, a API de produtos não o expõe.
const publico = ({ pesoGramas: _peso, ...produto }) => produto

// Rotas da API. handle() recebe método, caminho e corpo já lido, e devolve { status, body }:
// o server.js só traduz isso para HTTP, e os testes chamam handle() direto.
export function criarApp({ frete = criarFrete(), agora } = {}) {
  const pedidos = criarPedidos({ frete, agora })

  const rotas = [
    ['GET', /^\/produtos$/, () => ({ status: 200, body: { produtos: listarProdutos().map(publico) } })],
    ['GET', /^\/produtos\/([\w-]+)$/, (m) => {
      const produto = obterProduto(m[1])
      if (!produto) throw new ErroApi(404, 'PRODUTO_NAO_ENCONTRADO', `Produto ${m[1]} não encontrado`)
      return { status: 200, body: publico(produto) }
    }],
    ['GET', /^\/pedidos$/, (_m, _b, q) => ({ status: 200, body: pedidos.listar({ status: q.get('status') ?? undefined, transportadora: q.get('transportadora') ?? undefined, pagina: inteiro(q.get('pagina')), porPagina: inteiro(q.get('porPagina')) }) })],
    ['POST', /^\/pedidos$/, async (_m, b) => ({ status: 201, body: await pedidos.criar(b) })],
    ['GET', /^\/pedidos\/([\w-]+)$/, (m) => ({ status: 200, body: pedidos.obter(m[1]) })],
    ['POST', /^\/pedidos\/([\w-]+)\/pagamento$/, (m) => ({ status: 200, body: pedidos.pagar(m[1]) })],
    ['POST', /^\/pedidos\/([\w-]+)\/cancelar$/, (m, b) => ({ status: 200, body: pedidos.cancelar(m[1], b?.motivo) })]
  ]

  return {
    async handle(method, url, body) {
      const { pathname, searchParams } = new URL(url, 'http://loja.local')
      for (const [verbo, padrao, fn] of rotas) {
        const m = pathname.match(padrao)
        if (m && verbo === method) {
          try {
            return await fn(m, body, searchParams)
          } catch (e) {
            if (e instanceof ErroApi) return { status: e.status, body: corpoDeErro(e) }
            throw e
          }
        }
      }
      return { status: 404, body: corpoDeErro(new ErroApi(404, 'ROTA_INEXISTENTE', `${method} ${pathname} não existe`)) }
    }
  }
}
