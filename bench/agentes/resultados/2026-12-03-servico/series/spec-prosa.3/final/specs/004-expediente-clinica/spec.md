# Especificação: Expediente da clínica

**Pasta**: `specs/004-expediente-clinica` | **Criada em**: 2026-12-03 | **Situação**: Implementada

## Cenários de uso e testes *(obrigatório)*

### História 1: Agendar só dentro do expediente (Prioridade: P1)

A clínica atende das 08:00 às 18:00, horário de Brasília (UTC-03:00); a recepção não pode marcar consultas fora desse intervalo.

**Por que esta prioridade**: evita consultas em horário em que ninguém atende.

**Teste independente**: `POST /consultas` com início e duração dentro e fora do expediente.

**Cenários de aceite**:

1. **Dado** uma consulta que começa às 08:00 ou depois e termina às 18:00 ou antes (Brasília), **quando** `POST /consultas`, **então** `201`.
2. **Dado** um início antes das 08:00, ou um fim depois das 18:00, **então** `422 FORA_DO_EXPEDIENTE`.
3. **Dado** um início expresso em outro fuso (ex.: `10:00:00Z`), **então** o expediente é avaliado em Brasília (`10:00Z` = 07:00, fora).
4. **Dado** uma consulta que invade outro dia (termina depois da meia-noite), **então** `422 FORA_DO_EXPEDIENTE`.

### Casos de borda

- Terminar exatamente às 18:00 é permitido; começar às 18:00 não.
- Dados inválidos (`400`) e profissional inexistente (`404`) são verificados antes do expediente; o expediente, antes do conflito de horário (`409`).

## Requisitos *(obrigatório)*

### Requisitos funcionais

- **FR-001**: `POST /consultas` DEVE responder `422 FORA_DO_EXPEDIENTE` se o início for antes das 08:00 ou o fim (`inicio` + `duracaoMinutos`) depois das 18:00 no horário de Brasília.
- **FR-002**: A ordem de verificação é `400`, `404`, `422`, `409`.

## Critérios de sucesso *(obrigatório)*

- **SC-001**: `npm test` passa cobrindo todos os cenários de aceite.
