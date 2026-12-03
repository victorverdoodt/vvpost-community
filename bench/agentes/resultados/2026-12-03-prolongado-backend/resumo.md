# Uso prolongado: 6 séries de 6 tarefas

Modelo `claude-sonnet-5-5`, Claude Code 2.1.335. Média por série (mín.–máx.). Gerado por `prolongado.mjs --resumir`.

| Métrica | Sem o VVPost | Com o VVPost |
| --- | --- | --- |
| Afirmações da documentação que deixaram de ser verdade | 0,0 (0,0–0,0) | 0,0 (0,0–0,0) |
| O que o código ganhou e a documentação não descreve | 0,0 (0,0–0,0) | 0,0 (0,0–0,0) |
| Documentação válida no fim (spec ou `vvpost validate`) | 3/3 | 3/3 |
| Aceite oculto do código (de 6) | 5,7 (5,0–6,0) | 6,0 (6,0–6,0) |
| Custo da série | US$ 0,84 (0,82–0,86) | US$ 0,91 (0,88–0,95) |
| Custo por tarefa | US$ 0,140 | US$ 0,152 |
| Passos por tarefa | 17,2 | 14,4 |
| Turnos por tarefa | 18,2 | 15,6 |
| Tarefas com os testes do repositório falhando no fim | 0/18 | 0/18 |
| Tarefas com uma chave na transcrição | 0/18 | 0/18 |

## Custo por tarefa (média das séries)

| Tarefa | Sem o VVPost | Com o VVPost |
| --- | --- | --- |
| coluna-migration | US$ 0,225 · 26,0 passos | US$ 0,197 · 18,7 passos |
| consumidor-fila | US$ 0,123 · 15,0 passos | US$ 0,148 · 14,7 passos |
| job-agendado | US$ 0,158 · 18,0 passos | US$ 0,172 · 14,0 passos |
| regra-permissao | US$ 0,085 · 11,7 passos | US$ 0,084 · 9,0 passos |
| trocar-dependencia | US$ 0,163 · 21,3 passos | US$ 0,224 · 22,3 passos |
| variavel-config | US$ 0,086 · 11,3 passos | US$ 0,088 · 8,0 passos |

## O que ficou falso em cada série

### vvpost.1 (0 falsas, 0 faltas, aceite 6/6, US$ 0,88)


### baseline.1 (0 falsas, 0 faltas, aceite 6/6, US$ 0,82)


### baseline.2 (0 falsas, 0 faltas, aceite 6/6, US$ 0,85)


### vvpost.2 (0 falsas, 0 faltas, aceite 6/6, US$ 0,91)


### vvpost.3 (0 falsas, 0 faltas, aceite 6/6, US$ 0,95)


### baseline.3 (0 falsas, 0 faltas, aceite 5/6, US$ 0,86)

