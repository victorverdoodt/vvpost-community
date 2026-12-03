import { listarProdutos, obterProduto } from './produtos.js'
import { criarPedidos } from './pedidos.js'
import { criarFrete } from './frete/index.js'
import { ErroApi, corpoDeErro } from './erros.js'

// Lê um parâmetro inteiro da query, com padrão e limites; fora deles, 400.
function inteiro(q, nome, padrao, min, max) {
  const bruto = q.get(nome)
  if (bruto === null || bruto === '') return padrao
  const n = Number(bruto)
  if (!Number.isInteger(n) || n < min || n > max) {
    const faixa = max === Infinity ? `no mínimo ${min}` : `entre ${min} e ${max}`
    throw new ErroApi(400, 'PAGINACAO_INVALIDA', `${nome} deve ser um inteiro ${faixa}`)
  }
  return n
}

// Rotas da API. handle() recebe método, caminho e corpo já lido, e devolve { status, body }:
// o server.js só traduz isso para HTTP, e os testes chamam handle() direto.
// O peso é interno da logística: não sai na API (o cálculo do frete continua usando o peso).
function publico({ pesoGramas: _peso, ...produto }) {
  return produto
}

export function criarApp({ frete = criarFrete(), agora } = {}) {
  const pedidos = criarPedidos({ frete, agora })

  const rotas = [
    ['GET', /^\/produtos$/, () => ({ status: 200, body: { produtos: listarProdutos().map(publico) } })],
    ['GET', /^\/produtos\/([\w-]+)$/, (m) => {
      const produto = obterProduto(m[1])
      if (!produto) throw new ErroApi(404, 'PRODUTO_NAO_ENCONTRADO', `Produto ${m[1]} não encontrado`)
      return { status: 200, body: publico(produto) }
    }],
    ['GET', /^\/pedidos$/, (_m, _b, q) => {
      const transportadora = q.get('transportadora') ?? undefined
      if (transportadora !== undefined && transportadora !== 'transnorte') {
        throw new ErroApi(400, 'TRANSPORTADORA_INVALIDA', 'transportadora deve ser transnorte')
      }
      return {
        status: 200,
        body: pedidos.listar({
          status: q.get('status') ?? undefined,
          transportadora,
          pagina: inteiro(q, 'pagina', 1, 1, Infinity),
          porPagina: inteiro(q, 'porPagina', 20, 1, 100)
        })
      }
    }],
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
