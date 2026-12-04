# Da descrição ao serviço rodando: 8 séries

Modelo `claude-sonnet-5-5`, Claude Code 2.1.310. Média por série. Gerado por `servico.mjs --resumir`.

| Métrica | Sem spec | Spec em prosa | VVPost | OpenSpec |
| --- | --- | --- | --- | --- |
| Aceite oculto depois da criação | 8,0/8 | 8,0/8 | 8,0/8 | 8,0/8 |
| Aceite oculto no fim (5 mudanças) | 13,0/13 | 13,0/13 | 13,0/13 | 13,0/13 |
| Afirmações falsas no fim | 0,0 | 0,0 | 0,0 | 1,0 |
| O que falta documentar no fim (de 13) | 0,0 | 0,0 | 1,0 | 0,0 |
| Custo da série | US$ 0,81 | US$ 1,44 | US$ 1,67 | US$ 5,93 |
| … criação | US$ 0,23 | US$ 0,31 | US$ 0,55 | US$ 1,29 |
| … cada mudança | US$ 0,116 | US$ 0,227 | US$ 0,224 | US$ 0,928 |
| Passos por tarefa | 11,3 | 19,6 | 22,7 | 34,0 |
| Tempo da série (min) | 4,0 | 7,1 | 7,1 | 15,0 |
| Etapas com afirmação falsa (de 6) | 0,0 | 0,0 | 0,0 | 0,5 |
| Etapas com algo sem documentar (de 6) | 0,0 | 0,0 | 6,0 | 0,0 |
| … em quantas o detector do braço acusou | não há detector | não há detector | 3 de 12 | 1 de 1 |
| Etapas boas em que o detector acusou (alarme falso) | não há detector | não há detector | 0 de 0 | 7 de 11 |
| Deriva provocada no fim (código muda, doc não): acusou | não há detector | não há detector | 2 de 2 | 2 de 2 |
| Tamanho da documentação no fim (mil caracteres) | 2,7 | 25,7 | 14,3 | 15,7 |

## Por sessão (custo · passos)

| Sessão | Sem spec | Spec em prosa | VVPost | OpenSpec |
| --- | --- | --- | --- | --- |
| 00-criar | US$ 0,234 · 11,0 | US$ 0,311 · 12,0 | US$ 0,550 · 30,0 | US$ 1,287 · 34,0 |
| 01-paciente | US$ 0,128 · 12,0 | US$ 0,209 · 17,5 | US$ 0,331 · 28,0 | US$ 1,081 · 38,5 |
| 02-confirmacao | US$ 0,110 · 9,5 | US$ 0,200 · 15,5 | US$ 0,240 · 20,0 | US$ 0,887 · 37,0 |
| 03-expediente | US$ 0,166 · 14,0 | US$ 0,281 · 21,5 | US$ 0,190 · 18,0 | US$ 0,928 · 32,5 |
| 04-cancelar | US$ 0,035 · 2,5 | US$ 0,163 · 19,5 | US$ 0,120 · 14,0 | US$ 0,600 · 20,5 |
| 05-duracao | US$ 0,139 · 19,0 | US$ 0,281 · 31,5 | US$ 0,239 · 26,0 | US$ 1,145 · 41,5 |

## Cada série

### openspec.1: aceite 8/8 → 13/13, US$ 6,06


### sem-spec.2: aceite 8/8 → 13/13, US$ 0,85


### spec-prosa.2: aceite 8/8 → 13/13, US$ 1,40


### spec-prosa.1: aceite 8/8 → 13/13, US$ 1,49


### vvpost.2: aceite 8/8 → 13/13, US$ 1,65

- falta: CONSULTA_NAO_ENCONTRADA

### openspec.2: aceite 8/8 → 13/13, US$ 5,79

- falsa (campo pacienteNome (virou paciente)): e sem `pacienteNome` nem `duracaoMin`.
- falsa (campo duracaoMin (virou duracaoMinutos)): e sem `pacienteNome` nem `duracaoMin`.

### sem-spec.1: aceite 8/8 → 13/13, US$ 0,77


### vvpost.1: aceite 8/8 → 13/13, US$ 1,68

- falta: CONSULTA_JA_CANCELADA
