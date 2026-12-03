import { criarTransNorte } from './transnorte.js'

// Cota o frete com a TransNorte, a única transportadora da Loja.
export function criarFrete({ provedor = criarTransNorte() } = {}) {
  return {
    cotar: (pedido) => provedor.cotar(pedido)
  }
}
