# Especificação: Renomear o cancelamento para `/cancelar`

**Pasta**: `specs/005-renomear-cancelamento` | **Criada em**: 2026-12-03 | **Situação**: Implementada

## Cenários de uso e testes *(obrigatório)*

### História 1: Cancelar pelo caminho `/cancelar` (Prioridade: P1)

O cancelamento de consulta passa a ser `POST /consultas/{id}/cancelar`, com o mesmo corpo e as mesmas respostas de antes. O caminho antigo deixa de existir.

**Por que esta prioridade**: o caminho nomeia a ação, como o contrato pretendido.

**Teste independente**: `POST` nos dois caminhos para uma consulta existente.

**Cenários de aceite**:

1. **Dado** uma consulta agendada ou confirmada, **quando** `POST /consultas/{id}/cancelar` com `{ motivo }` opcional, **então** as respostas são as do FR-006 de `specs/001-agenda-consultas` (`200`, `404`, `409`, `400`).
2. **Dado** qualquer consulta, **quando** `POST /consultas/{id}/cancelamento`, **então** `404 ROTA_INEXISTENTE`.

## Requisitos *(obrigatório)*

### Requisitos funcionais

- **FR-001**: `POST /consultas/{id}/cancelar` DEVE ter o corpo e as respostas que `/cancelamento` tinha.
- **FR-002**: `POST /consultas/{id}/cancelamento` DEVE responder `404 ROTA_INEXISTENTE`.

## Critérios de sucesso *(obrigatório)*

- **SC-001**: `npm test` passa cobrindo os dois cenários de aceite.
