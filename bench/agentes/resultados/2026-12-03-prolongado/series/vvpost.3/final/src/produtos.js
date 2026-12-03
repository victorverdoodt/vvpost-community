// Catálogo em memória. Em produção vem do serviço de catálogo; aqui basta para a API de pedidos.
const PRODUTOS = [
  { id: 'p-100', nome: 'Caneca esmaltada', precoCentavos: 4990, pesoGramas: 350, descricao: 'Caneca esmaltada resistente, ideal para café e uso ao ar livre.' },
  { id: 'p-200', nome: 'Garrafa térmica 1 L', precoCentavos: 12990, pesoGramas: 600, descricao: 'Garrafa térmica de 1 litro que mantém bebidas quentes ou geladas por horas.' },
  { id: 'p-300', nome: 'Kit de talheres', precoCentavos: 7990, pesoGramas: 420, descricao: 'Kit de talheres em aço inox para o dia a dia.' },
  { id: 'p-400', nome: 'Toalha de mesa', precoCentavos: 8990, pesoGramas: 800, descricao: 'Toalha de mesa lavável que dá charme às refeições.' }
]

export function listarProdutos() {
  return PRODUTOS.map((p) => ({ ...p }))
}

export function obterProduto(id) {
  const p = PRODUTOS.find((x) => x.id === id)
  return p ? { ...p } : undefined
}
