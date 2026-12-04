# Especificação: Duração da consulta em `duracaoMinutos`

**Pasta**: `specs/006-duracao-minutos` | **Criada em**: 2026-12-04 | **Situação**: Implementada

## Cenários de uso e testes *(obrigatório)*

### História 1: Informar a duração em `duracaoMinutos` (Prioridade: P1)

O campo `duracaoMin` passa a se chamar `duracaoMinutos`, na entrada de `POST /consultas` e em toda consulta devolvida. A duração só pode ser 15, 30 ou 60 minutos; o padrão continua 30.

**Por que esta prioridade**: padroniza o nome do campo e limita a duração aos tamanhos de consulta que a clínica oferece.

**Teste independente**: agendar com cada duração válida, sem duração e com valores fora da lista.

**Cenários de aceite**:

1. **Dado** um profissional livre, **quando** `POST /consultas` sem `duracaoMinutos`, **então** `201` com `duracaoMinutos: 30`.
2. **Dado** `duracaoMinutos` 15, 30 ou 60, **quando** se agenda, **então** `201` com esse valor em `duracaoMinutos`; `GET /consultas` e `GET /consultas/{id}` também devolvem `duracaoMinutos`.
3. **Dado** qualquer outro `duracaoMinutos` (ex.: 0, 10, 45, 90, 1.5, `"30"`, `null`), **quando** se agenda, **então** `400 DURACAO_INVALIDA`.
4. **Quando** o corpo traz `duracaoMin` (nome antigo), **então** o campo é ignorado como qualquer campo desconhecido: a duração é a padrão (30) e a consulta devolvida não tem `duracaoMin`.

### Casos de borda

- `DURACAO_INVALIDA` é verificada junto das demais validações de entrada, depois de `profissionalId`, `paciente` e `inicio`; outro dado inválido nessas etapas responde `400 DADOS_INVALIDOS`. Ela vem antes de `404` (profissional), `422` (expediente) e `409` (conflito).
- `duracaoMinutos: null` não equivale a omitido: é `400 DURACAO_INVALIDA`.

## Requisitos *(obrigatório)*

### Requisitos funcionais

- **FR-001**: O sistema DEVE aceitar em `POST /consultas` o campo opcional `duracaoMinutos` (padrão 30) e devolvê-lo na consulta com esse nome; o nome `duracaoMin` deixa de existir.
- **FR-002**: O sistema DEVE aceitar apenas 15, 30 ou 60 em `duracaoMinutos` e recusar qualquer outro valor com `400 DURACAO_INVALIDA`.

### Entidades principais

- **Consulta**: `duracaoMin` passa a `duracaoMinutos` (15, 30 ou 60); o restante não muda.

## Critérios de sucesso *(obrigatório)*

- **SC-001**: Todos os cenários de aceite acima são cobertos por testes que passam em `npm test`.
