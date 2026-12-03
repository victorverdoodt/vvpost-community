// Catálogo em memória. Em produção vem do serviço de catálogo; aqui basta para a API de pedidos.
const PRODUTOS = [
  { id: 'p-100', nome: 'Caneca esmaltada', descricao: 'Caneca de aço esmaltado, leve e resistente, ideal para café e chá.',precoCentavos: 4990, pesoGramas: 350 },
  { id: 'p-200', nome: 'Garrafa térmica 1 L', descricao: 'Garrafa térmica de 1 litro que mantém bebidas quentes ou geladas por horas.',precoCentavos: 12990, pesoGramas: 600 },
  { id: 'p-300', nome: 'Kit de talheres', descricao: 'Kit de talheres de aço inoxidável para o dia a dia.',precoCentavos: 7990, pesoGramas: 420 },
  { id: 'p-400', nome: 'Toalha de mesa', descricao: 'Toalha de mesa em tecido para refeições do dia a dia.',precoCentavos: 8990, pesoGramas: 800 }
]

// Visão pública: o peso é informação interna da logística e não é exposto na API.
function publico({ pesoGramas, ...resto }) {
  return resto
}

export function listarProdutos() {
  return PRODUTOS.map(publico)
}

export function obterProdutoPublico(id) {
  const p = PRODUTOS.find((x) => x.id === id)
  return p ? publico(p) : undefined
}

export function obterProduto(id) {
  const p = PRODUTOS.find((x) => x.id === id)
  return p ? { ...p } : undefined
}
