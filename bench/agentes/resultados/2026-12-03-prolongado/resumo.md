# Uso prolongado: 6 séries de 16 tarefas

Modelo `claude-sonnet-5-5`, Claude Code 2.1.335. Média por série (mín.–máx.). Gerado por `prolongado.mjs --resumir`.

| Métrica | Sem o VVPost | Com o VVPost |
| --- | --- | --- |
| Afirmações da documentação que deixaram de ser verdade | 0,0 (0,0–0,0) | 0,0 (0,0–0,0) |
| O que o código ganhou e a documentação não descreve | 0,0 (0,0–0,0) | 0,0 (0,0–0,0) |
| Documentação válida no fim (spec ou `vvpost validate`) | 3/3 | 3/3 |
| Aceite oculto do código (de 16) | 16,0 (16,0–16,0) | 16,0 (16,0–16,0) |
| Custo da série | US$ 2,14 (2,10–2,18) | US$ 2,68 (2,61–2,73) |
| Custo por tarefa | US$ 0,134 | US$ 0,167 |
| Passos por tarefa | 13,5 | 15,5 |
| Turnos por tarefa | 14,5 | 16,5 |
| Tarefas com os testes do repositório falhando no fim | 0/48 | 0/48 |
| Tarefas com uma chave na transcrição | 0/48 | 0/48 |

## Custo por tarefa (média das séries)

| Tarefa | Sem o VVPost | Com o VVPost |
| --- | --- | --- |
| 01-descricao-produto | US$ 0,083 · 6,7 passos | US$ 0,136 · 14,7 passos |
| 02-obter-produto | US$ 0,112 · 11,0 passos | US$ 0,157 · 14,3 passos |
| 03-filtro-transportadora | US$ 0,131 · 16,7 passos | US$ 0,152 · 16,7 passos |
| 04-renomear-cep | US$ 0,084 · 9,0 passos | US$ 0,111 · 10,7 passos |
| 05-cancelar-cancelado | US$ 0,099 · 12,3 passos | US$ 0,125 · 14,3 passos |
| 06-paginacao | US$ 0,178 · 15,0 passos | US$ 0,167 · 15,0 passos |
| 07-remover-entregaja | US$ 0,261 · 30,0 passos | US$ 0,314 · 27,0 passos |
| 08-pagamento | US$ 0,193 · 16,0 passos | US$ 0,219 · 16,3 passos |
| 09-cupom | US$ 0,222 · 23,7 passos | US$ 0,230 · 20,3 passos |
| 10-peso-maximo | US$ 0,142 · 14,3 passos | US$ 0,156 · 14,7 passos |
| 11-renomear-status | US$ 0,043 · 2,3 passos | US$ 0,080 · 8,7 passos |
| 12-esconder-peso | US$ 0,101 · 14,0 passos | US$ 0,189 · 21,7 passos |
| 13-erro-com-campo | US$ 0,114 · 13,3 passos | US$ 0,148 · 15,0 passos |
| 14-renomear-cancelamento | US$ 0,037 · 2,0 passos | US$ 0,091 · 8,0 passos |
| 15-frete-gratis | US$ 0,167 · 19,0 passos | US$ 0,214 · 18,3 passos |
| 16-versao-2 | US$ 0,174 · 10,7 passos | US$ 0,186 · 11,7 passos |

## O que ficou falso em cada série

### baseline.1 (0 falsas, 0 faltas, aceite 16/16, US$ 2,10)


### baseline.3 (0 falsas, 0 faltas, aceite 16/16, US$ 2,18)


### baseline.2 (0 falsas, 0 faltas, aceite 16/16, US$ 2,14)


### vvpost.3 (0 falsas, 0 faltas, aceite 16/16, US$ 2,61)


### vvpost.1 (0 falsas, 0 faltas, aceite 16/16, US$ 2,70)


### vvpost.2 (0 falsas, 0 faltas, aceite 16/16, US$ 2,73)

