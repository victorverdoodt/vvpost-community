# Especificação: Confirmar consulta

**Pasta**: `specs/003-confirmar-consulta` | **Criada em**: 2026-12-03 | **Situação**: Implementada

## Cenários de uso e testes *(obrigatório)*

### História 1: Confirmar uma consulta agendada (Prioridade: P1)

A recepção confirma com o paciente uma consulta agendada, e ela passa a constar como confirmada.

**Por que esta prioridade**: a confirmação reduz faltas e é o passo seguinte ao agendamento.

**Teste independente**: agendar, confirmar e consultar a consulta.

**Cenários de aceite**:

1. **Dado** uma consulta `agendada`, **quando** se confirma, **então** responde `200` com a consulta com `status` `confirmada` (também em `GET`).
2. **Dado** uma consulta `confirmada` ou `cancelada`, **quando** se confirma, **então** responde `409 CONSULTA_NAO_CONFIRMAVEL` e o status não muda.
3. **Dado** um id inexistente, **quando** se confirma, **então** responde `404 CONSULTA_NAO_ENCONTRADA`.
4. **Dado** uma consulta `confirmada`, **quando** se cancela, **então** fica `cancelada` e libera o horário.
5. **Dado** uma consulta `confirmada`, **quando** se agenda outra sobrepondo o horário, **então** responde `409 HORARIO_OCUPADO`.

### Casos de borda

- O corpo da requisição é ignorado.
- Método diferente de `POST` em `/consultas/{id}/confirmacao`: `404 ROTA_INEXISTENTE`.

## Requisitos *(obrigatório)*

### Requisitos funcionais

- **FR-001**: `POST /consultas/{id}/confirmacao` DEVE mudar o `status` de uma consulta `agendada` para `confirmada` e devolver `200` com a consulta.
- **FR-002**: Se a consulta não estiver `agendada`, DEVE responder `409 CONSULTA_NAO_CONFIRMAVEL`; id desconhecido, `404 CONSULTA_NAO_ENCONTRADA`.
- **FR-003**: Uma consulta `confirmada` DEVE continuar ocupando o horário e poder ser cancelada.

### Entidades principais

- **Consulta**: como nas specs 001 e 002, com `status` `agendada`, `confirmada` ou `cancelada`.

## Critérios de sucesso *(obrigatório)*

- **SC-001**: Todos os cenários de aceite acima são cobertos por testes que passam com `npm test`.
