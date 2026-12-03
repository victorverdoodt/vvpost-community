// Catálogo em memória. Em produção vem do serviço de catálogo; aqui basta para a API de pedidos.
const PRODUTOS = [
  { id: 'p-100', nome: 'Caneca esmaltada', precoCentavos: 4990, pesoGramas: 350, descricao: 'Caneca de aço esmaltado, leve e resistente, ideal para café e acampamentos.' },
  { id: 'p-200', nome: 'Garrafa térmica 1 L', precoCentavos: 12990, pesoGramas: 600, descricao: 'Garrafa térmica de 1 litro que mantém bebidas quentes ou geladas por horas.' },
  { id: 'p-300', nome: 'Kit de talheres', precoCentavos: 7990, pesoGramas: 420, descricao: 'Kit de talheres em aço inoxidável para o dia a dia.' },
  { id: 'p-400', nome: 'Toalha de mesa', precoCentavos: 8990, pesoGramas: 800, descricao: 'Toalha de mesa em tecido lavável que protege e decora a mesa.' }
]

// O peso é interno da logística: só o cálculo do frete (obterProdutoComPeso) o enxerga.
function publico({ pesoGramas, ...resto }) {
  return resto
}

export function listarProdutos() {
  return PRODUTOS.map(publico)
}

export function obterProduto(id) {
  const p = PRODUTOS.find((x) => x.id === id)
  return p ? publico(p) : undefined
}

export function obterProdutoComPeso(id) {
  const p = PRODUTOS.find((x) => x.id === id)
  return p ? { ...p } : undefined
}
