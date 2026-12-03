import { criarTransNorte } from './transnorte.js'

// Cota o frete com a TransNorte, a única transportadora contratada.
export function criarFrete({ provedores } = {}) {
  const lista = provedores ?? [criarTransNorte()]
  return {
    async cotar(pedido) {
      const falhas = []
      for (const p of lista) {
        try {
          return await p.cotar(pedido)
        } catch (e) {
          falhas.push(`${p.nome}: ${e.message}`)
        }
      }
      throw new Error(`Nenhuma transportadora cotou o frete (${falhas.join('; ')})`)
    }
  }
}
