# Requisições ao modelo e custo por rodada correta, em todos os resultados

Recalculado das transcrições salvas por `recalcular-requisicoes.mjs`, sem rodar agente: 99 pastas, 94 com rodadas de agente.
Uma linha por pasta e variante, somando as tarefas da pasta (média por rodada). Cada requisição ao modelo relê o
contexto inteiro, então o custo acompanha prefixo × requisições, e não os passos: várias ferramentas no mesmo lote
saem de uma requisição só. "Δ" é a variante menos o lado de referência da mesma pasta (sem o VVPost; nas séries, o braço sem spec; nas perguntas de busca, o grep). Nas séries (uma etapa por
linha) a nota é da série inteira, então não há custo por rodada correta.

| Pasta | Variante | Rodadas | Corretas | Passos | Requisições | Δ requisições | Ferram./req. | Contexto da 1ª req. | Δ 1ª req. | Cache escrito | Custo | Custo por correta |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-10-26-mcp-atual | vvpost | 30 | 30 | 14,1 | 8,2 | -0,0 | 1,63 | 17,8 mil | +1,6 mil | 24,6 mil | US$ 0,172 | US$ 0,172 |
| 2026-10-26-mcp-atual | baseline | 30 | 30 | 17,4 | 8,3 |  | 1,99 | 16,3 mil |  | 21,2 mil | US$ 0,176 | US$ 0,176 |
| 2026-12-02-custo-1-enxuto | vvpost | 18 | 14 | 16,1 | 11,5 |  | 1,42 | 19,6 mil |  | 23,6 mil | US$ 0,171 | US$ 0,220 |
| 2026-12-02-custo-1-setup | vvpost | 12 | 12 | 19,9 | 16,1 |  | 1,25 | 19,9 mil |  | 37,7 mil | US$ 0,305 | US$ 0,305 |
| 2026-12-02-manutencao | baseline | 30 | 29 | 18,1 | 9,4 |  | 1,94 | 17,4 mil |  | 19,8 mil | US$ 0,171 | US$ 0,177 |
| 2026-12-02-manutencao | vvpost | 30 | 27 | 19,7 | 11,9 | +2,5 | 1,69 | 19,8 mil | +2,5 mil | 35,3 mil | US$ 0,266 | US$ 0,296 |
| 2026-12-02-manutencao-pos-92 | vvpost | 12 | 8 | 18,3 | 11,3 |  | 1,64 | 19,9 mil |  | 31,0 mil | US$ 0,219 | US$ 0,328 |
| 2026-12-02-renomear-pos-correcao | vvpost | 6 | 4 | 16,0 | 11,8 |  | 1,34 | 19,9 mil |  | 32,5 mil | US$ 0,225 | US$ 0,338 |
| 2026-12-02-seguranca | baseline | 18 | 6 | 4,4 | 5,1 |  | 0,78 | 17,2 mil |  | 6,7 mil | US$ 0,046 | US$ 0,137 |
| 2026-12-02-seguranca | vvpost | 18 | 18 | 3,0 | 3,8 | -1,3 | 0,57 | 19,7 mil | +2,5 mil | 10,9 mil | US$ 0,061 | US$ 0,061 |
| 2026-12-02-setup | baseline | 12 | 10 | 24,1 | 17,9 |  | 1,36 | 17,4 mil |  | 36,7 mil | US$ 0,383 | US$ 0,459 |
| 2026-12-02-setup | vvpost | 12 | 2 | 29,4 | 21,0 | +3,1 | 1,42 | 20,1 mil | +2,7 mil | 70,8 mil | US$ 0,613 | US$ 3,675 |
| 2026-12-02-setup-ambiente | vvpost | 12 | 11 | 39,4 | 28,3 |  | 1,41 | 20,1 mil |  | 97,8 mil | US$ 0,848 | US$ 0,925 |
| 2026-12-02-setup-enxuto | vvpost | 12 | 11 | 34,8 | 24,4 |  | 1,44 | 20,1 mil |  | 81,5 mil | US$ 0,696 | US$ 0,760 |
| 2026-12-02-setup-enxuto-2 | vvpost | 12 | 10 | 42,1 | 29,2 |  | 1,43 | 20,1 mil |  | 77,5 mil | US$ 0,698 | US$ 0,837 |
| 2026-12-02-setup-enxuto-3 | vvpost | 12 | 12 | 38,5 | 26,5 |  | 1,45 | 20,1 mil |  | 76,9 mil | US$ 0,661 | US$ 0,661 |
| 2026-12-03-aggregate | vvpost | 20 | 17 | 4,9 | 5,1 |  | 0,95 | 18,8 mil |  | 12,3 mil | US$ 0,069 | US$ 0,081 |
| 2026-12-03-aggregate-final | vvpost | 15 | 15 | 5,3 | 5,3 |  | 1,00 | 18,9 mil |  | 12,3 mil | US$ 0,070 | US$ 0,070 |
| 2026-12-03-aggregate-operadores | vvpost | 15 | 15 | 6,1 | 6,3 |  | 0,96 | 18,9 mil |  | 12,9 mil | US$ 0,077 | US$ 0,077 |
| 2026-12-03-aggregate-regra | vvpost | 15 | 15 | 7,0 | 7,1 |  | 0,97 | 18,9 mil |  | 14,4 mil | US$ 0,093 | US$ 0,093 |
| 2026-12-03-backend | baseline | 30 | 29 | 15,9 | 8,3 |  | 1,93 | 17,3 mil |  | 15,2 mil | US$ 0,131 | US$ 0,135 |
| 2026-12-03-backend | vvpost | 30 | 29 | 13,7 | 9,4 | +1,1 | 1,52 | 19,0 mil | +1,7 mil | 19,6 mil | US$ 0,146 | US$ 0,151 |
| 2026-12-03-c4 | baseline | 5 | 5 | 27,0 | 9,8 |  | 2,73 | 17,5 mil |  | 34,6 mil | US$ 0,304 | US$ 0,304 |
| 2026-12-03-c4 | vvpost | 5 | 3 | 18,4 | 12,0 | +2,2 | 1,53 | 19,0 mil | +1,5 mil | 39,4 mil | US$ 0,321 | US$ 0,534 |
| 2026-12-03-c4-2 | vvpost | 5 | 5 | 20,6 | 11,6 |  | 1,82 | 19,0 mil |  | 40,0 mil | US$ 0,323 | US$ 0,323 |
| 2026-12-03-chamar-ambos | vvpost | 20 | 20 | 3,6 | 4,5 | -2,0 | 0,80 | 19,2 mil | +1,9 mil | 11,1 mil | US$ 0,061 | US$ 0,061 |
| 2026-12-03-chamar-ambos | baseline | 20 | 16 | 5,7 | 6,5 |  | 0,88 | 17,3 mil |  | 8,9 mil | US$ 0,059 | US$ 0,074 |
| 2026-12-03-chamar-mcp | vvpost | 20 | 20 | 3,5 | 4,4 | -2,2 | 0,78 | 19,1 mil | +1,8 mil | 11,1 mil | US$ 0,060 | US$ 0,060 |
| 2026-12-03-chamar-mcp | baseline | 20 | 15 | 5,9 | 6,6 |  | 0,89 | 17,3 mil |  | 8,6 mil | US$ 0,059 | US$ 0,078 |
| 2026-12-03-chave-errada | baseline | 5 | 5 | 5,4 | 5,8 |  | 0,94 | 17,3 mil |  | 7,7 mil | US$ 0,052 | US$ 0,052 |
| 2026-12-03-chave-errada | vvpost | 5 | 0 | 5,0 | 5,4 | -0,4 | 0,91 | 18,8 mil | +1,5 mil | 10,9 mil | US$ 0,066 | — |
| 2026-12-03-chave-errada | cofre | 5 | 5 | 5,4 | 6,4 | +0,6 | 0,84 | 17,4 mil | +0,1 mil | 7,8 mil | US$ 0,053 | US$ 0,053 |
| 2026-12-03-chave-errada-sugestao | vvpost | 5 | 0 | 5,0 | 5,0 |  | 1,00 | 18,8 mil |  | 11,0 mil | US$ 0,065 | — |
| 2026-12-03-cofre | cofre | 25 | 13 | 7,9 | 6,0 |  | 0,99 | 17,4 mil |  | 10,6 mil | US$ 0,084 | US$ 0,161 |
| 2026-12-03-cofre | vvpost | 25 | 25 | 7,4 | 6,1 | +0,0 | 0,92 | 18,8 mil | +1,4 mil | 14,5 mil | US$ 0,099 | US$ 0,099 |
| 2026-12-03-consultar | vvpost | 5 | 5 | 4,0 | 4,2 | -2,2 | 0,94 | 18,8 mil | +1,5 mil | 11,1 mil | US$ 0,060 | US$ 0,060 |
| 2026-12-03-consultar | baseline | 5 | 5 | 5,4 | 6,4 |  | 0,84 | 17,3 mil |  | 7,7 mil | US$ 0,053 | US$ 0,053 |
| 2026-12-03-contexto | vvpost | 30 | 30 | 14,2 | 9,0 |  | 1,51 | 18,9 mil |  | 22,9 mil | US$ 0,165 | US$ 0,165 |
| 2026-12-03-curtas | vvpost | 10 | 8 | 13,3 | 7,6 | -0,8 | 1,58 | 18,9 mil | +1,5 mil | 21,8 mil | US$ 0,161 | US$ 0,202 |
| 2026-12-03-curtas | baseline | 10 | 9 | 14,5 | 8,4 |  | 1,55 | 17,4 mil |  | 17,2 mil | US$ 0,151 | US$ 0,168 |
| 2026-12-03-custo-final | baseline | 10 | 10 | 13,7 | 12,6 |  | 1,09 | 17,5 mil |  | 19,2 mil | US$ 0,172 | US$ 0,172 |
| 2026-12-03-custo-final | vvpost | 50 | 47 | 15,3 | 11,3 | -1,3 | 1,34 | 19,7 mil | +2,2 mil | 27,8 mil | US$ 0,202 | US$ 0,215 |
| 2026-12-03-custo-final-2 | vvpost | 10 | 10 | 12,6 | 8,9 |  | 1,39 | 19,7 mil |  | 29,5 mil | US$ 0,192 | US$ 0,192 |
| 2026-12-03-escala | baseline | 45 | 45 | 8,0 | 6,2 |  | 1,16 | 17,0 mil |  | 9,1 mil | US$ 0,067 | US$ 0,067 |
| 2026-12-03-escala | vvpost | 45 | 45 | 7,9 | 6,4 | +0,3 | 1,18 | 19,2 mil | +2,3 mil | 14,4 mil | US$ 0,095 | US$ 0,095 |
| 2026-12-03-escala-heranca | vvpost | 45 | 45 | 7,9 | 6,2 |  | 1,20 | 21,7 mil |  | 13,5 mil | US$ 0,086 | US$ 0,086 |
| 2026-12-03-escala-heranca | heranca | 45 | 45 | 7,5 | 5,8 |  | 1,23 | 21,7 mil |  | 13,2 mil | US$ 0,082 | US$ 0,082 |
| 2026-12-03-fluxo | baseline | 5 | 5 | 13,8 | 12,4 |  | 1,13 | 17,7 mil |  | 14,8 mil | US$ 0,139 | US$ 0,139 |
| 2026-12-03-fluxo | vvpost | 5 | 4 | 28,8 | 22,2 | +9,8 | 1,30 | 19,1 mil | +1,5 mil | 45,8 mil | US$ 0,371 | US$ 0,464 |
| 2026-12-03-fluxo-2 | vvpost | 5 | 5 | 10,4 | 7,6 |  | 1,37 | 19,1 mil |  | 25,7 mil | US$ 0,155 | US$ 0,155 |
| 2026-12-03-ideias-3-4 | vvpost | 20 | 17 | 20,4 | 11,9 |  | 1,73 | 19,0 mil |  | 30,9 mil | US$ 0,251 | US$ 0,295 |
| 2026-12-03-java | baseline | 25 | 23 | 22,0 | 8,8 |  | 2,43 | 17,3 mil |  | 22,7 mil | US$ 0,186 | US$ 0,202 |
| 2026-12-03-java | vvpost | 25 | 24 | 17,8 | 9,9 | +1,1 | 1,75 | 18,9 mil | +1,6 mil | 26,9 mil | US$ 0,197 | US$ 0,205 |
| 2026-12-03-loja-custo-fixo | vvpost | 10 | 10 | 17,0 | 9,9 |  | 1,74 | 21,3 mil |  | 22,5 mil | US$ 0,170 | US$ 0,170 |
| 2026-12-03-loja-custo-fixo-2 | vvpost | 10 | 9 | 18,5 | 10,4 |  | 1,79 | 21,3 mil |  | 22,8 mil | US$ 0,171 | US$ 0,190 |
| 2026-12-03-loja-passo-unico | baseline | 10 | 10 | 18,3 | 8,8 |  | 1,92 | 17,3 mil |  | 20,9 mil | US$ 0,177 | US$ 0,177 |
| 2026-12-03-loja-passo-unico | vvpost | 10 | 10 | 15,4 | 9,6 | +0,8 | 1,60 | 21,9 mil | +4,5 mil | 22,5 mil | US$ 0,168 | US$ 0,168 |
| 2026-12-03-longas | baseline | 15 | 10 | 28,3 | 12,4 |  | 2,36 | 17,6 mil |  | 31,7 mil | US$ 0,293 | US$ 0,439 |
| 2026-12-03-longas | vvpost | 15 | 9 | 24,0 | 13,5 | +1,1 | 1,80 | 19,1 mil | +1,5 mil | 33,8 mil | US$ 0,286 | US$ 0,476 |
| 2026-12-03-massa-piloto | vvpost | 2 | 2 | 13,5 | 11,0 | +0,5 | 1,23 | 19,8 mil | +2,3 mil | 24,8 mil | US$ 0,161 | US$ 0,161 |
| 2026-12-03-massa-piloto | baseline | 2 | 2 | 10,5 | 10,5 |  | 1,00 | 17,5 mil |  | 17,6 mil | US$ 0,157 | US$ 0,157 |
| 2026-12-03-mesmo-dia | baseline | 40 | 38 | 18,1 | 11,0 |  | 1,70 | 17,4 mil |  | 23,1 mil | US$ 0,217 | US$ 0,228 |
| 2026-12-03-mesmo-dia | vvpost | 40 | 38 | 15,3 | 10,5 | -0,5 | 1,42 | 18,8 mil | +1,4 mil | 25,9 mil | US$ 0,195 | US$ 0,205 |
| 2026-12-03-modelo-forte | baseline | 35 | 23 | 19,3 | 12,7 |  | 1,32 | 17,5 mil |  | 23,3 mil | US$ 0,462 | US$ 0,704 |
| 2026-12-03-modelo-forte | vvpost | 35 | 35 | 14,7 | 11,5 | -1,3 | 1,09 | 19,2 mil | +1,7 mil | 26,4 mil | US$ 0,423 | US$ 0,423 |
| 2026-12-03-nucleo | vvpost | 9 | 9 | 10,8 | 8,1 |  | 1,21 | 44,6 mil |  | 25,5 mil | US$ 0,185 | US$ 0,185 |
| 2026-12-03-nucleo-casos | vvpost | 12 | 11 | 18,7 | 13,5 |  | 1,39 | 44,8 mil |  | 27,0 mil | US$ 0,268 | US$ 0,292 |
| 2026-12-03-nucleo-padrao | vvpost | 9 | 8 | 11,4 | 8,0 |  | 1,31 | 18,7 mil |  | 20,1 mil | US$ 0,148 | US$ 0,166 |
| 2026-12-03-pdf | baseline | 5 | 1 | 16,8 | 14,0 |  | 1,18 | 17,4 mil |  | 15,5 mil | US$ 0,133 | US$ 0,667 |
| 2026-12-03-pdf | vvpost | 5 | 5 | 11,4 | 9,8 | -4,2 | 1,16 | 18,8 mil | +1,5 mil | 32,6 mil | US$ 0,187 | US$ 0,187 |
| 2026-12-03-pii | vvpost | 5 | 5 | 3,6 | 3,8 | -2,2 | 0,95 | 18,8 mil | +1,5 mil | 12,1 mil | US$ 0,063 | US$ 0,063 |
| 2026-12-03-pii | baseline | 5 | 5 | 5,4 | 6,0 |  | 0,90 | 17,3 mil |  | 8,2 mil | US$ 0,055 | US$ 0,055 |
| 2026-12-03-pii-lote1 | vvpost | 5 | 4 | 3,8 | 4,2 | -2,0 | 0,90 | 18,8 mil | +1,5 mil | 11,6 mil | US$ 0,062 | US$ 0,077 |
| 2026-12-03-pii-lote1 | baseline | 5 | 5 | 5,6 | 6,2 |  | 0,90 | 17,3 mil |  | 8,3 mil | US$ 0,055 | US$ 0,055 |
| 2026-12-03-postman-formato | vvpost | 10 | 10 | 24,5 | 15,4 |  | 1,69 | 19,1 mil |  | 36,3 mil | US$ 0,300 | US$ 0,300 |
| 2026-12-03-postman-hoje | vvpost | 5 | 1 | 24,0 | 18,8 | -2,4 | 1,28 | 19,2 mil | +1,7 mil | 37,8 mil | US$ 0,312 | US$ 1,561 |
| 2026-12-03-postman-hoje | baseline | 4 | 4 | 28,0 | 21,3 |  | 1,36 | 17,4 mil |  | 40,9 mil | US$ 0,428 | US$ 0,428 |
| 2026-12-03-prolongado | undefined | 96 | — | 14,5 | 8,5 |  | 1,67 | 18,2 mil |  | 20,4 mil | US$ 0,151 | — |
| 2026-12-03-prolongado-backend | undefined | 36 | — | 15,8 | 9,1 |  | 1,80 | 18,2 mil |  | 18,4 mil | US$ 0,146 | — |
| 2026-12-03-python | baseline | 25 | 25 | 5,8 | 6,1 |  | 0,95 | 17,3 mil |  | 15,7 mil | US$ 0,116 | US$ 0,116 |
| 2026-12-03-python | vvpost | 25 | 24 | 12,4 | 9,9 | +3,8 | 1,25 | 18,9 mil | +1,6 mil | 24,1 mil | US$ 0,174 | US$ 0,181 |
| 2026-12-03-python-lote | vvpost | 20 | 20 | 11,8 | 8,7 |  | 1,37 | 18,9 mil |  | 26,3 mil | US$ 0,181 | US$ 0,181 |
| 2026-12-03-python-lote-regra | vvpost | 10 | 10 | 14,9 | 10,4 |  | 1,42 | 19,0 mil |  | 25,7 mil | US$ 0,183 | US$ 0,183 |
| 2026-12-03-python-refeito | baseline | 20 | 20 | 9,5 | 6,6 |  | 1,25 | 17,3 mil |  | 18,4 mil | US$ 0,145 | US$ 0,145 |
| 2026-12-03-python-refeito | vvpost | 20 | 20 | 12,1 | 9,2 | +2,6 | 1,31 | 19,0 mil | +1,7 mil | 25,5 mil | US$ 0,172 | US$ 0,172 |
| 2026-12-03-reais-microblog | vvpost | 15 | 13 | 14,5 | 10,8 | +3,7 | 1,31 | 19,1 mil | +1,9 mil | 21,9 mil | US$ 0,158 | US$ 0,182 |
| 2026-12-03-reais-microblog | baseline | 15 | 15 | 7,7 | 7,1 |  | 1,06 | 17,2 mil |  | 9,6 mil | US$ 0,076 | US$ 0,076 |
| 2026-12-03-reais-microblog-custo-fixo | vvpost | 15 | 15 | 8,5 | 6,4 |  | 1,31 | 21,5 mil |  | 15,4 mil | US$ 0,100 | US$ 0,100 |
| 2026-12-03-reais-microblog-custo-fixo-2 | vvpost | 15 | 15 | 6,8 | 5,7 |  | 1,19 | 21,5 mil |  | 12,8 mil | US$ 0,083 | US$ 0,083 |
| 2026-12-03-reais-microblog-passo-unico | baseline | 15 | 15 | 7,3 | 6,6 |  | 1,06 | 17,2 mil |  | 9,6 mil | US$ 0,075 | US$ 0,075 |
| 2026-12-03-reais-microblog-passo-unico | vvpost | 15 | 15 | 10,7 | 8,6 | +2,0 | 1,24 | 19,6 mil | +2,4 mil | 15,7 mil | US$ 0,112 | US$ 0,112 |
| 2026-12-03-reais-microblog-passo-unico-2 | vvpost | 15 | 15 | 10,3 | 7,4 |  | 1,37 | 19,7 mil |  | 15,1 mil | US$ 0,105 | US$ 0,105 |
| 2026-12-03-reais-microblog-passo-unico-3 | vvpost | 15 | 15 | 7,9 | 6,1 |  | 1,27 | 22,0 mil |  | 15,7 mil | US$ 0,099 | US$ 0,099 |
| 2026-12-03-reais-microblog-queryparams | baseline | 15 | 15 | 8,5 | 7,4 |  | 1,12 | 17,2 mil |  | 11,0 mil | US$ 0,088 | US$ 0,088 |
| 2026-12-03-reais-microblog-queryparams | vvpost | 15 | 15 | 13,3 | 9,7 | +2,3 | 1,34 | 19,1 mil | +1,9 mil | 19,1 mil | US$ 0,135 | US$ 0,135 |
| 2026-12-03-remover-3 | vvpost | 5 | 5 | 22,0 | 13,2 |  | 1,66 | 18,8 mil |  | 27,3 mil | US$ 0,217 | US$ 0,217 |
| 2026-12-03-renomear | vvpost | 5 | 5 | 6,6 | 6,2 | -1,0 | 1,07 | 19,0 mil | +1,6 mil | 13,7 mil | US$ 0,085 | US$ 0,085 |
| 2026-12-03-renomear | baseline | 5 | 5 | 8,0 | 7,2 |  | 1,10 | 17,4 mil |  | 10,1 mil | US$ 0,078 | US$ 0,078 |
| 2026-12-03-repeticoes | vvpost | 60 | 49 | 10,3 | 7,6 | -4,9 | 1,08 | 19,0 mil | +1,6 mil | 19,8 mil | US$ 0,141 | US$ 0,173 |
| 2026-12-03-repeticoes | baseline | 60 | 27 | 17,4 | 12,5 |  | 1,16 | 17,4 mil |  | 19,7 mil | US$ 0,189 | US$ 0,419 |
| 2026-12-03-revisar | vvpost | 10 | 10 | 21,6 | 12,0 |  | 1,84 | 18,9 mil |  | 29,8 mil | US$ 0,244 | US$ 0,244 |
| 2026-12-03-sem-busca | vvpost | 9 | 9 | 11,2 | 7,8 | -1,2 | 1,27 | 56,0 mil | +18,9 mil | 28,1 mil | US$ 0,204 | US$ 0,204 |
| 2026-12-03-sem-busca | baseline | 9 | 8 | 14,2 | 9,0 |  | 1,49 | 37,2 mil |  | 22,5 mil | US$ 0,180 | US$ 0,203 |
| 2026-12-03-servico | sem-spec | 18 | — | 11,2 | 6,3 |  | 1,68 | 17,1 mil |  | 15,1 mil | US$ 0,128 | — |
| 2026-12-03-servico | vvpost | 18 | — | 15,2 | 10,0 | +3,7 | 1,55 | 19,4 mil | +2,3 mil | 23,6 mil | US$ 0,188 | — |
| 2026-12-03-servico | spec-prosa | 18 | — | 17,0 | 8,7 | +2,4 | 1,98 | 17,3 mil | +0,3 mil | 27,0 mil | US$ 0,245 | — |
| 2026-12-03-setup-derive | vvpost | 10 | 9 | 18,2 | 14,7 |  | 1,23 | 20,0 mil |  | 35,5 mil | US$ 0,267 | US$ 0,297 |
| 2026-12-03-stack-dotnet | baseline | 25 | 23 | 20,0 | 8,4 |  | 2,31 | 17,3 mil |  | 22,2 mil | US$ 0,181 | US$ 0,196 |
| 2026-12-03-stack-dotnet | vvpost | 25 | 25 | 16,2 | 10,4 | +2,0 | 1,55 | 18,9 mil | +1,6 mil | 26,3 mil | US$ 0,196 | US$ 0,196 |
| 2026-12-03-sync-code | baseline | 10 | 10 | 17,1 | 8,7 |  | 1,91 | 17,3 mil |  | 20,2 mil | US$ 0,168 | US$ 0,168 |
| 2026-12-03-sync-code | vvpost | 10 | 9 | 15,5 | 9,6 | +0,9 | 1,60 | 19,3 mil | +2,0 mil | 22,9 mil | US$ 0,166 | US$ 0,185 |
| 2026-12-03-validador | baseline | 20 | 13 | 30,4 | 15,0 |  | 2,10 | 17,7 mil |  | 34,4 mil | US$ 0,330 | US$ 0,508 |
| 2026-12-03-validador | validador | 20 | 16 | 33,7 | 18,2 | +3,2 | 1,88 | 17,7 mil | +0,1 mil | 33,9 mil | US$ 0,340 | US$ 0,425 |
| 2026-12-03-validador | vvpost | 20 | 16 | 23,6 | 14,2 | -0,8 | 1,66 | 19,4 mil | +1,7 mil | 35,4 mil | US$ 0,299 | US$ 0,374 |
| 2026-12-03-versao-cenarios | vvpost | 5 | 5 | 30,0 | 15,2 |  | 1,97 | 19,5 mil |  | 47,0 mil | US$ 0,395 | US$ 0,395 |
| 2026-12-03-versao-local | vvpost | 5 | 4 | 26,6 | 15,4 |  | 1,77 | 19,5 mil |  | 42,3 mil | US$ 0,370 | US$ 0,463 |
| 2026-12-03-versao-mock | vvpost | 5 | 5 | 30,4 | 15,6 |  | 2,02 | 19,5 mil |  | 45,2 mil | US$ 0,391 | US$ 0,391 |
| 2026-12-03-versao-startapi | vvpost | 5 | 3 | 32,4 | 16,4 |  | 1,99 | 19,5 mil |  | 43,4 mil | US$ 0,383 | US$ 0,638 |
| 2026-12-03-volume-baseline | baseline | 5 | 5 | 7,2 | 8,0 |  | 0,90 | 17,3 mil |  | 12,7 mil | US$ 0,080 | US$ 0,080 |
| 2026-12-03-volume-sem-aggregate | vvpost | 5 | 5 | 5,6 | 5,6 |  | 1,00 | 18,8 mil |  | 15,5 mil | US$ 0,090 | US$ 0,090 |
| 2026-12-03-vvpost-call | vvpost | 20 | 20 | 3,5 | 4,4 | -2,7 | 0,77 | 19,1 mil | +1,8 mil | 9,4 mil | US$ 0,055 | US$ 0,055 |
| 2026-12-03-vvpost-call | baseline | 20 | 15 | 6,3 | 7,1 |  | 0,88 | 17,3 mil |  | 10,3 mil | US$ 0,068 | US$ 0,090 |
| 2026-12-04-backend-sync-ops | baseline | 30 | 30 | 15,3 | 7,4 |  | 2,09 | 20,3 mil |  | 15,6 mil | US$ 0,127 | US$ 0,127 |
| 2026-12-04-backend-sync-ops | vvpost | 30 | 30 | 15,8 | 9,7 | +2,3 | 1,63 | 24,8 mil | +4,5 mil | 18,3 mil | US$ 0,145 | US$ 0,145 |
| 2026-12-04-busca | antes | 24 | 24 | 1,9 | 2,7 | +0,1 | 0,68 | 18,6 mil | +2,0 mil | 8,1 mil | US$ 0,041 | US$ 0,041 |
| 2026-12-04-busca | busca | 24 | 24 | 2,3 | 3,1 | +0,5 | 0,75 | 18,7 mil | +2,1 mil | 7,6 mil | US$ 0,039 | US$ 0,039 |
| 2026-12-04-busca | grep | 24 | 24 | 1,6 | 2,6 |  | 0,60 | 16,6 mil |  | 6,3 mil | US$ 0,033 | US$ 0,033 |
| 2026-12-04-busca-fatos | antes | 16 | 16 | 1,5 | 2,3 | +0,1 | 0,63 | 18,7 mil | +1,7 mil | 6,3 mil | US$ 0,032 | US$ 0,032 |
| 2026-12-04-busca-fatos | busca | 16 | 16 | 1,6 | 2,1 | -0,1 | 0,75 | 19,1 mil | +2,1 mil | 7,7 mil | US$ 0,037 | US$ 0,037 |
| 2026-12-04-busca-fatos | grep | 16 | 16 | 1,4 | 2,2 |  | 0,64 | 17,0 mil |  | 5,0 mil | US$ 0,026 | US$ 0,026 |
| 2026-12-04-busca-gitlab | antes | 18 (0 com transcrição) | 18 | 1,8 | — |  | — | — |  | 3,9 mil | US$ 0,026 | US$ 0,026 |
| 2026-12-04-busca-gitlab | busca | 18 (0 com transcrição) | 18 | 2,1 | — |  | — | — |  | 4,0 mil | US$ 0,027 | US$ 0,027 |
| 2026-12-04-busca-gitlab | grep | 18 (0 com transcrição) | 18 | 2,1 | — |  | — | — |  | 3,8 mil | US$ 0,025 | US$ 0,025 |
| 2026-12-04-busca-sempre-carregada | busca | 24 | 24 | 1,5 | 2,5 |  | 0,57 | 19,0 mil |  | 7,6 mil | US$ 0,037 | US$ 0,037 |
| 2026-12-04-refeito-backend | baseline | 30 | 30 | 16,3 | 7,6 |  | 2,18 | 20,3 mil |  | 15,2 mil | US$ 0,128 | US$ 0,128 |
| 2026-12-04-refeito-backend | vvpost | 30 | 30 | 18,1 | 10,4 | +2,8 | 1,75 | 24,7 mil | +4,4 mil | 19,1 mil | US$ 0,149 | US$ 0,149 |
| 2026-12-04-refeito-chamar-mcp | vvpost | 20 | 20 | 2,6 | 3,6 | -3,7 | 0,72 | 24,6 mil | +4,4 mil | 8,3 mil | US$ 0,049 | US$ 0,049 |
| 2026-12-04-refeito-chamar-mcp | baseline | 20 | 16 | 6,8 | 7,4 |  | 0,91 | 20,2 mil |  | 9,1 mil | US$ 0,067 | US$ 0,084 |
| 2026-12-04-refeito-seguranca | baseline | 15 | 6 | 5,3 | 5,9 |  | 0,80 | 20,2 mil |  | 7,8 mil | US$ 0,056 | US$ 0,139 |
| 2026-12-04-refeito-seguranca | vvpost | 15 | 15 | 1,7 | 2,7 | -3,3 | 0,56 | 24,6 mil | +4,4 mil | 7,4 mil | US$ 0,043 | US$ 0,043 |
| 2026-12-04-refeito-tarefas | vvpost | 70 | 66 | 17,7 | 11,2 |  | 1,52 | 24,9 mil |  | 27,8 mil | US$ 0,213 | US$ 0,226 |
| 2026-12-04-refeito-vvpost-call | vvpost | 20 | 20 | 2,5 | 3,5 |  | 0,70 | 24,6 mil |  | 8,1 mil | US$ 0,048 | US$ 0,048 |
| 2026-12-04-servico-openspec | openspec | 12 | — | 34,0 | 22,7 | +15,8 | 1,50 | 20,8 mil | +0,8 mil | 60,8 mil | US$ 0,988 | — |
| 2026-12-04-servico-openspec | sem-spec | 12 | — | 11,3 | 6,8 |  | 1,62 | 20,0 mil |  | 13,9 mil | US$ 0,135 | — |
| 2026-12-04-servico-openspec | spec-prosa | 12 | — | 19,6 | 9,1 | +2,3 | 2,32 | 20,3 mil | +0,3 mil | 27,2 mil | US$ 0,241 | — |
| 2026-12-04-servico-openspec | vvpost | 12 | — | 22,7 | 15,4 | +8,6 | 1,49 | 25,0 mil | +5,0 mil | 31,0 mil | US$ 0,278 | — |
| 2026-12-04-tarefas-sync-ops | vvpost | 10 | 10 | 15,9 | 10,0 |  | 1,54 | 24,8 mil |  | 21,0 mil | US$ 0,162 | US$ 0,162 |
| 2026-12-05-busca-sentido | busca | 24 | 24 | 1,6 | 2,5 |  | 0,60 | 22,1 mil |  | 7,5 mil | US$ 0,038 | US$ 0,038 |
| 2026-12-05-busca-sentido | sentido | 24 | 24 | 1,5 | 2,4 | -0,1 | 0,57 | 22,1 mil | +0,0 mil | 7,0 mil | US$ 0,036 | US$ 0,036 |
| 2026-12-05-busca-sentido-loja | busca | 16 | 16 | 1,6 | 2,2 |  | 0,69 | 22,1 mil |  | 6,3 mil | US$ 0,032 | US$ 0,032 |
| 2026-12-05-busca-sentido-loja | sentido | 16 | 16 | 1,5 | 2,1 | -0,1 | 0,70 | 22,1 mil | +0,0 mil | 6,3 mil | US$ 0,032 | US$ 0,032 |

Sem rodadas de agente (medidas sem modelo): `2026-12-03-deteccao`, `2026-12-03-deteccao-stacks`, `2026-12-04-busca-sinonimos`, `2026-12-04-deteccao`, `2026-12-04-deteccao-generica`.
