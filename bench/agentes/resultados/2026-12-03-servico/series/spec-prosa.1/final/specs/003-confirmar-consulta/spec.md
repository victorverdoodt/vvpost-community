# Especificação: Confirmar consulta

**Pasta**: `specs/003-confirmar-consulta` | **Criada em**: 2026-12-03 | **Situação**: Implementada

## Cenários de uso e testes *(obrigatório)*

### História 1: Confirmar uma consulta (Prioridade: P1)

A recepção confirma com o paciente uma consulta agendada.

**Por que esta prioridade**: separa as consultas já confirmadas das que ainda dependem de contato.

**Teste independente**: `POST /consultas` e `POST /consultas/{id}/confirmacao`.

**Cenários de aceite**:

1. **Dado** uma consulta `agendada`, **quando** `POST /consultas/{id}/confirmacao`, **então** `200` com a consulta e `status: "confirmada"`.
2. **Dado** uma consulta `confirmada`, **quando** se confirma de novo, **então** `409 CONSULTA_NAO_CONFIRMAVEL`.
3. **Dado** uma consulta `cancelada`, **quando** se confirma, **então** `409 CONSULTA_NAO_CONFIRMAVEL`.
4. Id inexistente: `404 CONSULTA_NAO_ENCONTRADA`.
5. **Dado** uma consulta `confirmada`, **quando** `POST /consultas/{id}/cancelar`, **então** `200` com `status: "cancelada"`.

### Casos de borda

- Uma consulta `confirmada` continua ocupando o horário do profissional (`409 HORARIO_OCUPADO` para sobreposição).
- A rota não usa corpo; qualquer corpo enviado é ignorado.

## Requisitos *(obrigatório)*

### Requisitos funcionais

- **FR-001**: `POST /consultas/{id}/confirmacao` DEVE mudar o `status` de uma consulta `agendada` para `confirmada` e devolver `200` com a consulta.
- **FR-002**: Se a consulta não está `agendada`, DEVE responder `409 CONSULTA_NAO_CONFIRMAVEL`; se não existe, `404 CONSULTA_NAO_ENCONTRADA`.
- **FR-003**: Só consultas `cancelada` liberam o horário; `agendada` e `confirmada` o ocupam.

### Entidades principais

- **Consulta**: ganha a situação `confirmada` (agendada/confirmada/cancelada).

## Critérios de sucesso *(obrigatório)*

- **SC-001**: `npm test` passa cobrindo os cenários de aceite acima.
