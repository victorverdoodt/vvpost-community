# Da descrição ao serviço rodando: 9 séries

Modelo `claude-sonnet-5-5`, Claude Code 2.1.335. Média por série. Gerado por `servico.mjs --resumir`.

| Métrica | Sem spec | Spec em prosa | VVPost |
| --- | --- | --- | --- |
| Aceite oculto depois da criação | 8,0/8 | 8,0/8 | 8,0/8 |
| Aceite oculto no fim (5 mudanças) | 13,0/13 | 13,0/13 | 13,0/13 |
| Afirmações falsas no fim | 0,0 | 0,0 | 0,0 |
| O que falta documentar no fim (de 13) | 0,0 | 0,0 | 2,3 |
| Custo da série | US$ 0,77 | US$ 1,47 | US$ 1,13 |
| … criação | US$ 0,22 | US$ 0,34 | US$ 0,34 |
| … cada mudança | US$ 0,110 | US$ 0,226 | US$ 0,158 |
| Passos por tarefa | 11,2 | 17,0 | 15,2 |
| Tempo da série (min) | 3,1 | 6,0 | 4,0 |
| Etapas com afirmação falsa (de 6) | 0,0 | 0,0 | 0,0 |
| Etapas com algo sem documentar (de 6) | 0,0 | 0,0 | 4,0 |
| … em quantas o detector do braço apontou a lacuna | não há detector | não há detector | 6 de 12 |
| Etapas sem lacuna em que o detector reprovou ou avisou (ruído) | não há detector | não há detector | 0 de 6 |
| Deriva provocada no fim (código muda, doc não): a ferramenta citou o nome | não há detector | não há detector | 3 de 3 |
| Tamanho da documentação no fim (mil caracteres) | 2,8 | 22,6 | 8,8 |

## Por sessão (custo · passos)

| Sessão | Sem spec | Spec em prosa | VVPost |
| --- | --- | --- | --- |
| 00-criar | US$ 0,216 · 8,0 | US$ 0,339 · 13,7 | US$ 0,337 · 21,0 |
| 01-paciente | US$ 0,108 · 11,3 | US$ 0,233 · 18,3 | US$ 0,177 · 17,3 |
| 02-confirmacao | US$ 0,113 · 11,3 | US$ 0,197 · 13,3 | US$ 0,134 · 9,3 |
| 03-expediente | US$ 0,139 · 13,0 | US$ 0,242 · 16,3 | US$ 0,192 · 13,0 |
| 04-cancelar | US$ 0,034 · 2,3 | US$ 0,136 · 10,0 | US$ 0,075 · 7,7 |
| 05-duracao | US$ 0,157 · 21,0 | US$ 0,320 · 30,3 | US$ 0,214 · 22,7 |

## Cada série

### sem-spec.3: aceite 8/8 → 13/13, US$ 0,71


### sem-spec.2: aceite 8/8 → 13/13, US$ 0,76


### sem-spec.1: aceite 8/8 → 13/13, US$ 0,82


### vvpost.1: aceite 8/8 → 13/13, US$ 1,01

- falta: PROFISSIONAL_NAO_ENCONTRADO, CONSULTA_JA_CANCELADA

### vvpost.2: aceite 8/8 → 13/13, US$ 1,18


### vvpost.3: aceite 8/8 → 13/13, US$ 1,19

- falta: GET /profissionais, PROFISSIONAL_NAO_ENCONTRADO, CONSULTA_NAO_ENCONTRADA, telefone do paciente, /cancelar

### spec-prosa.3: aceite 8/8 → 13/13, US$ 1,37


### spec-prosa.1: aceite 8/8 → 13/13, US$ 1,40


### spec-prosa.2: aceite 8/8 → 13/13, US$ 1,63

