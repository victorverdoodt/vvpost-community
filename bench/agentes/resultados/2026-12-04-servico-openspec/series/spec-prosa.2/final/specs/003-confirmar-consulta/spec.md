# Especificação: Confirmar consulta

**Pasta**: `specs/003-confirmar-consulta` | **Criada em**: 2026-12-04 | **Situação**: Implementada

## Cenários de uso e testes *(obrigatório)*

### História 1: Confirmar uma consulta agendada (Prioridade: P1)

A recepção confirma com o paciente uma consulta agendada, e a agenda passa a mostrá-la como confirmada.

**Por que esta prioridade**: separa as consultas já confirmadas com o paciente das que ainda dependem de contato.

**Teste independente**: agendar, confirmar, confirmar de novo e tentar confirmar uma consulta cancelada.

**Cenários de aceite**:

1. **Dado** uma consulta `agendada`, **quando** `POST /consultas/{id}/confirmacao`, **então** `200` com a consulta em `status: "confirmada"` (também em `GET /consultas` e `GET /consultas/{id}`).
2. **Dado** uma consulta `confirmada` ou `cancelada`, **quando** se confirma, **então** `409 CONSULTA_NAO_CONFIRMAVEL` e a consulta não muda.
3. **Dado** um id inexistente, **quando** se confirma, **então** `404 CONSULTA_NAO_ENCONTRADA`.
4. **Dado** uma consulta `confirmada`, **quando** se cancela, **então** é cancelada normalmente.

### Casos de borda

- Uma consulta `confirmada` continua ocupando o horário do profissional (`409 HORARIO_OCUPADO` para sobreposições).
- A confirmação não usa corpo; qualquer corpo enviado é ignorado.

## Requisitos *(obrigatório)*

### Requisitos funcionais

- **FR-001**: O sistema DEVE confirmar em `POST /consultas/{id}/confirmacao`, mudando `status` de `agendada` para `confirmada` e respondendo `200` com a consulta.
- **FR-002**: O sistema DEVE responder `409 CONSULTA_NAO_CONFIRMAVEL` se a consulta não está `agendada`, e `404 CONSULTA_NAO_ENCONTRADA` se não existe.

### Entidades principais

- **Consulta**: `status` passa a ser `agendada`, `confirmada` ou `cancelada`.

## Critérios de sucesso *(obrigatório)*

- **SC-001**: Todos os cenários de aceite acima são cobertos por testes que passam em `npm test`.
