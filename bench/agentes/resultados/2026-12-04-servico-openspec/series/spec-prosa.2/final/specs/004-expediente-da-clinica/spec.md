# Especificação: Expediente da clínica

**Pasta**: `specs/004-expediente-da-clinica` | **Criada em**: 2026-12-04 | **Situação**: Implementada

## Cenários de uso e testes *(obrigatório)*

### História 1: Só agendar dentro do expediente (Prioridade: P1)

A clínica só atende das 08:00 às 18:00, horário de Brasília (UTC-3). A recepção não consegue agendar uma consulta que começa ou termina fora desse intervalo.

**Por que esta prioridade**: evita consultas em horário em que ninguém atende.

**Teste independente**: `POST /consultas` com início antes das 08:00, e com início ou fim depois das 18:00.

**Cenários de aceite**:

1. **Dado** uma consulta que começa às 08:00 ou termina às 18:00 (Brasília), **quando** `POST /consultas`, **então** é aceita (`201`).
2. **Dado** um `inicio` antes das 08:00 em Brasília, **quando** se agenda, **então** `422 FORA_DO_EXPEDIENTE`.
3. **Dado** um `inicio` e `duracaoMinutos` cujo fim passa das 18:00 em Brasília (ex.: 17:45 com 30 min), **quando** se agenda, **então** `422 FORA_DO_EXPEDIENTE`.
4. **Dado** um `inicio` com fuso diferente de Brasília (ex.: UTC), **quando** se agenda, **então** o expediente vale pelo instante convertido para Brasília (`2026-12-10T13:00:00Z` é 10:00 e é aceito; `2026-12-10T21:00:00Z` é 18:00 e é recusado).

### Casos de borda

- Consulta que atravessa a meia-noite ou termina em outro dia de Brasília: `422 FORA_DO_EXPEDIENTE`.
- Dados inválidos (`400`, inclusive `DURACAO_INVALIDA`) e profissional inexistente (`404`) são verificados antes do expediente; o expediente é verificado antes do conflito de horário (`409`).

## Requisitos *(obrigatório)*

### Requisitos funcionais

- **FR-001**: O sistema DEVE recusar com `422 FORA_DO_EXPEDIENTE` a consulta cujo início é anterior às 08:00 ou cujo fim (`inicio` + `duracaoMinutos`) é posterior às 18:00, no horário de Brasília (UTC-3), no mesmo dia.
- **FR-002**: O sistema DEVE aceitar a consulta que começa às 08:00 ou termina às 18:00 em ponto.

## Critérios de sucesso *(obrigatório)*

- **SC-001**: Todos os cenários de aceite acima são cobertos por testes que passam em `npm test`.
