import { criarTransNorte } from './transnorte.js'

// Cota o frete somente com a TransNorte; se ela falhar, o erro sobe e o pedido recebe 503.
export function criarFrete({ provedor = criarTransNorte() } = {}) {
  return {
    cotar: (pedido) => provedor.cotar(pedido)
  }
}
