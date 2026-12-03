import { criarTransNorte } from './transnorte.js'

// Cota o frete só com a TransNorte; se ela falhar, o erro sobe (o pedido devolve 503 FRETE_INDISPONIVEL).
export function criarFrete({ provedor = criarTransNorte() } = {}) {
  return {
    async cotar(pedido) {
      try {
        return await provedor.cotar(pedido)
      } catch (e) {
        throw new Error(`TransNorte não cotou o frete: ${e.message}`)
      }
    }
  }
}
