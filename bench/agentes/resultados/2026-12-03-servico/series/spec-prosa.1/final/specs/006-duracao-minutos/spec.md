# Especificação: `duracaoMinutos` restrita a 15, 30 ou 60

**Pasta**: `specs/006-duracao-minutos` | **Criada em**: 2026-12-03 | **Situação**: Implementada

## Cenários de uso e testes *(obrigatório)*

### História 1: Duração em `duracaoMinutos`, só 15, 30 ou 60 (Prioridade: P1)

O campo `duracaoMin` da consulta passa a se chamar `duracaoMinutos`, na entrada de `POST /consultas` e na consulta devolvida. Só 15, 30 ou 60 são aceitos; o padrão continua 30.

**Por que esta prioridade**: a clínica trabalha com consultas de duração fixa.

**Teste independente**: `POST /consultas` com `duracaoMinutos` omitido, 15, 60 e valores inválidos.

**Cenários de aceite**:

1. **Dado** um profissional livre, **quando** `POST /consultas` sem `duracaoMinutos`, **então** `201` com `duracaoMinutos: 30`.
2. **Quando** `duracaoMinutos` é 15, 30 ou 60, **então** `201` com esse valor, também em `GET /consultas/{id}` e `GET /consultas`.
3. **Quando** `duracaoMinutos` é qualquer outro valor (0, 45, 90, negativo, decimal, texto, `null`), **então** `400 DURACAO_INVALIDA`.

### Casos de borda

- `duracaoMin` (nome antigo) no corpo: `400 DADOS_INVALIDOS` (não é mais aceito, como `pacienteNome`).
- `DURACAO_INVALIDA` vem antes do `404` e do `422`, como os demais erros de validação.

## Requisitos *(obrigatório)*

### Requisitos funcionais

- **FR-001**: `POST /consultas` DEVE receber `duracaoMinutos` (opcional, padrão 30) e a consulta devolvida DEVE trazer `duracaoMinutos` no lugar de `duracaoMin`.
- **FR-002**: `duracaoMinutos` DEVE ser 15, 30 ou 60; qualquer outro valor DEVE responder `400 DURACAO_INVALIDA` (corpo de erro padrão).
- **FR-003**: `duracaoMin` NÃO DEVE mais ser aceito na entrada (`400 DADOS_INVALIDOS`).

## Critérios de sucesso *(obrigatório)*

- **SC-001**: `npm test` passa cobrindo os cenários de aceite acima.
