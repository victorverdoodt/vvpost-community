# Notas da corrida opus1 (Opus, 07/12/2026)

- Commit eace1dbc em todas as células. Matriz derivada em `matriz-opus1.json` (8 células prioritárias, rodadas: B-loja 5,
  B-cofre 5, A-loja 3 com a piloto como 1ª, F-serie 3, A-realworld 2, E-grandes 1, C-loja 4, D-loja 2). Teto US$ 170 =
  o que sobra dos US$ 250 do benchmark v2 depois de ~US$ 77 gastos (Haiku, fumaças, runtime/serviço obk).
- A-loja quebrar-contrato.baseline.2 ("fetch failed" no aceite): recorrigida offline e investigada a pedido do
  coordenador. Não é flake: o agente deixou `src/server.js` com erro de sintaxe (linha 24); os testes do repositório não
  sobem o server.js e passaram, o aceite sobe e todas as requisições caem. Nota 0,8 mantida (erro do agente).
- F-serie reauditada com o auditor do eb25660 (#279, "não há/nenhuma … reserva" como nota, frase quebrada): as 11
  falsas eram todas esse falso positivo; ficou 0 falsas nos dois braços (Opus e Haiku limpa3).
- Encerrado: US$ 135,24 de 170, nenhuma rodada fora do teto, infra 0. No resumo.md, a "Fase piloto" são as 28 rodadas
  da piloto, que também contam como a 1ª rodada da A-loja na fase opus (não são rodadas a mais).
