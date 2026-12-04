# Especificação: Expediente da clínica

**Pasta**: `specs/004-expediente-da-clinica` | **Criada em**: 2026-12-04 | **Situação**: Implementada

## Cenários de uso e testes *(obrigatório)*

### História 1: Só agendar dentro do expediente (Prioridade: P1)

A clínica atende das 08:00 às 18:00, horário de Brasília (UTC-03:00). A consulta inteira, do início ao fim,
precisa caber nesse intervalo.

**Por que esta prioridade**: evita consultas marcadas quando ninguém atende.

**Teste independente**: `POST /consultas` com inícios e durações dentro e fora do expediente.

**Cenários de aceite**:

1. **Dado** uma consulta que começa às 08:00 ou depois e termina às 18:00 ou antes (em Brasília), **quando**
   agendar, **então** recebe `201`.
2. **Dado** um início antes das 08:00, **quando** agendar, **então** recebe `422 FORA_DO_EXPEDIENTE`.
3. **Dado** um início às 18:00 ou depois, **quando** agendar, **então** recebe `422 FORA_DO_EXPEDIENTE`.
4. **Dado** um início dentro do expediente cuja duração faz o fim passar das 18:00 (17:30 com 60 minutos),
   **então** recebe `422 FORA_DO_EXPEDIENTE`.
5. **Dado** um `inicio` em outro fuso (`10:00Z` é 07:00 em Brasília), **então** vale o horário de Brasília.

### Casos de borda

- Começar às 08:00 em ponto e terminar às 18:00 em ponto é permitido.
- Com as durações aceitas (15, 30 ou 60 minutos, spec `006-duracao-minutos`), uma consulta nunca passa da meia-noite dentro do expediente; o que passa das 18:00 já é recusado.
- A ordem de verificação é: dados inválidos (`400`), profissional inexistente (`404`), expediente (`422`) e
  conflito de horário (`409`). Uma consulta recusada não é gravada.
- O expediente vale para todos os dias da semana; feriados e fins de semana não são tratados.

## Requisitos *(obrigatório)*

### Requisitos funcionais

- **FR-001**: O sistema DEVE responder `422 FORA_DO_EXPEDIENTE` a `POST /consultas` quando o início for antes
  das 08:00 ou o fim for depois das 18:00, horário de Brasília.
- **FR-002**: O sistema DEVE verificar o expediente depois da validação dos dados e do profissional, e antes do
  conflito de horário.

## Critérios de sucesso *(obrigatório)*

- **SC-001**: Todos os cenários de aceite acima têm teste automatizado passando em `npm test`.
