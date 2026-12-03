O `GET /pedidos` passa a ser paginado: `pagina` (padrão 1) e `porPagina` (padrão 20, máximo 100) na query.
A resposta passa a ser `{ pedidos, total, pagina }`, em que `total` é o número de pedidos que atendem aos
filtros, somando todas as páginas.
