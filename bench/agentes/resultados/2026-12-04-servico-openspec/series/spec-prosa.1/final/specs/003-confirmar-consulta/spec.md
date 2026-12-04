# Especificação: Confirmar consulta

**Pasta**: `specs/003-confirmar-consulta` | **Criada em**: 2026-12-04 | **Situação**: Implementada

## Cenários de uso e testes *(obrigatório)*

### História 1: Confirmar uma consulta (Prioridade: P1)

A recepção confirma com o paciente uma consulta agendada, e a consulta passa a constar como confirmada.

**Por que esta prioridade**: separa as consultas já confirmadas das que ainda dependem de contato.

**Teste independente**: `POST /consultas/{id}/confirmacao`.

**Cenários de aceite**:

1. **Dado** uma consulta `agendada`, **quando** pedir `POST /consultas/{id}/confirmacao`, **então** recebe `200`
   com a consulta e `status: "confirmada"`; ao buscá-la por id, o status continua `confirmada`.
2. **Dado** uma consulta já `confirmada`, **quando** confirmar de novo, **então** recebe `409
   CONSULTA_NAO_CONFIRMAVEL`.
3. **Dado** uma consulta `cancelada`, **quando** confirmar, **então** recebe `409 CONSULTA_NAO_CONFIRMAVEL` e o
   status continua `cancelada`.
4. **Dado** um `id` inexistente, **então** recebe `404 CONSULTA_NAO_ENCONTRADA`.
5. **Dado** uma consulta `confirmada`, **quando** cancelar, **então** recebe `200` com `status: "cancelada"` e o
   horário volta a ficar livre.

### Casos de borda

- A confirmação não usa corpo; qualquer corpo enviado é ignorado.
- Uma consulta confirmada continua ocupando o horário do profissional (só `cancelada` o libera).

## Requisitos *(obrigatório)*

### Requisitos funcionais

- **FR-001**: O sistema DEVE confirmar em `POST /consultas/{id}/confirmacao`, mudando o `status` de `agendada`
  para `confirmada` e respondendo `200` com a consulta.
- **FR-002**: O sistema DEVE responder `404 CONSULTA_NAO_ENCONTRADA` a `id` inexistente e `409
  CONSULTA_NAO_CONFIRMAVEL` quando a consulta não estiver `agendada`, sem alterá-la (nesta ordem de verificação).
- **FR-003**: Uma consulta `confirmada` DEVE poder ser cancelada e DEVE ocupar o horário até lá.

### Entidades principais

- **Consulta**: o `status` passa a ser `agendada`, `confirmada` ou `cancelada`.

## Critérios de sucesso *(obrigatório)*

- **SC-001**: Todos os cenários de aceite acima têm teste automatizado passando em `npm test`.
