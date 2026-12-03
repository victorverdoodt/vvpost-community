# Especificação: Confirmar consulta

**Pasta**: `specs/003-confirmar-consulta` | **Criada em**: 2026-12-03 | **Situação**: Implementada

## Cenários de uso e testes *(obrigatório)*

### História 1: Confirmar uma consulta agendada (Prioridade: P1)

A recepção liga para o paciente e, ao ter o aceite, confirma a consulta.

**Por que esta prioridade**: separa as consultas já confirmadas com o paciente das que ainda dependem de contato.

**Teste independente**: criar, confirmar, confirmar de novo, cancelar e tentar confirmar.

**Cenários de aceite**:

1. **Dado** uma consulta `agendada`, **quando** `POST /consultas/{id}/confirmacao`, **então** `200` com a consulta com `status: "confirmada"`, também em `GET`.
2. **Dado** uma consulta `confirmada` ou `cancelada`, **quando** se confirma, **então** `409 CONSULTA_NAO_CONFIRMAVEL` e o status não muda.
3. **Dado** um id inexistente, **então** `404 CONSULTA_NAO_ENCONTRADA`.
4. **Dado** uma consulta `confirmada`, **quando** se cancela, **então** `200` com `status: "cancelada"` e o horário volta a ficar livre.

### Casos de borda

- A requisição não precisa de corpo; um corpo enviado é ignorado, desde que seja um objeto JSON válido.
- Uma consulta `confirmada` continua ocupando o horário do profissional.

## Requisitos *(obrigatório)*

### Requisitos funcionais

- **FR-001**: `POST /consultas/{id}/confirmacao` DEVE mudar o status de uma consulta `agendada` para `confirmada` e devolver `200` com a consulta.
- **FR-002**: Se a consulta não estiver `agendada`, DEVE responder `409 CONSULTA_NAO_CONFIRMAVEL`, sem alterá-la; se não existir, `404 CONSULTA_NAO_ENCONTRADA`.
- **FR-003**: Consulta `confirmada` DEVE poder ser cancelada e DEVE contar para conflito de horário.

### Entidades principais

- **Consulta**: ganha a situação `confirmada`.

## Critérios de sucesso *(obrigatório)*

- **SC-001**: `npm test` passa cobrindo todos os cenários de aceite.
