# Especificação: Expediente da clínica

**Pasta**: `specs/004-expediente-da-clinica` | **Criada em**: 2026-12-03 | **Situação**: Implementada

## Cenários de uso e testes *(obrigatório)*

### História 1: Só agendar dentro do expediente (Prioridade: P1)

A clínica só atende das 08:00 às 18:00, horário de Brasília. A recepção não pode agendar uma consulta que comece antes, termine depois ou atravesse esse intervalo.

**Por que esta prioridade**: evita consultas em horários em que ninguém atende.

**Teste independente**: agendar consultas dentro e fora do intervalo e conferir as respostas.

**Cenários de aceite**:

1. **Dado** uma consulta que começa às 08:00 ou termina às 18:00 (horário de Brasília), **quando** se agenda, **então** é aceita (`201`).
2. **Dado** uma consulta que começa antes das 08:00, **quando** se agenda, **então** responde `422 FORA_DO_EXPEDIENTE`.
3. **Dado** uma consulta que termina depois das 18:00 (`inicio + duracaoMinutos`), **quando** se agenda, **então** responde `422 FORA_DO_EXPEDIENTE`.
4. **Dado** um `inicio` com outro fuso (ex.: `Z`), **quando** se agenda, **então** vale o horário correspondente em Brasília.

### Casos de borda

- Consulta que atravessa a meia-noite: `422 FORA_DO_EXPEDIENTE`.
- Dados inválidos (`400`) e profissional desconhecido (`404`) vêm antes; o expediente é verificado antes do conflito de horário (`409`).

## Requisitos *(obrigatório)*

### Requisitos funcionais

- **FR-001**: `POST /consultas` DEVE responder `422 FORA_DO_EXPEDIENTE` quando o intervalo `[inicio, inicio+duracaoMinutos)` não couber inteiro entre 08:00 e 18:00 de Brasília (UTC-3), no mesmo dia.
- **FR-002**: O limite é inclusivo: começar às 08:00 e terminar às 18:00 é permitido.

### Entidades principais

- **Consulta**: sem campos novos.

## Critérios de sucesso *(obrigatório)*

- **SC-001**: Todos os cenários de aceite acima são cobertos por testes que passam com `npm test`.
