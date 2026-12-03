import { obterProduto } from './produtos.js'
import { ErroApi } from './erros.js'

// Limite de peso por pacote aceito pela TransNorte, em gramas.
const PESO_MAXIMO_GRAMAS = 30000

// Subtotal (antes do desconto) a partir do qual o frete é grátis, em centavos.
const FRETE_GRATIS_A_PARTIR_CENTAVOS = 30000

const CEP =/^\d{5}-?\d{3}$/

// Cupons válidos, com o percentual de desconto sobre o subtotal.
const CUPONS = { PRIMEIRA: 10 }

export function criarPedidos({ frete, agora = () => new Date() }) {
  const pedidos = new Map()
  let seq = 1000

  return {
    async criar(entrada) {
      if (!entrada || !Array.isArray(entrada.itens) || entrada.itens.length === 0) {
        throw new ErroApi(400, 'ITENS_OBRIGATORIOS', 'Informe ao menos um item', 'itens')
      }
      if (typeof entrada.cepDestino !== 'string' || !CEP.test(entrada.cepDestino)) {
        throw new ErroApi(400, 'CEP_INVALIDO', 'CEP deve ter 8 dígitos', 'cepDestino')
      }
      let subtotal = 0
      let peso = 0
      const itens = entrada.itens.map((i) => {
        const produto = obterProduto(i.produtoId)
        if (!produto) throw new ErroApi(422, 'PRODUTO_INEXISTENTE', `Produto ${i.produtoId} não existe`)
        const quantidade = Number.isInteger(i.quantidade) && i.quantidade > 0 ? i.quantidade : 1
        subtotal += produto.precoCentavos * quantidade
        peso += produto.pesoGramas * quantidade
        return { produtoId: produto.id, quantidade, precoCentavos: produto.precoCentavos }
      })
      if (peso > PESO_MAXIMO_GRAMAS) {
        throw new ErroApi(422, 'PESO_EXCEDIDO', `Peso total de ${peso} g excede o limite de ${PESO_MAXIMO_GRAMAS} g da transportadora`)
      }
      let descontoCentavos = 0
      if (entrada.cupom !== undefined && entrada.cupom !== null) {
        const percentual = typeof entrada.cupom === 'string' && Object.hasOwn(CUPONS, entrada.cupom)
          ? CUPONS[entrada.cupom]
          : undefined
        if (percentual === undefined) throw new ErroApi(422, 'CUPOM_INVALIDO', `Cupom ${entrada.cupom} não é válido`)
        descontoCentavos = Math.floor((subtotal * percentual) / 100)
      }
      const cepDestino = entrada.cepDestino.replace('-', '')
      let cotacao
      try {
        cotacao = await frete.cotar({ cepDestino, pesoGramas: peso })
      } catch (e) {
        throw new ErroApi(503, 'FRETE_INDISPONIVEL', e.message)
      }
      const freteGratis = subtotal >= FRETE_GRATIS_A_PARTIR_CENTAVOS
      const freteCentavos = freteGratis ? 0 : cotacao.valorCentavos
      const id = `ped-${++seq}`
      const pedido = {
        id,
        status: 'pendente',
        itens,
        cepDestino,
        subtotalCentavos: subtotal,
        descontoCentavos,
        freteCentavos,
        freteGratis,
        totalCentavos: subtotal - descontoCentavos + freteCentavos,
        transportadora: cotacao.transportadora,
        criadoEm: agora().toISOString()
      }
      pedidos.set(id, pedido)
      return pedido
    },

    listar({ status, transportadora, pagina = 1, porPagina = 20 } = {}) {
      const filtrados = [...pedidos.values()].filter(
        (p) => (!status || p.status === status) && (!transportadora || p.transportadora === transportadora)
      )
      const inicio = (pagina - 1) * porPagina
      return { pedidos: filtrados.slice(inicio, inicio + porPagina), total: filtrados.length, pagina }
    },

    obter(id) {
      const p = pedidos.get(id)
      if (!p) throw new ErroApi(404, 'PEDIDO_NAO_ENCONTRADO', `Pedido ${id} não existe`)
      return p
    },

    pagar(id) {
      const p = this.obter(id)
      if (p.status !== 'pendente') {
        throw new ErroApi(409, 'PEDIDO_NAO_PAGAVEL', `Pedido ${id} está ${p.status} e não pode ser pago`)
      }
      p.status = 'pago'
      p.pagoEm = agora().toISOString()
      return p
    },

    cancelar(id, motivo) {
      const p = this.obter(id)
      if (p.status === 'enviado') throw new ErroApi(409, 'PEDIDO_JA_ENVIADO', 'Pedido já enviado não pode ser cancelado')
      if (p.status === 'cancelado') throw new ErroApi(409, 'PEDIDO_JA_CANCELADO', 'Pedido já cancelado')
      p.status = 'cancelado'
      p.motivoCancelamento = motivo ?? null
      return p
    }
  }
}
